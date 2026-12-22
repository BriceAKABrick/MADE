/**
 * MADE — Dynamic Economy, Finite Markets, Employment & Business Engine (Alpha 0.1.3)
 *
 * Guarantees:
 * - Strictly integer-cent accounting routed through executeTransfer().
 * - Finite market inventory and finite buyer purchasing budgets (zero infinite liquidity).
 * - Realistic bid/ask spread (sellQuoteCents > buyQuoteCents) preventing zero-time arbitrage.
 * - Dynamic pricing with producer supply response and separated attempted vs completed demand.
 * - Full business accounting including daily rent to actual landlords, strict separation of
 *   business vs personal cash, and persistent insolvency/closure consequences.
 * - Legitimate financial recovery actions (sellPossession, changeHousingTier, capital contribution).
 */

import { noteTutorialAction } from './tutorial';
import { BUSINESS_TYPE_CONFIGS, COMMODITIES, GAME_CONFIG, HOUSING_TIERS, POSSESSIONS_CATALOG } from './config';
import {
  computeMarketQuotes,
  ensureIntCents,
  executeTransfer,
  formatCents,
  getAccountBalanceCents,
  getMarketBuyQuoteCents,
  getMarketSellQuoteCents,
  getPlayerStorageSummary,
  getPropertyAvailableReceiveCapacity,
  getTradeHandlingMinutes,
  isExternalAccount,
  reconcilePlayerDebtAccount,
  recordOrConsolidateArrears,
  recordTransaction,
  resolveCreditorEntityFromAccount,
  resolveDebtCreditorAccountId,
  resolveOwnerAccountId,
  syncPlayerBusinessFundsAccount,
  syncPropertyStorageUsed,
} from './money';
import { SeededRNG } from './rng';
import type {
  CommodityId,
  FinancialAccountId,
  HousingTierId,
  SkillKey,
  WorldState,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Experience-based skill progression with diminishing returns per day.
 */
export function awardSkillExperience(
  state: WorldState,
  skill: SkillKey,
  basePoints: number
): number {
  const rec = state.player.skills[skill];
  if (!rec) return 0;
  const factor = 1 / (1 + rec.practiceCountToday * 0.75);
  const headroom = Math.max(0.15, (100 - rec.value) / 100);
  const gained = Math.max(0.2, Number((basePoints * factor * headroom).toFixed(2)));
  rec.value = Math.min(100, Number((rec.value + gained).toFixed(2)));
  rec.practiceCountToday += 1;
  return gained;
}

/**
 * Daily market supply replenishment, exchange budget clearing, and dynamic price discovery.
 * Separates completed purchases (recentDemand) from unmet/attempted demand (attemptedDemand)
 * and responds to high prices with realistic producer supply shipments so staples never pin
 * permanently at the 3.0x price ceiling.
 */
export function updateMarketPrices(state: WorldState, rng: SeededRNG): void {
  const avgCommercialDemand =
    Object.values(state.neighborhoods).reduce((sum, n) => sum + n.commercialDemand, 0) /
    Math.max(1, Object.keys(state.neighborhoods).length);
  const macroDemandFactor = 0.9 + (avgCommercialDemand / 100) * 0.2;

  for (const comm of Object.values(state.market)) {
    const cfg = COMMODITIES.find((c) => c.id === comm.id);
    const normalStock = comm.normalStockTarget ?? cfg?.normalStockTarget ?? 72;
    const baseReplenishment = comm.replenishmentRate ?? cfg?.replenishmentRate ?? 8;
    const maxCap = comm.storageCapacity ?? cfg?.storageCapacity ?? normalStock * 2.5;
    const targetBudget = comm.targetBudgetCents ?? cfg?.initialBudgetCents ?? 550000;

    if (typeof comm.purchasingBudgetCents !== 'number') {
      comm.purchasingBudgetCents = targetBudget;
    }

    // 1. Producer supply arrivals scale with current market price (high prices draw shipments)
    const priceRatio = comm.currentPriceCents / Math.max(1, comm.basePriceCents);
    const producerIncentive = clamp(0.75 + (priceRatio - 1) * 0.85, 0.55, 1.9);
    const stockShortfall = Math.max(0, normalStock - comm.availableSupply);
    const restockFromProducers = Math.max(
      1,
      Math.round(baseReplenishment * producerIncentive + stockShortfall * 0.28 + rng.int(-2, 3))
    );

    // Organic city-wide wholesale consumption scaled down if price is elevated
    const priceDemandDamping = clamp(1.12 - (priceRatio - 1) * 0.45, 0.45, 1.35);
    const cityWholesaleDraw = Math.max(
      1,
      Math.round(baseReplenishment * macroDemandFactor * priceDemandDamping + rng.int(-2, 3))
    );

    comm.availableSupply = clamp(
      comm.availableSupply + restockFromProducers - cityWholesaleDraw,
      0,
      maxCap
    );

    // 2. Rebalance exchange purchasing budget explicitly via external_consumer_sector
    //    so Chicago wholesale clearing is conserved and reconciled to the cent.
    const budgetDelta = targetBudget - comm.purchasingBudgetCents;
    if (Math.abs(budgetDelta) >= 10000) {
      const clearingCents = Math.round(Math.abs(budgetDelta) * 0.35);
      if (budgetDelta > 0) {
        executeTransfer(state, {
          sourceAccount: 'external_consumer_sector',
          destinationAccount: `market:${comm.id}`,
          amountCents: clearingCents,
          category: 'market_replenishment',
          associatedEntityId: comm.id,
          associatedEntityName: comm.name,
          description: `External wholesale clearing inflow for ${comm.name} exchange`,
          recordInPlayerLedger: false,
        });
      } else {
        executeTransfer(state, {
          sourceAccount: `market:${comm.id}`,
          destinationAccount: 'external_wholesale_producers',
          amountCents: Math.min(clearingCents, comm.purchasingBudgetCents),
          category: 'market_replenishment',
          associatedEntityId: comm.id,
          associatedEntityName: comm.name,
          description: `External producer settlement outflow from ${comm.name} exchange`,
          recordInPlayerLedger: false,
        });
      }
    }

    // 3. Price discovery combining stock tightness + completed vs attempted flow pressure
    const completedDemand = comm.recentDemand ?? 0;
    const unmetDemand = comm.attemptedDemand ?? 0;
    const completedSupply = comm.recentSupply ?? 0;

    // Update rolling demand indicator smoothly for UI readability
    const effectiveDemandUnits = Math.round(
      normalStock + (completedDemand - completedSupply) * 0.8 + unmetDemand * 0.35 + rng.int(-4, 4)
    );
    comm.currentDemand = clamp(
      Math.round(comm.currentDemand * 0.72 + effectiveDemandUnits * 0.28),
      10,
      maxCap
    );

    const stockTension = (normalStock - comm.availableSupply) / Math.max(10, normalStock);
    const flowTension =
      (completedDemand + unmetDemand * 0.35 - completedSupply) / Math.max(8, normalStock * 0.4);
    const localNoise = rng.float(-0.07, 0.07);

    const demandRatio = clamp(1 + stockTension * 0.78 + flowTension * 0.36 + localNoise, 0.35, 3.1);
    const multiplier = clamp(Math.pow(demandRatio, comm.elasticity), 0.4, 3.0);
    const targetPrice = Math.round(comm.basePriceCents * multiplier);

    comm.previousPriceCents = comm.currentPriceCents;
    const minPrice = Math.round(comm.basePriceCents * 0.4);
    const maxPrice = Math.round(comm.basePriceCents * 3.0);
    const nextPrice = Math.round(
      comm.previousPriceCents + comm.smoothingFactor * (targetPrice - comm.previousPriceCents)
    );
    comm.currentPriceCents = ensureIntCents(clamp(nextPrice, minPrice, maxPrice));

    const quotes = computeMarketQuotes(comm.currentPriceCents);
    comm.buyQuoteCents = quotes.buyQuoteCents;
    comm.sellQuoteCents = quotes.sellQuoteCents;

    // Track whether commodity spent the day pinned near floor/ceiling
    if (
      comm.currentPriceCents >= Math.round(maxPrice * 0.98) ||
      comm.currentPriceCents <= Math.round(minPrice * 1.03)
    ) {
      comm.daysAtPriceLimit = (comm.daysAtPriceLimit ?? 0) + 1;
    }

    // Reset daily flow accumulators
    comm.recentDemand = 0;
    comm.attemptedDemand = 0;
    comm.recentSupply = 0;
    comm.lastPriceUpdateDay = state.day;

    comm.priceHistoryCents.push(comm.currentPriceCents);
    if (comm.priceHistoryCents.length > 30) {
      comm.priceHistoryCents.shift();
    }
  }
}

/**
 * Buy commodity units at a property offer OR finite Spot Market exchange.
 * Enforces finite inventory, stale offer checks, idempotency, real seller credits, and storage caps.
 */
export function buyCommodity(
  state: WorldState,
  params: {
    commodityId: CommodityId;
    quantity: number;
    unitPriceCents: number;
    sellerId: string;
    sellerName: string;
    brokerNpcId?: string | null;
    propertyId: string;
    counterpartyAccountId?: FinancialAccountId;
    isUnderground?: boolean;
    heatImpact?: number;
    onCredit?: boolean;
    creditDueDays?: number;
    txId?: string;
    expectedOfferId?: string;
    expectedOfferVersion?: number;
    expectedUnitPriceCents?: number;
    allowNegotiatedPriceOverride?: boolean;
    requirePropertyOffer?: boolean;
  }
): { ok: boolean; message: string; handlingMinutes?: number; txId?: string } {
  if (state.prison.isImprisoned) {
    return { ok: false, message: 'Cannot execute commodity purchases while imprisoned.' };
  }

  const qty = Math.floor(params.quantity);
  if (qty <= 0) return { ok: false, message: 'Quantity must be at least 1.' };

  const comm = state.market[params.commodityId];
  if (!comm) return { ok: false, message: 'Unknown commodity.' };

  const prop = state.properties[params.propertyId];
  const linkedBiz = prop?.businessId ? state.businesses[prop.businessId] : null;
  const isSpotMarketTrade =
    params.propertyId === 'spot_market' || params.sellerId === 'spot_market';

  if (linkedBiz && !linkedBiz.isOpen) {
    return { ok: false, message: `${linkedBiz.name} is closed and cannot fulfill orders.` };
  }

  const mustValidatePropertyOffer =
    Boolean(params.requirePropertyOffer) ||
    params.expectedOfferId !== undefined ||
    params.expectedOfferVersion !== undefined ||
    Boolean(prop && !isSpotMarketTrade);

  if (mustValidatePropertyOffer && !isSpotMarketTrade) {
    if (!prop) {
      return { ok: false, message: 'Offer location is no longer valid (stale offer rejected).' };
    }
    const offer = prop.activeOffer;
    if (!offer || offer.side !== 'sell_to_player' || offer.commodityId !== params.commodityId) {
      return { ok: false, message: 'Offer is no longer available (exhausted or replaced).' };
    }
    if (params.expectedOfferId !== undefined && offer.id !== params.expectedOfferId) {
      return { ok: false, message: 'Original offer has been replaced (stale offer rejected).' };
    }
    if (
      params.expectedOfferVersion !== undefined &&
      (offer.offerVersion ?? 1) !== params.expectedOfferVersion
    ) {
      return { ok: false, message: 'Offer terms changed before confirmation (stale offer rejected).' };
    }
    if (offer.expiresDay < state.day) {
      return { ok: false, message: 'Offer has expired.' };
    }
    if (qty > offer.quantityAvailable) {
      comm.attemptedDemand = (comm.attemptedDemand ?? 0) + qty;
      return {
        ok: false,
        message: `Seller only has ${offer.quantityAvailable} ${comm.unitLabel}(s) available.`,
      };
    }
    if (
      !params.allowNegotiatedPriceOverride &&
      params.expectedUnitPriceCents !== undefined &&
      offer.unitPriceCents !== ensureIntCents(params.expectedUnitPriceCents)
    ) {
      return { ok: false, message: 'Quoted price changed before confirmation.' };
    }

    // Verify real physical property/business stock backing the offer
    if (offer.stockSource === 'business_input' && linkedBiz) {
      if (linkedBiz.inputStock < qty) {
        return {
          ok: false,
          message: `${linkedBiz.name} only has ${linkedBiz.inputStock} ${comm.unitLabel}(s) physically on hand.`,
        };
      }
    } else {
      const propStock = prop.merchandiseStock?.[params.commodityId] ?? 0;
      if (propStock < qty) {
        return {
          ok: false,
          message: `${prop.name} only has ${propStock} ${comm.unitLabel}(s) physically on hand.`,
        };
      }
    }
  } else if (isSpotMarketTrade) {
    if (qty > comm.availableSupply) {
      comm.attemptedDemand = (comm.attemptedDemand ?? 0) + qty;
      return {
        ok: false,
        message: `Spot Exchange only has ${comm.availableSupply} ${comm.unitLabel}(s) in stock.`,
      };
    }
    const liveAsk = getMarketSellQuoteCents(state, params.commodityId);
    if (
      !params.allowNegotiatedPriceOverride &&
      params.expectedUnitPriceCents !== undefined &&
      Math.abs(liveAsk - ensureIntCents(params.expectedUnitPriceCents)) > 0
    ) {
      return { ok: false, message: 'Market ask quote moved before confirmation.' };
    }
  } else if (qty > comm.availableSupply) {
    comm.attemptedDemand = (comm.attemptedDemand ?? 0) + qty;
    return {
      ok: false,
      message: `Insufficient market stock (${comm.availableSupply} ${comm.unitLabel}(s) available).`,
    };
  }

  const unitPrice = ensureIntCents(params.unitPriceCents);
  const totalCost = ensureIntCents(qty * unitPrice);
  const requiredStorage = qty * comm.unitStorageSize;
  const storage = getPlayerStorageSummary(state);

  if (storage.availableUnits < requiredStorage) {
    return {
      ok: false,
      message: `Storage limit exceeded. Requires ${requiredStorage} units, only ${storage.availableUnits} available.`,
    };
  }

  // Resolve real recipient account (authoritative business/org/NPC/market account)
  const sellerAccount: FinancialAccountId = isSpotMarketTrade
    ? `market:${params.commodityId}`
    : params.counterpartyAccountId ??
      prop?.activeOffer?.counterpartyAccountId ??
      (linkedBiz ? `biz:${linkedBiz.id}` : undefined) ??
      resolveOwnerAccountId(state, prop?.ownerId ?? params.sellerId, 'external_wholesale_producers');

  const creditorEntity = resolveCreditorEntityFromAccount(
    state,
    sellerAccount,
    params.sellerId,
    params.sellerName
  );
  const representativeNpcId =
    params.brokerNpcId ??
    prop?.activeOffer?.brokerNpcId ??
    (state.npcs[params.sellerId] ? params.sellerId : null);

  let executedTxId: string | undefined;

  if (params.onCredit) {
    const dueDay = state.day + (params.creditDueDays ?? 7);
    const leaseId = `trade_credit_${params.commodityId}_${state.day}_${state.debts.length + 1}`;
    const memoTx = recordTransaction(state, {
      txId: params.txId,
      sourceAccount: creditorEntity.creditorAccountId,
      destinationAccount: 'player_debts',
      amountCents: totalCost,
      category: 'credit_issued',
      associatedEntityId: creditorEntity.creditorId,
      associatedEntityName: creditorEntity.creditorName,
      contractOrEventId: leaseId,
      description: `Trade credit extended by ${creditorEntity.creditorName} for ${qty}x ${comm.name}`,
      allowOverdraft: true,
    });
    if (!memoTx.ok) {
      return { ok: false, message: memoTx.error ?? 'Duplicate or invalid credit order.' };
    }
    executedTxId = memoTx.entry?.txId;
    state.debts.push({
      id: `debt_trade_${state.day}_${state.debts.length + 1}`,
      creditorId: creditorEntity.creditorId,
      creditorName: creditorEntity.creditorName,
      creditorAccountId: creditorEntity.creditorAccountId,
      representativeNpcId,
      associatedTransactionId: executedTxId ?? null,
      debtorId: 'player',
      debtorName: `${state.player.firstName} ${state.player.lastName}`,
      obligationType: 'trade_credit',
      contractOrLeaseId: leaseId,
      principalCents: totalCost,
      accruedChargesCents: 0,
      paymentsReceivedCents: 0,
      remainingCents: totalCost,
      interestBpsWeekly: 800,
      originalDueDay: dueDay,
      mostRecentDueDay: dueDay,
      dueDay,
      nextReviewDay: dueDay,
      reason: `Trade credit for ${qty} ${comm.unitLabel}(s) of ${comm.name}`,
      termsSummary: `Unsecured trade credit (8%/wk past Day ${dueDay})`,
      collateralAssetId: null,
      missedPayments: 0,
      enforcementStage: 'current',
      status: 'active',
    });
    reconcilePlayerDebtAccount(state);
  } else {
    const tx = executeTransfer(state, {
      txId: params.txId,
      sourceAccount: 'player_cash',
      destinationAccount: creditorEntity.creditorAccountId,
      amountCents: totalCost,
      category: 'trade_purchase',
      associatedEntityId: creditorEntity.creditorId,
      associatedEntityName: creditorEntity.creditorName,
      contractOrEventId: prop?.activeOffer?.id ?? null,
      description: `Purchased ${qty} ${comm.unitLabel}(s) of ${comm.name} @ ${formatCents(unitPrice)}`,
    });
    if (!tx.ok) {
      return { ok: false, message: tx.reason ?? 'Unable to complete purchase.' };
    }
    executedTxId = tx.entry?.txId;
  }

  // Add to inventory (merge if same commodity & location)
  const existing = state.inventory.find(
    (lot) => lot.commodityId === params.commodityId && lot.locationPropertyId === params.propertyId
  );
  if (existing) {
    const weightedTotal =
      existing.quantity * existing.unitCostCents + qty * unitPrice;
    existing.quantity += qty;
    existing.unitCostCents = Math.round(weightedTotal / existing.quantity);
  } else {
    state.inventory.push({
      commodityId: params.commodityId,
      quantity: qty,
      unitCostCents: unitPrice,
      locationPropertyId: params.propertyId,
    });
  }

  // Update real finite inventory & completed demand (strict conservation)
  if (!isSpotMarketTrade && prop?.activeOffer) {
    const offer = prop.activeOffer;
    if (offer.stockSource === 'business_input' && linkedBiz) {
      linkedBiz.inputStock = Math.max(0, linkedBiz.inputStock - qty);
    } else {
      if (!prop.merchandiseStock) prop.merchandiseStock = {};
      const currentMerch = prop.merchandiseStock[params.commodityId] ?? 0;
      const nextMerch = Math.max(0, currentMerch - qty);
      if (nextMerch === 0) {
        delete prop.merchandiseStock[params.commodityId];
      } else {
        prop.merchandiseStock[params.commodityId] = nextMerch;
      }
    }
    offer.quantityAvailable = Math.max(0, offer.quantityAvailable - qty);
    if (offer.quantityAvailable === 0) {
      prop.activeOffer = null;
    }
    syncPropertyStorageUsed(state, prop);
    comm.recentDemand = (comm.recentDemand ?? 0) + qty;
  } else {
    comm.availableSupply = Math.max(0, comm.availableSupply - qty);
    comm.recentDemand = (comm.recentDemand ?? 0) + qty;
  }

  // Underground heat & skill gain
  if (params.isUnderground || comm.isRestricted) {
    const heatAdd = params.heatImpact ?? Math.max(4, qty * 2);
    state.player.heat = Math.min(100, state.player.heat + heatAdd);
    state.player.streetReputation = Math.min(100, state.player.streetReputation + 1);
  }
  awardSkillExperience(state, 'negotiation', 1.2);
  awardSkillExperience(state, 'organization', 0.8);

  const targetHood =
    prop?.neighborhoodId ?? comm.locationNeighborhoodId ?? state.player.currentNeighborhoodId;
  const handlingMinutes = getTradeHandlingMinutes(state.player.currentNeighborhoodId, targetHood);
  state.player.currentNeighborhoodId = targetHood;

  noteTutorialAction(state, 'buy_goods');

  return {
    ok: true,
    message: `Acquired ${qty} ${comm.unitLabel}(s) of ${comm.name} for ${formatCents(totalCost)}${params.onCredit ? ` on credit from ${creditorEntity.creditorName}` : ''}.`,
    handlingMinutes,
    txId: executedTxId,
  };
}

/**
 * Sell commodity units from player inventory to a funded property buyer or finite Spot Market exchange.
 * Strictly atomic: validates buyer inventory room, stale offer, and buyer funds BEFORE modifying inventory.
 */
export function sellCommodity(
  state: WorldState,
  params: {
    commodityId: CommodityId;
    quantity: number;
    unitPriceCents: number;
    buyerId: string;
    buyerName: string;
    propertyId?: string;
    counterpartyAccountId?: FinancialAccountId;
    isUnderground?: boolean;
    heatImpact?: number;
    txId?: string;
    expectedOfferId?: string;
    expectedOfferVersion?: number;
    expectedUnitPriceCents?: number;
    allowNegotiatedPriceOverride?: boolean;
    requirePropertyOffer?: boolean;
  }
): { ok: boolean; message: string; profitCents?: number; handlingMinutes?: number; txId?: string } {
  if (state.prison.isImprisoned) {
    return { ok: false, message: 'Cannot conduct street sales while imprisoned.' };
  }

  const qty = Math.floor(params.quantity);
  if (qty <= 0) return { ok: false, message: 'Quantity must be at least 1.' };

  const comm = state.market[params.commodityId];
  if (!comm) return { ok: false, message: 'Unknown commodity.' };

  const totalOwned = state.inventory
    .filter((l) => l.commodityId === params.commodityId)
    .reduce((sum, l) => sum + l.quantity, 0);

  if (totalOwned < qty) {
    return { ok: false, message: `You only have ${totalOwned} ${comm.unitLabel}(s) in storage.` };
  }

  const prop = params.propertyId ? state.properties[params.propertyId] : null;
  const linkedBiz = prop?.businessId ? state.businesses[prop.businessId] : null;
  const isSpotMarketSale =
    !params.propertyId || params.propertyId === 'spot_market' || params.buyerId === 'spot_market';

  if (linkedBiz && !linkedBiz.isOpen) {
    return { ok: false, message: `${linkedBiz.name} is closed and not accepting deliveries.` };
  }

  const mustValidatePropertyOffer =
    Boolean(params.requirePropertyOffer) ||
    params.expectedOfferId !== undefined ||
    params.expectedOfferVersion !== undefined;
  const isPropertyOfferSale = Boolean(
    prop?.activeOffer &&
      prop.activeOffer.side === 'buy_from_player' &&
      prop.activeOffer.commodityId === params.commodityId
  );

  // Stale / exhausted / replaced offer validation
  if (!isSpotMarketSale && mustValidatePropertyOffer) {
    if (!prop) {
      return { ok: false, message: 'Buyer location is no longer valid (stale offer rejected).' };
    }
    const offer = prop.activeOffer;
    if (!offer || offer.side !== 'buy_from_player' || offer.commodityId !== params.commodityId) {
      return { ok: false, message: 'Buyer offer is no longer available (exhausted or replaced).' };
    }
    if (params.expectedOfferId !== undefined && offer.id !== params.expectedOfferId) {
      return { ok: false, message: 'Buyer offer has been replaced (stale offer rejected).' };
    }
    if (
      params.expectedOfferVersion !== undefined &&
      (offer.offerVersion ?? 1) !== params.expectedOfferVersion
    ) {
      return { ok: false, message: 'Buyer offer changed before confirmation (stale offer rejected).' };
    }
    if (offer.expiresDay < state.day) {
      return { ok: false, message: 'Buyer offer has expired.' };
    }
  }

  if (isPropertyOfferSale && prop?.activeOffer) {
    if (prop.activeOffer.expiresDay < state.day) {
      return { ok: false, message: 'This buyer offer has expired.' };
    }
    if (qty > prop.activeOffer.quantityAvailable) {
      return {
        ok: false,
        message: `Buyer only wants ${prop.activeOffer.quantityAvailable} ${comm.unitLabel}(s).`,
      };
    }
    if (
      !params.allowNegotiatedPriceOverride &&
      params.expectedUnitPriceCents !== undefined &&
      prop.activeOffer.unitPriceCents !== ensureIntCents(params.expectedUnitPriceCents)
    ) {
      return { ok: false, message: 'Buyer quote changed before confirmation.' };
    }
  }

  // Strict pre-payment buyer storage capacity validation (ZERO silent stock destruction!)
  if (isSpotMarketSale) {
    const maxCap = comm.storageCapacity ?? 240;
    if (comm.availableSupply + qty > maxCap) {
      return {
        ok: false,
        message: `Exchange warehouse full (room for ${Math.max(0, maxCap - comm.availableSupply)} more ${comm.unitLabel}(s)).`,
      };
    }
    const liveBid = getMarketBuyQuoteCents(state, params.commodityId);
    if (
      !params.allowNegotiatedPriceOverride &&
      params.expectedUnitPriceCents !== undefined &&
      Math.abs(liveBid - ensureIntCents(params.expectedUnitPriceCents)) > 0
    ) {
      return { ok: false, message: 'Market bid quote changed before confirmation.' };
    }
  } else if (prop) {
    const availableRoom = getPropertyAvailableReceiveCapacity(state, prop, params.commodityId);
    if (qty > availableRoom) {
      return {
        ok: false,
        message: `${prop.name} cannot accept ${qty} ${comm.unitLabel}(s): only ${availableRoom} storage unit(s) free.`,
      };
    }
  }

  const unitPrice = ensureIntCents(params.unitPriceCents);
  const revenue = ensureIntCents(qty * unitPrice);

  // Resolve real funded buyer account
  const buyerAccount: FinancialAccountId = isSpotMarketSale
    ? `market:${params.commodityId}`
    : params.counterpartyAccountId ??
      prop?.activeOffer?.counterpartyAccountId ??
      (linkedBiz ? `biz:${linkedBiz.id}` : undefined) ??
      resolveOwnerAccountId(state, prop?.ownerId ?? params.buyerId, 'external_consumer_sector');

  if (!isExternalAccount(buyerAccount)) {
    const buyerFunds = getAccountBalanceCents(state, buyerAccount);
    if (buyerFunds < revenue) {
      return {
        ok: false,
        message: `Buyer lacks funds for ${formatCents(revenue)} (available budget: ${formatCents(buyerFunds)}).`,
      };
    }
  }

  const buyerEntity = resolveCreditorEntityFromAccount(
    state,
    buyerAccount,
    params.buyerId,
    params.buyerName
  );

  // Execute atomic payment FIRST; if rejected (e.g. duplicate txId), inventory remains completely untouched!
  const tx = executeTransfer(state, {
    txId: params.txId,
    sourceAccount: buyerEntity.creditorAccountId,
    destinationAccount: 'player_cash',
    amountCents: revenue,
    category: 'trade_sale',
    associatedEntityId: buyerEntity.creditorId,
    associatedEntityName: buyerEntity.creditorName,
    contractOrEventId: prop?.activeOffer?.id ?? null,
    description: `Sold ${qty} ${comm.unitLabel}(s) of ${comm.name} @ ${formatCents(unitPrice)}`,
  });
  if (!tx.ok) {
    return { ok: false, message: tx.reason ?? 'Sale failed.' };
  }

  // Deduct sold inventory lots & compute realized profit
  let remaining = qty;
  let costBasisCents = 0;
  for (let i = state.inventory.length - 1; i >= 0 && remaining > 0; i--) {
    const lot = state.inventory[i];
    if (lot.commodityId !== params.commodityId) continue;
    const take = Math.min(lot.quantity, remaining);
    costBasisCents += take * lot.unitCostCents;
    lot.quantity -= take;
    remaining -= take;
    if (lot.quantity <= 0) {
      state.inventory.splice(i, 1);
    }
  }

  const profit = revenue - costBasisCents;

  // Transfer exact delivered units into buyer storage (strict conservation — NO Math.min clipping!)
  if (isSpotMarketSale) {
    comm.availableSupply += qty;
  } else if (prop) {
    if (linkedBiz && linkedBiz.inputCommodityId === params.commodityId) {
      linkedBiz.inputStock += qty;
    } else {
      if (!prop.merchandiseStock) prop.merchandiseStock = {};
      prop.merchandiseStock[params.commodityId] =
        (prop.merchandiseStock[params.commodityId] ?? 0) + qty;
    }
    syncPropertyStorageUsed(state, prop);
  }
  comm.recentSupply = (comm.recentSupply ?? 0) + qty;

  if (params.isUnderground || comm.isRestricted) {
    const heatAdd = params.heatImpact ?? Math.max(5, qty * 2);
    state.player.heat = Math.min(100, state.player.heat + heatAdd);
    state.player.streetReputation = Math.min(100, state.player.streetReputation + 2);
  } else {
    state.player.publicReputation = Math.min(100, state.player.publicReputation + 1);
  }

  awardSkillExperience(state, 'negotiation', 1.4);
  awardSkillExperience(state, 'accounting', 0.9);

  if (isPropertyOfferSale && prop?.activeOffer) {
    prop.activeOffer.quantityAvailable = Math.max(0, prop.activeOffer.quantityAvailable - qty);
    if (prop.activeOffer.quantityAvailable === 0) {
      prop.activeOffer = null;
    }
  }

  const targetHood =
    prop?.neighborhoodId ?? comm.locationNeighborhoodId ?? state.player.currentNeighborhoodId;
  const handlingMinutes = getTradeHandlingMinutes(state.player.currentNeighborhoodId, targetHood);
  state.player.currentNeighborhoodId = targetHood;

  return {
    ok: true,
    message: `Sold ${qty} ${comm.unitLabel}(s) of ${comm.name} for ${formatCents(revenue)} (${profit >= 0 ? 'net +' : 'net '}${formatCents(profit)}).`,
    profitCents: profit,
    handlingMinutes,
    txId: tx.entry?.txId,
  };
}

/**
 * Bank deposit / withdrawal (strictly conserved internal transfer).
 */
export function transferBankFunds(
  state: WorldState,
  direction: 'deposit' | 'withdraw',
  amountCents: number
): { ok: boolean; message: string } {
  const amt = ensureIntCents(amountCents);
  if (amt <= 0) return { ok: false, message: 'Enter a positive amount.' };

  const source = direction === 'deposit' ? 'player_cash' : 'player_bank';
  const dest = direction === 'deposit' ? 'player_bank' : 'player_cash';

  const res = executeTransfer(state, {
    sourceAccount: source,
    destinationAccount: dest,
    amountCents: amt,
    category: 'bank_transfer',
    associatedEntityId: 'bank_first_chicago',
    associatedEntityName: 'First Continental Bank of Chicago',
    description: direction === 'deposit' ? 'Cash deposit into bank account' : 'Cash withdrawal from bank account',
  });

  if (!res.ok) return { ok: false, message: res.reason ?? 'Transfer failed.' };
  return {
    ok: true,
    message:
      direction === 'deposit'
        ? `Deposited ${formatCents(amt)} into First Continental Bank.`
        : `Withdrew ${formatCents(amt)} in cash.`,
  };
}

/**
 * Apply for a legitimate job at an open property with a job opening.
 */
export function acceptEmployment(
  state: WorldState,
  propertyId: string
): { ok: boolean; message: string } {
  if (state.prison.isImprisoned) {
    return { ok: false, message: 'Cannot accept outside employment while imprisoned.' };
  }
  const prop = state.properties[propertyId];
  if (!prop || !prop.jobOpening) {
    return { ok: false, message: 'No job opening at this location.' };
  }
  if (prop.businessId && state.businesses[prop.businessId] && !state.businesses[prop.businessId].isOpen) {
    return { ok: false, message: `${prop.name} is closed and no longer hiring.` };
  }
  const job = prop.jobOpening;
  state.player.employment = {
    propertyId: prop.id,
    employerNpcId: prop.managerNpcId ?? 'npc_accountant_hale',
    title: job.title,
    shiftWageCents: job.shiftWageCents,
    shiftHours: job.shiftHours,
    fatigueCost: job.fatigueCost,
    primarySkill: job.primarySkill,
    shiftsCompleted: 0,
  };
  return {
    ok: true,
    message: `Hired as ${job.title} at ${prop.name} (${formatCents(job.shiftWageCents)} per ${job.shiftHours}h shift).`,
  };
}

/**
 * Complete a work shift: paid from actual employer business/entity account (or external labor market
 * for non-business civic/firm employers), consumes real time & fatigue, builds skill.
 */
export function workCurrentShift(state: WorldState): {
  ok: boolean;
  message: string;
  hoursWorked: number;
  wageCents: number;
} {
  if (state.prison.isImprisoned) {
    return { ok: false, message: 'You are serving a sentence in Cook County Penitentiary.', hoursWorked: 0, wageCents: 0 };
  }
  const emp = state.player.employment;
  if (!emp) {
    return { ok: false, message: 'You have no active employment. Visit a business on the City map to apply.', hoursWorked: 0, wageCents: 0 };
  }
  if (state.player.fatigue >= 88) {
    return { ok: false, message: 'Too exhausted to work a shift safely. Rest at your apartment first.', hoursWorked: 0, wageCents: 0 };
  }

  const prop = state.properties[emp.propertyId];
  const linkedBiz = prop?.businessId ? state.businesses[prop.businessId] : null;
  if (linkedBiz && !linkedBiz.isOpen) {
    state.player.employment = null;
    return {
      ok: false,
      message: `${linkedBiz.name} has closed permanently. You must find new employment.`,
      hoursWorked: 0,
      wageCents: 0,
    };
  }

  const enduranceFactor = 1 - Math.min(0.35, state.player.skills.endurance.value / 260);
  const actualFatigue = Math.max(10, Math.round(emp.fatigueCost * enduranceFactor));

  const skillVal = state.player.skills[emp.primarySkill]?.value ?? 10;
  const skillBonusCents = Math.round((emp.shiftWageCents * Math.min(25, Math.floor(skillVal / 4))) / 100);
  const totalWage = ensureIntCents(emp.shiftWageCents + skillBonusCents);

  // Known employers (tracked businesses, organizations, or NPC owners) are strictly responsible
  // for funding their own payroll — NEVER silently substitute unrelated external_labor_market money.
  let payerAccount: FinancialAccountId;
  let employerDisplayName = prop?.name ?? 'Employer';
  if (linkedBiz) {
    payerAccount = `biz:${linkedBiz.id}`;
    employerDisplayName = linkedBiz.name;
  } else if (prop?.ownerId && state.organizations[prop.ownerId]) {
    payerAccount = `org:${prop.ownerId}`;
    employerDisplayName = state.organizations[prop.ownerId].name;
  } else if (prop?.ownerId && state.npcs[prop.ownerId]) {
    payerAccount = `npc:${prop.ownerId}`;
    const ownerNpc = state.npcs[prop.ownerId];
    employerDisplayName = `${ownerNpc.firstName} ${ownerNpc.lastName}`;
  } else {
    payerAccount = 'external_labor_market';
  }

  if (!isExternalAccount(payerAccount)) {
    const employerBalance = getAccountBalanceCents(state, payerAccount);
    if (employerBalance < totalWage) {
      return {
        ok: false,
        message: `${employerDisplayName} cannot cover ${formatCents(totalWage)} shift payroll today (available funds: ${formatCents(employerBalance)}).`,
        hoursWorked: 0,
        wageCents: 0,
      };
    }
  }

  const tx = executeTransfer(state, {
    sourceAccount: payerAccount,
    destinationAccount: 'player_cash',
    amountCents: totalWage,
    category: 'employment',
    associatedEntityId: emp.propertyId,
    associatedEntityName: prop?.name ?? 'Employer',
    description: `${emp.title} shift wages (${emp.shiftHours}h)`,
  });
  if (!tx.ok) {
    return { ok: false, message: tx.reason ?? 'Employer could not meet payroll today.', hoursWorked: 0, wageCents: 0 };
  }

  emp.shiftsCompleted += 1;
  state.player.fatigue = Math.min(100, state.player.fatigue + actualFatigue);
  state.player.stress = Math.min(100, state.player.stress + 5);
  state.player.publicReputation = Math.min(100, state.player.publicReputation + 1);

  awardSkillExperience(state, emp.primarySkill, 2.2);
  awardSkillExperience(state, 'discipline', 1.0);

  const boss = state.npcs[emp.employerNpcId];
  if (boss) {
    boss.knownByPlayer = true;
    boss.relationshipToPlayer.familiarity = Math.min(100, boss.relationshipToPlayer.familiarity + 4);
    boss.relationshipToPlayer.trust = Math.min(100, boss.relationshipToPlayer.trust + 2);
    boss.relationshipToPlayer.respect = Math.min(100, boss.relationshipToPlayer.respect + 2);
    boss.relationshipToPlayer.lastInteractionDay = state.day;
    boss.relationshipToPlayer.lastChangeReason = 'Completed reliable paid work shift.';
  }

  noteTutorialAction(state, 'work_shift');

  return {
    ok: true,
    message: `Completed ${emp.shiftHours}h shift as ${emp.title} at ${prop?.name ?? 'work'}. Earned ${formatCents(totalWage)}.`,
    hoursWorked: emp.shiftHours,
    wageCents: totalWage,
  };
}

/**
 * Purchase a property (and any linked business), crediting the actual seller account.
 */
export function purchaseProperty(
  state: WorldState,
  propertyId: string
): { ok: boolean; message: string } {
  if (state.prison.isImprisoned) {
    return { ok: false, message: 'Cannot sign property deeds from prison.' };
  }
  const prop = state.properties[propertyId];
  if (!prop) return { ok: false, message: 'Property not found.' };
  if (!prop.forSale || prop.ownerId === 'player') {
    return { ok: false, message: 'This property is not currently for sale.' };
  }

  const price = ensureIntCents(prop.valueCents);
  const totalAvailable = state.accounts.player_cash + state.accounts.player_bank;
  if (totalAvailable < price) {
    return {
      ok: false,
      message: `Insufficient combined cash & bank funds. Need ${formatCents(price)}, available ${formatCents(totalAvailable)}.`,
    };
  }

  const previousOwnerId = prop.ownerId;
  const sellerAccount = resolveOwnerAccountId(state, previousOwnerId, 'external_landlords');

  const fromBank = Math.min(state.accounts.player_bank, price);
  const fromCash = price - fromBank;

  if (fromBank > 0) {
    const res = executeTransfer(state, {
      sourceAccount: 'player_bank',
      destinationAccount: sellerAccount,
      amountCents: fromBank,
      category: 'property_purchase',
      associatedEntityId: prop.id,
      associatedEntityName: prop.name,
      description: `Deed closing payment (bank) for ${prop.name} to ${prop.ownerName}`,
    });
    if (!res.ok) return { ok: false, message: res.reason ?? 'Bank closing failed.' };
  }
  if (fromCash > 0) {
    const res = executeTransfer(state, {
      sourceAccount: 'player_cash',
      destinationAccount: sellerAccount,
      amountCents: fromCash,
      category: 'property_purchase',
      associatedEntityId: prop.id,
      associatedEntityName: prop.name,
      description: `Deed closing payment (cash) for ${prop.name} to ${prop.ownerName}`,
    });
    if (!res.ok) return { ok: false, message: res.reason ?? 'Cash closing failed.' };
  }

  prop.ownerId = 'player';
  prop.ownerName = `${state.player.firstName} ${state.player.lastName}`;
  prop.forSale = false;
  prop.occupancyPct = Math.max(prop.occupancyPct, 80);

  if (prop.businessId && state.businesses[prop.businessId]) {
    const biz = state.businesses[prop.businessId];
    // Settle prior owner's residual operating cash cleanly with zero money creation/destruction
    if (biz.operatingFundsCents > 0) {
      executeTransfer(state, {
        sourceAccount: `biz:${biz.id}`,
        destinationAccount: sellerAccount,
        amountCents: biz.operatingFundsCents,
        category: 'business_owner_draw',
        associatedEntityId: biz.id,
        associatedEntityName: biz.name,
        description: `Prior owner final operating cash settlement for ${biz.name}`,
        recordInPlayerLedger: false,
      });
    } else if (biz.operatingFundsCents < 0) {
      executeTransfer(state, {
        sourceAccount: 'external_consumer_sector',
        destinationAccount: `biz:${biz.id}`,
        amountCents: Math.abs(biz.operatingFundsCents),
        category: 'business_capital_contribution',
        associatedEntityId: biz.id,
        associatedEntityName: biz.name,
        description: `Escrow clearance of prior owner deficit on ${biz.name}`,
        recordInPlayerLedger: false,
      });
    }

    biz.ownerId = 'player';
    biz.isOpen = true;
    biz.closureStatus = 'open';
    biz.closedDay = null;
    biz.consecutiveInsolventDays = 0;
    biz.inputStock = Math.max(biz.inputStock, 4);
    // Player now holds the deed: commercial building carry/tax paid to municipal tax rather than landlord rent
    biz.landlordAccountId = 'external_municipal_court';
    biz.dailyRentCents = Math.round(prop.dailyRentCents * 0.25);
    syncPlayerBusinessFundsAccount(state);
  }

  state.player.publicReputation = Math.min(100, state.player.publicReputation + 8);
  state.player.milestones.unshift({
    day: state.day,
    title: `Acquired ${prop.name}`,
    detail: `Closed deed at ${prop.address} for ${formatCents(price)}.`,
  });

  awardSkillExperience(state, 'businessManagement', 4.0);
  awardSkillExperience(state, 'legal', 2.0);

  return {
    ok: true,
    message: `Deed recorded! You now own ${prop.name} (${prop.address}).`,
  };
}

/**
 * Explicit owner capital contribution from player cash/bank into a specific player business.
 */
export function contributeBusinessCapital(
  state: WorldState,
  businessId: string,
  amountCents: number,
  source: 'player_cash' | 'player_bank' = 'player_cash'
): { ok: boolean; message: string } {
  const biz = state.businesses[businessId];
  if (!biz || biz.ownerId !== 'player') {
    return { ok: false, message: 'You do not own this business.' };
  }
  const amt = ensureIntCents(amountCents);
  if (amt <= 0) return { ok: false, message: 'Enter a positive amount.' };

  const res = executeTransfer(state, {
    sourceAccount: source,
    destinationAccount: `biz:${biz.id}`,
    amountCents: amt,
    category: 'business_capital_contribution',
    associatedEntityId: biz.id,
    associatedEntityName: biz.name,
    description: `Owner capital contribution to ${biz.name}`,
  });
  if (!res.ok) return { ok: false, message: res.reason ?? 'Insufficient personal funds.' };

  // Re-opening a closed business requires positive working capital
  if (!biz.isOpen && biz.operatingFundsCents >= biz.dailyPayrollCents + biz.dailyMaintenanceCents) {
    biz.isOpen = true;
    biz.closureStatus = 'open';
    biz.consecutiveInsolventDays = 0;
    const prop = state.properties[biz.propertyId];
    if (prop) prop.occupancyPct = 75;
  }

  return {
    ok: true,
    message: `Contributed ${formatCents(amt)} to ${biz.name} operating funds.`,
  };
}

/**
 * Restock a player-owned business from player inventory OR by purchasing finite market stock.
 * Uses business operating funds first; if short and player has personal cash, performs an explicit
 * logged capital contribution before paying the market exchange (never silent personal spending).
 */
export function restockPlayerBusiness(
  state: WorldState,
  businessId: string,
  units: number,
  useMarketCash: boolean
): { ok: boolean; message: string } {
  const biz = state.businesses[businessId];
  if (!biz || biz.ownerId !== 'player') {
    return { ok: false, message: 'You do not own this business.' };
  }
  if (!biz.isOpen) {
    return { ok: false, message: `${biz.name} is closed. Contribute working capital to reopen first.` };
  }
  const qty = Math.floor(units);
  if (qty <= 0) return { ok: false, message: 'Select at least 1 unit.' };

  const room = biz.storageCapacity - biz.inputStock;
  if (room < qty) {
    return { ok: false, message: `Business storage only has room for ${room} more unit(s).` };
  }

  const comm = state.market[biz.inputCommodityId];
  if (!comm) return { ok: false, message: 'Supply commodity missing.' };

  if (!useMarketCash) {
    const owned = state.inventory
      .filter((l) => l.commodityId === biz.inputCommodityId)
      .reduce((s, l) => s + l.quantity, 0);
    if (owned < qty) {
      return {
        ok: false,
        message: `You only hold ${owned} ${comm.unitLabel}(s) of ${comm.name} in inventory.`,
      };
    }
    let rem = qty;
    for (let i = state.inventory.length - 1; i >= 0 && rem > 0; i--) {
      if (state.inventory[i].commodityId !== biz.inputCommodityId) continue;
      const take = Math.min(state.inventory[i].quantity, rem);
      state.inventory[i].quantity -= take;
      rem -= take;
      if (state.inventory[i].quantity <= 0) state.inventory.splice(i, 1);
    }
    biz.inputStock += qty;
    return { ok: true, message: `Transferred ${qty} ${comm.unitLabel}(s) of ${comm.name} to ${biz.name}.` };
  }

  // Enforce finite market supply
  if (qty > comm.availableSupply) {
    comm.attemptedDemand = (comm.attemptedDemand ?? 0) + qty;
    return {
      ok: false,
      message: `Market only has ${comm.availableSupply} ${comm.unitLabel}(s) of ${comm.name} in stock.`,
    };
  }

  const askPrice = getMarketSellQuoteCents(state, comm.id);
  const totalCost = ensureIntCents(qty * askPrice);

  if (biz.operatingFundsCents < totalCost) {
    const shortfall = totalCost - Math.max(0, biz.operatingFundsCents);
    if (state.accounts.player_cash < shortfall) {
      return {
        ok: false,
        message: `Insufficient business & cash funds (need ${formatCents(totalCost)}).`,
      };
    }
    // Explicit capital contribution from owner cash into business account
    const capRes = executeTransfer(state, {
      sourceAccount: 'player_cash',
      destinationAccount: `biz:${biz.id}`,
      amountCents: shortfall,
      category: 'business_capital_contribution',
      associatedEntityId: biz.id,
      associatedEntityName: biz.name,
      description: `Owner capital contribution for ${biz.name} restock`,
    });
    if (!capRes.ok) return { ok: false, message: capRes.reason ?? 'Capital transfer failed.' };
  }

  const tx = executeTransfer(state, {
    sourceAccount: `biz:${biz.id}`,
    destinationAccount: `market:${comm.id}`,
    amountCents: totalCost,
    category: 'business_restock',
    associatedEntityId: biz.id,
    associatedEntityName: biz.name,
    description: `Restocked ${qty} ${comm.unitLabel}(s) of ${comm.name} for ${biz.name}`,
  });
  if (!tx.ok) return { ok: false, message: tx.reason ?? 'Insufficient business funds to restock.' };

  biz.inputStock += qty;
  comm.availableSupply = Math.max(0, comm.availableSupply - qty);
  comm.recentDemand = (comm.recentDemand ?? 0) + qty;
  return {
    ok: true,
    message: `Restocked ${biz.name} with ${qty} ${comm.unitLabel}(s) of ${comm.name} for ${formatCents(totalCost)}.`,
  };
}

/**
 * Transfer profits from separate Business Operating Funds into Player Cash or Bank.
 */
export function withdrawBusinessFunds(
  state: WorldState,
  amountCents: number,
  destination: 'player_cash' | 'player_bank',
  businessId?: string
): { ok: boolean; message: string } {
  const amt = ensureIntCents(amountCents);
  if (amt <= 0) return { ok: false, message: 'Enter a positive amount.' };

  const targetBiz = businessId
    ? state.businesses[businessId]
    : Object.values(state.businesses)
        .filter((b) => b.ownerId === 'player' && b.operatingFundsCents > 0)
        .sort((a, b) => b.operatingFundsCents - a.operatingFundsCents)[0];

  if (!targetBiz || targetBiz.ownerId !== 'player') {
    return { ok: false, message: 'No funded player-owned business available for withdrawal.' };
  }

  const tx = executeTransfer(state, {
    sourceAccount: `biz:${targetBiz.id}`,
    destinationAccount: destination,
    amountCents: amt,
    category: 'business_owner_draw',
    associatedEntityId: targetBiz.id,
    associatedEntityName: targetBiz.name,
    description: `Owner draw from ${targetBiz.name} to ${destination === 'player_cash' ? 'cash' : 'bank'}`,
  });
  if (!tx.ok) return { ok: false, message: tx.reason ?? 'Unable to transfer funds.' };
  return { ok: true, message: `Transferred ${formatCents(amt)} from ${targetBiz.name} operating funds.` };
}

/**
 * Repay an active player debt (partial or full), crediting the actual creditor account.
 */
export function repayDebt(
  state: WorldState,
  debtId: string,
  amountCents: number
): { ok: boolean; message: string } {
  const debt = state.debts.find(
    (d) => d.id === debtId && (d.status === 'active' || d.status === 'defaulted')
  );
  if (!debt) return { ok: false, message: 'Active debt not found.' };

  const pay = Math.min(debt.remainingCents, ensureIntCents(amountCents));
  if (pay <= 0) return { ok: false, message: 'Payment must be positive.' };

  const creditorAccount = resolveDebtCreditorAccountId(state, debt);

  const tx = executeTransfer(state, {
    sourceAccount: 'player_cash',
    destinationAccount: creditorAccount,
    amountCents: pay,
    category: 'debt_repayment',
    associatedEntityId: debt.creditorId,
    associatedEntityName: debt.creditorName,
    contractOrEventId: debt.contractOrLeaseId ?? debt.id,
    description: `Debt repayment to ${debt.creditorName}`,
  });
  if (!tx.ok) return { ok: false, message: tx.reason ?? 'Insufficient cash on hand.' };

  debt.remainingCents = ensureIntCents(debt.remainingCents - pay);
  debt.paymentsReceivedCents = ensureIntCents((debt.paymentsReceivedCents ?? 0) + pay);

  if (debt.remainingCents <= 0) {
    debt.status = 'paid';
    debt.enforcementStage = 'current';
    if (debt.obligationType === 'rent_arrears') {
      state.player.missedRentDays = 0;
      if (state.pendingDecisions) {
        for (const pd of state.pendingDecisions) {
          if (pd.category === 'housing_eviction') pd.resolved = true;
        }
      }
    }
  }
  reconcilePlayerDebtAccount(state);

  const contactNpcId = debt.representativeNpcId ?? debt.creditorId;
  const creditor = state.npcs[contactNpcId];
  if (creditor) {
    creditor.relationshipToPlayer.trust = Math.min(100, creditor.relationshipToPlayer.trust + 10);
    creditor.relationshipToPlayer.respect = Math.min(100, creditor.relationshipToPlayer.respect + 8);
    creditor.relationshipToPlayer.resentment = Math.max(0, creditor.relationshipToPlayer.resentment - 12);
    creditor.relationshipToPlayer.personalObligation = Math.min(
      100,
      creditor.relationshipToPlayer.personalObligation + 15
    );
    creditor.relationshipToPlayer.lastInteractionDay = state.day;
    creditor.relationshipToPlayer.lastChangeReason = `Paid ${formatCents(pay)} toward outstanding debt.`;
    creditor.memories.unshift({
      id: `mem_debt_pay_${state.day}_${creditor.memories.length}`,
      day: state.day,
      category: 'deal_success',
      summary: `Honored debt repayment of ${formatCents(pay)} to ${debt.creditorName}.`,
      emotionalImpact: 14,
      importance: 55,
      confidence: 100,
      sourceNpcId: 'player',
      financialImpactCents: pay,
    });
  }

  return {
    ok: true,
    message:
      debt.status === 'paid'
        ? `Paid off debt to ${debt.creditorName} in full (${formatCents(pay)}).`
        : `Paid ${formatCents(pay)} to ${debt.creditorName}. Remaining balance: ${formatCents(debt.remainingCents)}.`,
  };
}

/**
 * Purchase a personal vehicle, storage upgrade, tailored suit, or heirloom watch from Chicago dealers.
 */
export function buyPossession(
  state: WorldState,
  catalogId: string
): { ok: boolean; message: string } {
  if (state.prison.isImprisoned) {
    return { ok: false, message: 'Cannot buy vehicles or personal goods from prison.' };
  }
  const item = POSSESSIONS_CATALOG.find((p) => p.id === catalogId);
  if (!item) return { ok: false, message: 'Catalog item not found.' };

  if (state.player.possessions.some((p) => p.id === item.id)) {
    return { ok: false, message: `You already own ${item.name}.` };
  }

  const price = ensureIntCents(item.purchaseValueCents);
  const totalAvailable = state.accounts.player_cash + state.accounts.player_bank;
  if (totalAvailable < price) {
    return {
      ok: false,
      message: `Insufficient cash & bank funds for ${item.name} (need ${formatCents(price)}).`,
    };
  }

  const fromCash = Math.min(state.accounts.player_cash, price);
  const fromBank = price - fromCash;

  if (fromCash > 0) {
    executeTransfer(state, {
      sourceAccount: 'player_cash',
      destinationAccount: 'external_retail_dealers',
      amountCents: fromCash,
      category: 'possession_purchase',
      associatedEntityId: item.id,
      associatedEntityName: item.name,
      description: `Purchased ${item.name} (cash)`,
    });
  }
  if (fromBank > 0) {
    executeTransfer(state, {
      sourceAccount: 'player_bank',
      destinationAccount: 'external_retail_dealers',
      amountCents: fromBank,
      category: 'possession_purchase',
      associatedEntityId: item.id,
      associatedEntityName: item.name,
      description: `Purchased ${item.name} (bank draft)`,
    });
  }

  state.player.possessions.push({
    id: item.id,
    name: item.name,
    category: item.category,
    purchaseValueCents: price,
    dailyUpkeepCents: item.dailyUpkeepCents,
    statusBonus: item.statusBonus,
    storageBonusUnits: item.storageBonusUnits,
    condition: 100,
    description: item.description,
  });

  state.player.publicReputation = clamp(
    state.player.publicReputation + Math.ceil(item.statusBonus * 0.6),
    0,
    100
  );
  state.player.streetReputation = clamp(
    state.player.streetReputation + Math.floor(item.statusBonus * 0.4),
    0,
    100
  );
  state.player.milestones.unshift({
    day: state.day,
    title: `Acquired ${item.name}`,
    detail:
      item.storageBonusUnits > 0
        ? `Purchased for ${formatCents(price)} (+${item.storageBonusUnits} cargo storage units).`
        : `Purchased for ${formatCents(price)}.`,
  });

  return {
    ok: true,
    message: `Acquired ${item.name} for ${formatCents(price)}${
      item.storageBonusUnits > 0 ? ` (+${item.storageBonusUnits} storage units)` : ''
    }.`,
  };
}

/**
 * Liquidate an owned possession to Chicago dealers for immediate recovery cash.
 */
export function sellPossession(
  state: WorldState,
  possessionId: string
): { ok: boolean; message: string; saleValueCents?: number } {
  if (state.prison.isImprisoned) {
    return { ok: false, message: 'Cannot sell personal possessions while imprisoned.' };
  }
  const idx = state.player.possessions.findIndex((p) => p.id === possessionId);
  if (idx === -1) return { ok: false, message: 'Possession not found.' };

  const item = state.player.possessions[idx];
  const storage = getPlayerStorageSummary(state);
  if (item.storageBonusUnits > 0 && storage.maxUnits - item.storageBonusUnits < storage.usedUnits) {
    return {
      ok: false,
      message: `Unload ${storage.usedUnits - (storage.maxUnits - item.storageBonusUnits)} storage unit(s) of inventory before selling ${item.name}.`,
    };
  }

  const resaleRate = 0.55 + (item.condition / 100) * 0.22; // 55%..77% based on condition
  const resaleCents = Math.max(1000, ensureIntCents(item.purchaseValueCents * resaleRate));

  const tx = executeTransfer(state, {
    sourceAccount: 'external_retail_dealers',
    destinationAccount: 'player_cash',
    amountCents: resaleCents,
    category: 'possession_sale',
    associatedEntityId: item.id,
    associatedEntityName: item.name,
    description: `Sold ${item.name} to Chicago estate & auto dealer`,
  });
  if (!tx.ok) return { ok: false, message: tx.reason ?? 'Dealer sale failed.' };

  state.player.possessions.splice(idx, 1);
  return {
    ok: true,
    message: `Sold ${item.name} for ${formatCents(resaleCents)} cash.`,
    saleValueCents: resaleCents,
  };
}

/**
 * Switch player residential housing tier (recovery downsize to Boarding Room or upgrade back to Walk-Up / Flat).
 */
export function changeHousingTier(
  state: WorldState,
  targetTier: HousingTierId
): { ok: boolean; message: string } {
  if (state.prison.isImprisoned) {
    return { ok: false, message: 'Cannot change housing leases while imprisoned.' };
  }
  const cfg = HOUSING_TIERS[targetTier];
  if (!cfg) return { ok: false, message: 'Invalid housing tier.' };
  if ((state.player.housingTier ?? 'walkup_apartment') === targetTier) {
    return { ok: false, message: `You are already residing in a ${cfg.name}.` };
  }

  const storage = getPlayerStorageSummary(state);
  const newMaxUnits = storage.maxUnits - state.player.baseStorageCapacity + cfg.storageCapacity;
  if (newMaxUnits < storage.usedUnits) {
    return {
      ok: false,
      message: `Clear ${storage.usedUnits - newMaxUnits} storage unit(s) of inventory before downsizing to ${cfg.name}.`,
    };
  }

  // Require clearing defaulted/terminated landlord arrears before leasing a higher-tier apartment
  if (targetTier !== 'boarding_room') {
    const overdueRent = state.debts.find(
      (d) =>
        d.debtorId === 'player' &&
        d.obligationType === 'rent_arrears' &&
        d.status !== 'paid' &&
        (d.enforcementStage === 'terminated' || d.status === 'defaulted')
    );
    if (overdueRent && overdueRent.remainingCents > 0) {
      return {
        ok: false,
        message: `Settle your terminated landlord arrears (${formatCents(overdueRent.remainingCents)}) before signing a new apartment lease.`,
      };
    }
  }

  if (cfg.securityDepositCents > 0) {
    const tx = executeTransfer(state, {
      sourceAccount: 'player_cash',
      destinationAccount: 'external_landlords',
      amountCents: cfg.securityDepositCents,
      category: 'rent',
      associatedEntityId: state.player.residencePropertyId,
      associatedEntityName: 'Kowalczyk Realty',
      description: `Lease security deposit for ${cfg.name}`,
    });
    if (!tx.ok) {
      return {
        ok: false,
        message: `Need ${formatCents(cfg.securityDepositCents)} cash for lease deposit.`,
      };
    }
  }

  const homeHood = state.neighborhoods[state.player.homeNeighborhoodId];
  const baseHoodRent = homeHood?.rentLevelCents ?? GAME_CONFIG.apartmentDailyRentBaseCents;
  const newDailyRent =
    cfg.fixedDailyRentCents !== null
      ? cfg.fixedDailyRentCents
      : ensureIntCents(baseHoodRent + cfg.rentOffsetCents);

  state.player.housingTier = targetTier;
  state.player.dailyRentCents = newDailyRent;
  state.player.baseStorageCapacity = cfg.storageCapacity;

  const resProp = state.properties[state.player.residencePropertyId];
  if (resProp) {
    resProp.name = cfg.name;
    resProp.dailyRentCents = newDailyRent;
    resProp.occupancyPct = 100;
    resProp.description = cfg.description;
  }

  if (targetTier === 'boarding_room' && state.pendingDecisions) {
    for (const pd of state.pendingDecisions) {
      if (pd.category === 'housing_eviction') pd.resolved = true;
    }
  }

  return {
    ok: true,
    message: `Moved into ${cfg.name} (${formatCents(newDailyRent)}/day, ${cfg.storageCapacity} base storage units).`,
  };
}

/**
 * Pay weekly family kick-up tribute (for Associates and above) directly to org treasury.
 */
export function payFamilyKickUp(
  state: WorldState,
  amountCents: number
): { ok: boolean; message: string } {
  if (!state.player.organizationId || state.player.rank === 'Civilian') {
    return { ok: false, message: 'You are not affiliated with a family.' };
  }
  const org = state.organizations[state.player.organizationId];
  if (!org) return { ok: false, message: 'Organization not found.' };

  const remaining = Math.max(
    0,
    state.player.weeklyKickUpCents - state.player.kickUpPaidThisWeekCents
  );
  if (remaining <= 0) {
    return { ok: false, message: 'This week’s kick-up envelope is already settled in full.' };
  }

  const pay = Math.min(remaining, ensureIntCents(amountCents));
  const tx = executeTransfer(state, {
    sourceAccount: 'player_cash',
    destinationAccount: `org:${org.id}`,
    amountCents: pay,
    category: 'kick_up',
    associatedEntityId: org.id,
    associatedEntityName: org.name,
    description: `Weekly kick-up envelope to ${org.name}`,
  });
  if (!tx.ok) return { ok: false, message: tx.reason ?? 'Not enough cash on hand.' };

  state.player.kickUpPaidThisWeekCents = ensureIntCents(
    state.player.kickUpPaidThisWeekCents + pay
  );
  state.player.streetReputation = Math.min(100, state.player.streetReputation + 2);

  const boss = state.npcs[org.bossNpcId];
  if (boss) {
    boss.relationshipToPlayer.trust = Math.min(100, boss.relationshipToPlayer.trust + 4);
    boss.relationshipToPlayer.respect = Math.min(100, boss.relationshipToPlayer.respect + 4);
    boss.memories.unshift({
      id: `mem_kickup_${state.day}_${boss.memories.length}`,
      day: state.day,
      category: 'kick_up',
      summary: `Delivered ${formatCents(pay)} kick-up envelope on time.`,
      emotionalImpact: 12,
      importance: 50,
      confidence: 100,
      sourceNpcId: 'player',
      financialImpactCents: pay,
    });
  }

  return {
    ok: true,
    message: `Delivered ${formatCents(pay)} envelope to ${org.name}.`,
  };
}

/**
 * Daily operational tick for all player-owned and NPC-owned businesses.
 * - Budget-aware & stock-target-aware restocking via market exchange accounts.
 * - Deducts payroll, maintenance, AND dailyRentCents to actual landlord accounts.
 * - Strictly separates business operating funds from owner personal cash (zero silent personal spending).
 * - Enforces persistent insolvency & permanent business closure consequences.
 */
export function processDailyBusinesses(
  state: WorldState,
  rng: SeededRNG
): { playerProfitCents: number; playerPayrollCents: number; playerRevenueCents: number } {
  let playerProfitCents = 0;
  let playerPayrollCents = 0;
  let playerRevenueCents = 0;

  for (const biz of Object.values(state.businesses)) {
    if (!biz.isOpen) continue;
    const hood = state.neighborhoods[biz.neighborhoodId];
    const cfg = BUSINESS_TYPE_CONFIGS[biz.businessType];
    const demandFactor = hood ? 0.55 + (hood.commercialDemand / 100) * 0.75 : 0.9;
    const repFactor = 0.72 + (biz.reputation / 100) * 0.48;
    const skillFactor =
      biz.ownerId === 'player'
        ? 1 + state.player.skills.businessManagement.value / 250
        : 1.0;

    // 1. Budget-aware NPC business restocking from finite market stock
    if (biz.ownerId !== 'player') {
      const targetStock = Math.min(biz.storageCapacity, biz.inputUnitsPerDay * 3);
      if (biz.inputStock < biz.inputUnitsPerDay * 2) {
        const comm = state.market[biz.inputCommodityId];
        const desiredQty = Math.max(0, targetStock - biz.inputStock);
        const askPrice = getMarketSellQuoteCents(state, comm.id);
        const dailyFixed = biz.dailyPayrollCents + biz.dailyMaintenanceCents + biz.dailyRentCents;
        const spendable = Math.max(0, biz.operatingFundsCents - Math.round(dailyFixed * 0.4));
        const maxAffordable = askPrice > 0 ? Math.floor(spendable / askPrice) : 0;
        const actualBuyQty = Math.min(desiredQty, comm.availableSupply, maxAffordable);

        if (actualBuyQty > 0) {
          const cost = ensureIntCents(actualBuyQty * askPrice);
          const restockTx = executeTransfer(state, {
            sourceAccount: `biz:${biz.id}`,
            destinationAccount: `market:${comm.id}`,
            amountCents: cost,
            category: 'business_restock',
            associatedEntityId: biz.id,
            associatedEntityName: biz.name,
            description: `${biz.name} restocked ${actualBuyQty}x ${comm.name}`,
            recordInPlayerLedger: false,
          });
          if (restockTx.ok) {
            biz.inputStock += actualBuyQty;
            comm.availableSupply = Math.max(0, comm.availableSupply - actualBuyQty);
            comm.recentDemand = (comm.recentDemand ?? 0) + actualBuyQty;
          }
        }
        const unmetQty = desiredQty - actualBuyQty;
        if (unmetQty > 0) {
          comm.attemptedDemand = (comm.attemptedDemand ?? 0) + unmetQty;
        }
      }
    }

    // 2. Daily production & customer revenue (explicitly from external_consumer_sector)
    const hasStock = biz.inputStock >= biz.inputUnitsPerDay;
    let revenue = 0;

    if (hasStock) {
      biz.inputStock -= biz.inputUnitsPerDay;
      biz.shortageDays = 0;
      const variance = rng.float(0.88, 1.14);
      revenue = ensureIntCents(
        cfg.baseDailyRevenuePerDemandCents * demandFactor * repFactor * skillFactor * variance
      );
      biz.reputation = Math.min(100, biz.reputation + 1);
    } else {
      biz.shortageDays += 1;
      revenue = ensureIntCents(cfg.baseDailyRevenuePerDemandCents * 0.2 * demandFactor);
      biz.reputation = Math.max(15, biz.reputation - 4);
      if (biz.ownerId === 'player') {
        state.notifications.unshift({
          id: `notif_shortage_${biz.id}_${state.day}`,
          day: state.day,
          timeLabel: '6:00 PM',
          sender: biz.name,
          subject: 'Supply Shortage Hurting Daily Sales',
          body: `${biz.name} ran short of ${state.market[biz.inputCommodityId].name}. Restock inventory in the Ledger to restore full revenue.`,
          category: 'business',
          read: false,
          urgent: true,
        });
      }
    }

    if (revenue > 0) {
      executeTransfer(state, {
        sourceAccount: 'external_consumer_sector',
        destinationAccount: `biz:${biz.id}`,
        amountCents: revenue,
        category: 'business_revenue',
        associatedEntityId: biz.id,
        associatedEntityName: biz.name,
        description: `Daily sales revenue — ${biz.name}${hasStock ? '' : ' (shortage)'}`,
      });
    }

    // 3. Daily expenses: Payroll + Maintenance + Daily Rent to real landlord!
    const prop = state.properties[biz.propertyId];
    const landlordAccount: FinancialAccountId =
      biz.landlordAccountId ?? prop?.landlordAccountId ?? 'external_landlords';
    const rentDue = ensureIntCents(biz.dailyRentCents);
    const payrollDue = ensureIntCents(biz.dailyPayrollCents);
    const maintDue = ensureIntCents(biz.dailyMaintenanceCents);
    const totalExpenses = payrollDue + maintDue + rentDue;

    let unpaidPayrollAndMaint = 0;
    let unpaidRent = 0;
    let rentActuallyPaid = 0;

    // Pay payroll from business account ONLY (never auto-spend owner personal cash!)
    // Distribute funded wages to named NPCs employed at this business first, then remainder to external staff.
    const payPayroll = Math.min(Math.max(0, biz.operatingFundsCents), payrollDue);
    let remainingPayrollPool = payPayroll;
    const namedEmployees = Object.values(state.npcs).filter(
      (n) =>
        n.status === 'active' &&
        n.employment?.employerType === 'business' &&
        n.employment.employerId === biz.id
    );
    for (const empNpc of namedEmployees) {
      const targetWage = ensureIntCents(empNpc.employment?.dailyWageCents ?? 5500);
      const actualWage = Math.min(remainingPayrollPool, targetWage);
      if (actualWage > 0) {
        const wtx = executeTransfer(state, {
          sourceAccount: `biz:${biz.id}`,
          destinationAccount: `npc:${empNpc.id}`,
          amountCents: actualWage,
          category: 'payroll',
          associatedEntityId: biz.id,
          associatedEntityName: biz.name,
          description: `Daily wages to ${empNpc.firstName} ${empNpc.lastName} — ${biz.name}`,
          recordInPlayerLedger: biz.ownerId === 'player',
        });
        if (wtx.ok) {
          remainingPayrollPool -= actualWage;
          if (empNpc.employment) {
            empNpc.employment.daysEmployed += 1;
            empNpc.employment.missedPaydays = actualWage < targetWage ? empNpc.employment.missedPaydays + 1 : 0;
          }
          if (state.npcSimulationMetrics) {
            state.npcSimulationMetrics.totalWagesPaidCents += actualWage;
          }
        }
      } else if (empNpc.employment) {
        empNpc.employment.missedPaydays += 1;
      }
    }
    if (remainingPayrollPool > 0) {
      executeTransfer(state, {
        sourceAccount: `biz:${biz.id}`,
        destinationAccount: 'external_labor_market',
        amountCents: remainingPayrollPool,
        category: 'payroll',
        associatedEntityId: biz.id,
        associatedEntityName: biz.name,
        description: `Daily staff payroll — ${biz.name}`,
      });
    }
    unpaidPayrollAndMaint += payrollDue - payPayroll;

    // Pay maintenance
    const payMaint = Math.min(Math.max(0, biz.operatingFundsCents), maintDue);
    if (payMaint > 0) {
      executeTransfer(state, {
        sourceAccount: `biz:${biz.id}`,
        destinationAccount: 'external_wholesale_producers',
        amountCents: payMaint,
        category: 'business_expense',
        associatedEntityId: biz.id,
        associatedEntityName: biz.name,
        description: `Daily utilities & maintenance — ${biz.name}`,
      });
    }
    unpaidPayrollAndMaint += maintDue - payMaint;

    // Pay daily rent to actual landlord account (org:*, npc:*, player_cash, or external_landlords)
    if (rentDue > 0) {
      const payRent = Math.min(Math.max(0, biz.operatingFundsCents), rentDue);
      if (payRent > 0) {
        executeTransfer(state, {
          sourceAccount: `biz:${biz.id}`,
          destinationAccount: landlordAccount,
          amountCents: payRent,
          category: 'business_rent',
          associatedEntityId: biz.id,
          associatedEntityName: biz.name,
          description: `Daily commercial rent/carry — ${biz.name}`,
        });
        rentActuallyPaid = payRent;
      }
      unpaidRent = rentDue - payRent;
    }

    const net = revenue - totalExpenses;
    biz.lastDailyRevenueCents = revenue;
    biz.lastDailyRentPaidCents = rentActuallyPaid;
    biz.lastDailyProfitCents = net;
    biz.totalLifetimeProfitCents = ensureIntCents(biz.totalLifetimeProfitCents + net);

    const shortfallToday = unpaidPayrollAndMaint + unpaidRent;
    if (shortfallToday > 0) {
      biz.consecutiveInsolventDays = (biz.consecutiveInsolventDays ?? 0) + 1;
      biz.reputation = Math.max(10, biz.reputation - 6);

      if (biz.ownerId === 'player') {
        if (unpaidPayrollAndMaint > 0) {
          recordOrConsolidateArrears(state, {
            debtorId: 'player',
            debtorName: `${state.player.firstName} ${state.player.lastName}`,
            creditorId: 'external_labor_market',
            creditorName: `${biz.name} Staff & Suppliers`,
            creditorAccountId: 'external_labor_market',
            obligationType: 'business_payroll',
            contractOrLeaseId: `biz_payroll_${biz.id}`,
            amountCents: unpaidPayrollAndMaint,
            interestBpsWeekly: 450,
            dueDay: state.day + 5,
            reason: `Consolidated unpaid payroll & maintenance at ${biz.name}`,
            termsSummary: 'Business operating arrears (4.5%/wk)',
          });
        }
        if (unpaidRent > 0) {
          const landlordEntity = resolveCreditorEntityFromAccount(
            state,
            landlordAccount,
            landlordAccount,
            `${biz.name} Property Carry / Landlord`
          );
          recordOrConsolidateArrears(state, {
            debtorId: 'player',
            debtorName: `${state.player.firstName} ${state.player.lastName}`,
            creditorId: landlordEntity.creditorId,
            creditorName: landlordEntity.creditorName,
            creditorAccountId: landlordEntity.creditorAccountId,
            obligationType: 'business_rent',
            contractOrLeaseId: `biz_rent_${biz.id}`,
            amountCents: unpaidRent,
            interestBpsWeekly: 400,
            dueDay: state.day + 5,
            reason: `Consolidated unpaid rent/carry at ${biz.name}`,
            termsSummary: 'Commercial property arrears (4%/wk)',
          });
        }
      }
    } else {
      biz.consecutiveInsolventDays = 0;
    }

    if (biz.ownerId === 'player') {
      playerRevenueCents += revenue;
      playerPayrollCents += payrollDue;
      playerProfitCents += net;
    }

    // 4. Persistent business failure & closure consequences
    if (
      (biz.consecutiveInsolventDays ?? 0) >= GAME_CONFIG.businessInsolvencyClosureDays ||
      biz.operatingFundsCents <= GAME_CONFIG.businessInsolvencyFloorCents
    ) {
      biz.isOpen = false;
      biz.closureStatus = 'insolvent_closed';
      biz.closedDay = state.day;

      if (prop) {
        prop.occupancyPct = 0;
        prop.jobOpening = null;
        prop.activeOffer = null;
      }

      // Lay off player if employed at this failed business
      if (state.player.employment?.propertyId === biz.propertyId) {
        state.player.employment = null;
        state.notifications.unshift({
          id: `notif_layoff_${biz.id}_${state.day}`,
          day: state.day,
          timeLabel: '9:00 AM',
          sender: biz.name,
          subject: 'Business Closed — Employment Terminated',
          body: `${biz.name} shuttered due to insolvency. Your position has been eliminated and you will need to find new work.`,
          category: 'financial',
          read: false,
          urgent: true,
        });
      } else if (biz.ownerId === 'player') {
        state.notifications.unshift({
          id: `notif_biz_closed_${biz.id}_${state.day}`,
          day: state.day,
          timeLabel: '9:00 AM',
          sender: biz.name,
          subject: 'Business Shuttered Due to Insolvency',
          body: `${biz.name} closed after ${biz.consecutiveInsolventDays} consecutive insolvent days. Any unpaid arrears remain on your ledger. Contribute working capital to reopen.`,
          category: 'business',
          read: false,
          urgent: true,
        });
      }
    }
  }

  syncPlayerBusinessFundsAccount(state);
  return { playerProfitCents, playerPayrollCents, playerRevenueCents };
}
