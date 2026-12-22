/**
 * MADE Alpha 0.1.3a — Multi-Seed Economic Integrity Stress Test & Early-Game Validation Harness
 * Creates temporary in-memory worlds only (never touches localStorage or existing saves).
 * Run via: npx --yes tsx src/core/auditStressTest.ts
 */

import { performance } from 'node:perf_hooks';
import { createNewWorld } from './worldGen';
import { advanceSimulationTime, processOfflineCatchUp } from './simulation';
import {
  acceptEmployment,
  buyCommodity,
  buyPossession,
  changeHousingTier,
  contributeBusinessCapital,
  purchaseProperty,
  repayDebt,
  restockPlayerBusiness,
  sellCommodity,
  sellPossession,
  workCurrentShift,
} from './economy';
import {
  executeTransfer,
  formatCents,
  getMarketBuyQuoteCents,
  getMarketSellQuoteCents,
  getUpcomingObligationsBreakdown,
  reconcileWorldEconomy,
} from './money';
import type { WorldState } from './types';

function gini(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  if (sum <= 0) return 0;
  let weighted = 0;
  for (let i = 0; i < sorted.length; i++) {
    weighted += (i + 1) * sorted[i];
  }
  return Number(((2 * weighted) / (sorted.length * sum) - (sorted.length + 1) / sorted.length).toFixed(3));
}

function makeFreshTempWorld(seed: number): WorldState {
  return createNewWorld(
    {
      firstName: 'Audit',
      lastName: 'Observer',
      nickname: 'Obs',
      gender: 'Male',
      age: 30,
      backgroundId: 'bookkeeper',
      homeNeighborhoodId: 'west_loop',
      strengthTrait: 'Sharp Memory for Figures',
      weaknessTrait: 'Slow to Trust',
      portraitId: 'broker',
      seed,
    },
    1700000000000
  );
}

interface SeedCheckpointSnapshot {
  seed: number;
  intervalDays: number;
  day: number;
  execMs: number;
  jsonBytes: number;
  openingSupplyCents: number;
  currentSupplyCents: number;
  externalInflowsCents: number;
  externalOutflowsCents: number;
  reconciliationDiffCents: number;
  playerLiquidCents: number;
  playerDebtsCents: number;
  activeDebtCount: number;
  defaultedDebtCount: number;
  totalOutstandingDebtCount: number;
  housingTier: string;
  evictedCount: number;
  npcCashTotalCents: number;
  npcWealthGini: number;
  familyTreasuries: Record<string, number>;
  bizFundsTotalCents: number;
  bizOpenCount: number;
  bizClosedCount: number;
  marketPrices: Record<string, number>;
  marketDaysAtLimit: Record<string, number>;
  marketStock: Record<string, number>;
  marketBudgetsCents: Record<string, number>;
}

function runSeedSweep(seed: number): SeedCheckpointSnapshot[] {
  const world = makeFreshTempWorld(seed);
  const checkpoints = [0, 1, 7, 30, 90, 365];
  let simulatedDays = 0;
  const snapshots: SeedCheckpointSnapshot[] = [];

  for (const targetDays of checkpoints) {
    const deltaDays = targetDays - simulatedDays;
    const t0 = performance.now();
    if (deltaDays > 0) {
      advanceSimulationTime(world, deltaDays * 24 * 60);
      simulatedDays = targetDays;
    }
    const execMs = Number((performance.now() - t0).toFixed(2));
    const jsonBytes = Buffer.byteLength(JSON.stringify(world), 'utf8');
    const rec = reconcileWorldEconomy(world);

    const npcCashArr = Object.values(world.npcs)
      .map((n) => n.cashCents)
      .sort((a, b) => a - b);
    const bizList = Object.values(world.businesses);

    snapshots.push({
      seed,
      intervalDays: targetDays,
      day: world.day,
      execMs,
      jsonBytes,
      openingSupplyCents: rec.openingTrackedSupplyCents,
      currentSupplyCents: rec.currentTrackedSupplyCents,
      externalInflowsCents: rec.externalInflowsCents,
      externalOutflowsCents: rec.externalOutflowsCents,
      reconciliationDiffCents: rec.reconciliationDifferenceCents,
      playerLiquidCents: world.accounts.player_cash + world.accounts.player_bank,
      playerDebtsCents: world.accounts.player_debts,
      activeDebtCount: world.debts.filter((d) => d.status === 'active').length,
      defaultedDebtCount: world.debts.filter((d) => d.status === 'defaulted').length,
      totalOutstandingDebtCount: world.debts.filter((d) => d.status !== 'paid' && d.remainingCents > 0).length,
      housingTier: world.player.housingTier ?? 'walkup_apartment',
      evictedCount: world.player.evictedCount ?? 0,
      npcCashTotalCents: npcCashArr.reduce((a, b) => a + b, 0),
      npcWealthGini: gini(npcCashArr),
      familyTreasuries: Object.fromEntries(
        Object.values(world.organizations).map((o) => [o.shortName, o.treasuryCents])
      ),
      bizFundsTotalCents: bizList.reduce((s, b) => s + b.operatingFundsCents, 0),
      bizOpenCount: bizList.filter((b) => b.isOpen).length,
      bizClosedCount: bizList.filter((b) => !b.isOpen).length,
      marketPrices: Object.fromEntries(
        Object.values(world.market).map((m) => [m.id, m.currentPriceCents])
      ),
      marketDaysAtLimit: Object.fromEntries(
        Object.values(world.market).map((m) => [m.id, m.daysAtPriceLimit ?? 0])
      ),
      marketStock: Object.fromEntries(
        Object.values(world.market).map((m) => [m.id, m.availableSupply])
      ),
      marketBudgetsCents: Object.fromEntries(
        Object.values(world.market).map((m) => [m.id, m.purchasingBudgetCents ?? 0])
      ),
    });
  }

  return snapshots;
}

function runOfflineCatchUpValidation() {
  const world = makeFreshTempWorld(19861014);
  // Drain cash so player triggers offline eviction protection
  executeTransfer(world, {
    sourceAccount: 'player_cash',
    destinationAccount: 'external_consumer_sector',
    amountCents: world.accounts.player_cash,
    category: 'bills',
    associatedEntityId: 'offline_test',
    associatedEntityName: 'Offline Test',
    description: 'Drain cash for offline eviction test',
  });

  const summary = processOfflineCatchUp(world, world.lastRealTickEpochMs + 14 * 3600 * 1000);
  const rec = reconcileWorldEconomy(world);
  return {
    elapsedDays: summary?.elapsedDays ?? 0,
    dayAfter: world.day,
    housingTierAfterOffline: world.player.housingTier,
    pendingDecisionsCount: (world.pendingDecisions ?? []).filter((d) => !d.resolved).length,
    activeDebtCount: world.debts.filter((d) => d.status === 'active').length,
    defaultedDebtCount: world.debts.filter((d) => d.status === 'defaulted').length,
    totalOutstandingDebtCount: world.debts.filter((d) => d.status !== 'paid' && d.remainingCents > 0).length,
    totalDebtCents: world.accounts.player_debts,
    reconciliationDiffCents: rec.reconciliationDifferenceCents,
  };
}

function runEarlyGamePlaythroughValidation() {
  const world = makeFreshTempWorld(19860704);
  const log: Array<Record<string, unknown>> = [];

  const checkpoint = (step: string, extra: Record<string, unknown> = {}) => {
    const rec = reconcileWorldEconomy(world);
    log.push({
      step,
      day: world.day,
      cash: formatCents(world.accounts.player_cash),
      bank: formatCents(world.accounts.player_bank),
      bizFunds: formatCents(world.accounts.player_business_funds),
      debts: formatCents(world.accounts.player_debts),
      housing: world.player.housingTier,
      reconciliationDiffCents: rec.reconciliationDifferenceCents,
      ...extra,
    });
    if (rec.reconciliationDifferenceCents !== 0) {
      throw new Error(`Reconciliation failed at ${step}: ${rec.reconciliationDifferenceCents}c`);
    }
  };

  // 1. Fresh start & itemized obligations check
  const obStart = getUpcomingObligationsBreakdown(world);
  checkpoint('1. Fresh Civilian Start', {
    dueTonight: formatCents(obStart.totalCents),
    items: obStart.items.map((i) => `${i.label}: ${formatCents(i.amountCents)}`),
  });

  // 2. Work 5 shifts over 5 days and pay nightly bills legitimately
  let totalWages = 0;
  for (let d = 0; d < 5; d++) {
    world.player.fatigue = Math.min(world.player.fatigue, 25);
    const shift = workCurrentShift(world);
    if (shift.ok) totalWages += shift.wageCents;
    advanceSimulationTime(world, 24 * 60);
  }
  checkpoint('2. After 5 Days Working Shifts & Paying Bills', {
    wagesEarned: formatCents(totalWages),
    shiftsCompleted: world.player.employment?.shiftsCompleted ?? 0,
  });

  // 3. Demonstrate Spot Market bid/ask spread prevents instant round-trip profit
  const askOlive = getMarketSellQuoteCents(world, 'olive_oil');
  const bidOlive = getMarketBuyQuoteCents(world, 'olive_oil');
  const cashBeforeRoundTrip = world.accounts.player_cash;
  buyCommodity(world, {
    commodityId: 'olive_oil',
    quantity: 1,
    unitPriceCents: askOlive,
    sellerId: 'chicago_exchange',
    sellerName: 'Chicago Spot Market',
    counterpartyAccountId: 'market:olive_oil',
    propertyId: 'spot_market',
  });
  sellCommodity(world, {
    commodityId: 'olive_oil',
    quantity: 1,
    unitPriceCents: bidOlive,
    buyerId: 'chicago_exchange',
    buyerName: 'Chicago Spot Market',
    counterpartyAccountId: 'market:olive_oil',
    propertyId: 'spot_market',
  });
  const roundTripDelta = world.accounts.player_cash - cashBeforeRoundTrip;
  checkpoint('3. Spot Market Round-Trip Spread Check', {
    ask: formatCents(askOlive),
    bid: formatCents(bidOlive),
    netDelta: formatCents(roundTripDelta),
  });

  // 4. Legitimate profitable trade against a real active property wholesale offer & funded buyer
  const cashBeforeTrade = world.accounts.player_cash;
  const sellOfferProp = Object.values(world.properties).find(
    (p) =>
      p.activeOffer &&
      p.activeOffer.side === 'sell_to_player' &&
      !p.activeOffer.isUnderground &&
      p.activeOffer.quantityAvailable >= 2 &&
      world.day <= p.activeOffer.expiresDay
  );
  let tradeExecuted = false;
  if (sellOfferProp?.activeOffer) {
    const offer = sellOfferProp.activeOffer;
    const qty = Math.min(2, offer.quantityAvailable);
    const buyRes = buyCommodity(world, {
      commodityId: offer.commodityId,
      quantity: qty,
      unitPriceCents: offer.unitPriceCents,
      expectedOfferId: offer.id,
      expectedOfferVersion: offer.offerVersion ?? 1,
      expectedUnitPriceCents: offer.unitPriceCents,
      sellerId: offer.brokerNpcId,
      sellerName: sellOfferProp.ownerName,
      counterpartyAccountId: offer.counterpartyAccountId,
      propertyId: sellOfferProp.id,
    });
    if (buyRes.ok) {
      const buyerProp = Object.values(world.properties).find(
        (p) =>
          p.activeOffer &&
          p.activeOffer.side === 'buy_from_player' &&
          p.activeOffer.commodityId === offer.commodityId &&
          p.activeOffer.quantityAvailable >= qty &&
          world.day <= p.activeOffer.expiresDay
      );
      if (buyerProp?.activeOffer) {
        const bOffer = buyerProp.activeOffer;
        const sellRes = sellCommodity(world, {
          commodityId: bOffer.commodityId,
          quantity: qty,
          unitPriceCents: bOffer.unitPriceCents,
          expectedOfferId: bOffer.id,
          expectedOfferVersion: bOffer.offerVersion ?? 1,
          expectedUnitPriceCents: bOffer.unitPriceCents,
          buyerId: bOffer.brokerNpcId,
          buyerName: buyerProp.ownerName,
          counterpartyAccountId: bOffer.counterpartyAccountId,
          propertyId: buyerProp.id,
        });
        tradeExecuted = sellRes.ok;
      } else {
        const bidCents = getMarketBuyQuoteCents(world, offer.commodityId);
        const sellRes = sellCommodity(world, {
          commodityId: offer.commodityId,
          quantity: qty,
          unitPriceCents: bidCents,
          expectedUnitPriceCents: bidCents,
          buyerId: 'chicago_exchange',
          buyerName: 'Chicago Spot Market',
          counterpartyAccountId: `market:${offer.commodityId}`,
          propertyId: 'spot_market',
        });
        tradeExecuted = sellRes.ok;
      }
    }
  }
  checkpoint('4. Legitimate Wholesale-to-Buyer Trade', {
    tradeExecuted,
    tradeProfit: formatCents(world.accounts.player_cash - cashBeforeTrade),
  });

  // 5. Buy a real possession (Reinforced Steel Storage Lockers — $650)
  const buyPoss = buyPossession(world, 'pos_basement_lockbox');
  checkpoint('5. Purchased Storage Lockers Possession', {
    purchased: buyPoss.ok,
    possessionsCount: world.player.possessions.length,
    storageCapacity:
      world.player.baseStorageCapacity +
      world.player.possessions.reduce((s, p) => s + p.storageBonusUnits, 0),
  });

  // 6. Simulate hardship (spend down cash, miss 4 nights of rent -> arrears + notice)
  executeTransfer(world, {
    sourceAccount: 'player_cash',
    destinationAccount: 'external_consumer_sector',
    amountCents: world.accounts.player_cash,
    category: 'bills',
    associatedEntityId: 'hardship_sim',
    associatedEntityName: 'Medical Emergency',
    description: 'Simulated hardship outflow',
  });
  advanceSimulationTime(world, 4 * 24 * 60);
  checkpoint('6. Hardship & 4 Days Unpaid Rent', {
    activeDebtRows: world.debts.filter((d) => d.status === 'active').length,
    rentStage: world.debts.find((d) => d.obligationType === 'rent_arrears')?.enforcementStage,
  });

  // 7. Legitimate recovery: sell lockers, downsize to boarding room ($16/day), work shifts, settle debts
  const sellPoss = sellPossession(world, 'pos_basement_lockbox');
  changeHousingTier(world, 'boarding_room');
  for (let d = 0; d < 4; d++) {
    world.player.fatigue = 10;
    workCurrentShift(world);
    advanceSimulationTime(world, 24 * 60);
  }
  for (const debt of world.debts.filter((d) => d.status === 'active')) {
    if (world.accounts.player_cash >= debt.remainingCents) {
      repayDebt(world, debt.id, debt.remainingCents);
    }
  }
  checkpoint('7. Recovered via Asset Sale + Boarding Room + Shifts', {
    resaleProceeds: formatCents(sellPoss.saleValueCents ?? 0),
    activeDebtRows: world.debts.filter((d) => d.status === 'active').length,
    dailyRent: formatCents(world.player.dailyRentCents),
  });

  // 8. Acquire & operate business for 5 days (verify rent deduction & separate business funds)
  executeTransfer(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_bank',
    amountCents: 1100000,
    category: 'employment',
    associatedEntityId: 'career_savings',
    associatedEntityName: 'Mid-Game Capital',
    description: 'Accumulated business acquisition capital',
  });
  purchaseProperty(world, 'prop_halsted_grocer');
  contributeBusinessCapital(world, 'biz_halsted_grocer', 40000, 'player_bank');
  restockPlayerBusiness(world, 'biz_halsted_grocer', 4, true);
  advanceSimulationTime(world, 5 * 24 * 60);
  const biz = world.businesses['biz_halsted_grocer'];
  checkpoint('8. Operated Halsted Corner Grocer for 5 Days', {
    bizOpen: biz.isOpen,
    bizLastRentPaid: formatCents(biz.lastDailyRentPaidCents ?? 0),
    bizLastProfit: formatCents(biz.lastDailyProfitCents),
  });

  return log;
}

function main() {
  const seeds = [19861014, 19860501, 19861225];
  const allResults: Record<number, SeedCheckpointSnapshot[]> = {};
  for (const seed of seeds) {
    allResults[seed] = runSeedSweep(seed);
  }

  console.log('=== ALPHA 0.1.3a MULTI-SEED ECONOMIC STRESS TEST ===');
  console.log(JSON.stringify(allResults, null, 2));

  console.log('\n=== 14-DAY OFFLINE CATCH-UP VALIDATION ===');
  console.log(JSON.stringify(runOfflineCatchUpValidation(), null, 2));

  console.log('\n=== EXTENDED EARLY-GAME PLAYTHROUGH VALIDATION ===');
  console.log(JSON.stringify(runEarlyGamePlaythroughValidation(), null, 2));
}

main();
