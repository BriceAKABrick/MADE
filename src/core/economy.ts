/**
 * Fully Simulated Dynamic Economy, Inventory, Employment, and Business Engine
 * All currency calculations use strictly integer cents.
 */

import { BUSINESS_TYPE_CONFIGS, POSSESSIONS_CATALOG } from './config';
import {
  ensureIntCents,
  formatCents,
  getPlayerStorageSummary,
  recordTransaction,
} from './money';
import { SeededRNG } from './rng';
import type {
  CommodityId,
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
  // Diminishing returns: 100%, 60%, 35%, 18%, 8% for repeated actions same day
  const factor = 1 / (1 + rec.practiceCountToday * 0.75);
  const headroom = Math.max(0.15, (100 - rec.value) / 100);
  const gained = Math.max(0.2, Number((basePoints * factor * headroom).toFixed(2)));
  rec.value = Math.min(100, Number((rec.value + gained).toFixed(2)));
  rec.practiceCountToday += 1;
  return gained;
}

/**
 * Updates market commodity prices using the configurable supply/demand elasticity formula:
 * DemandRatio = CurrentDemand / max(AvailableSupply, 1)
 * TargetPrice = BasePrice * clamp(DemandRatio ^ Elasticity, 0.4, 3.0)
 * CurrentPrice = PreviousPrice + SmoothingFactor * (TargetPrice - PreviousPrice)
 */
export function updateMarketPrices(state: WorldState, rng: SeededRNG): void {
  const avgCommercialDemand =
    Object.values(state.neighborhoods).reduce((sum, n) => sum + n.commercialDemand, 0) /
    Math.max(1, Object.keys(state.neighborhoods).length);
  const macroDemandFactor = 0.85 + (avgCommercialDemand / 100) * 0.3;

  for (const comm of Object.values(state.market)) {
    // Organic NPC production & consumption keeps markets alive without runaway inflation
    const npcProduction = Math.max(4, Math.round(comm.availableSupply * 0.08 + rng.int(4, 14)));
    const npcConsumption = Math.max(
      4,
      Math.round(comm.currentDemand * 0.08 * macroDemandFactor + rng.int(4, 14))
    );

    // Mean-reverting drift toward healthy Chicago volume so markets never hit zero or infinity
    const supplyDrift = Math.round((110 - comm.availableSupply) * 0.12);
    const demandDrift = Math.round((115 - comm.currentDemand) * 0.12);

    comm.availableSupply = clamp(
      comm.availableSupply + npcProduction - npcConsumption + supplyDrift,
      18,
      360
    );
    comm.currentDemand = clamp(
      comm.currentDemand + rng.int(-8, 9) + demandDrift,
      20,
      360
    );

    const demandRatio = comm.currentDemand / Math.max(comm.availableSupply, 1);
    const multiplier = clamp(Math.pow(demandRatio, comm.elasticity), 0.4, 3.0);
    const targetPrice = Math.round(comm.basePriceCents * multiplier);

    comm.previousPriceCents = comm.currentPriceCents;
    const nextPrice = Math.round(
      comm.previousPriceCents + comm.smoothingFactor * (targetPrice - comm.previousPriceCents)
    );
    comm.currentPriceCents = ensureIntCents(
      clamp(nextPrice, Math.round(comm.basePriceCents * 0.4), Math.round(comm.basePriceCents * 3.0))
    );

    comm.priceHistoryCents.push(comm.currentPriceCents);
    if (comm.priceHistoryCents.length > 30) {
      comm.priceHistoryCents.shift();
    }
  }
}

/**
 * Buy commodity units at a property or market, strictly enforcing integer-cent balance and storage cap.
 */
export function buyCommodity(
  state: WorldState,
  params: {
    commodityId: CommodityId;
    quantity: number;
    unitPriceCents: number;
    sellerId: string;
    sellerName: string;
    propertyId: string;
    isUnderground?: boolean;
    heatImpact?: number;
    onCredit?: boolean;
    creditDueDays?: number;
  }
): { ok: boolean; message: string } {
  const qty = Math.floor(params.quantity);
  if (qty <= 0) return { ok: false, message: 'Quantity must be at least 1.' };

  const comm = state.market[params.commodityId];
  if (!comm) return { ok: false, message: 'Unknown commodity.' };

  const totalCost = ensureIntCents(qty * ensureIntCents(params.unitPriceCents));
  const requiredStorage = qty * comm.unitStorageSize;
  const storage = getPlayerStorageSummary(state);

  if (storage.availableUnits < requiredStorage) {
    return {
      ok: false,
      message: `Storage limit exceeded. Requires ${requiredStorage} units, only ${storage.availableUnits} available.`,
    };
  }

  if (params.onCredit) {
    // Credit arrangement creates an explicit debt record instead of deducting cash
    state.debts.push({
      id: `debt_trade_${state.day}_${state.debts.length + 1}`,
      creditorId: params.sellerId,
      creditorName: params.sellerName,
      debtorId: 'player',
      debtorName: `${state.player.firstName} ${state.player.lastName}`,
      principalCents: totalCost,
      remainingCents: totalCost,
      interestBpsWeekly: 800,
      dueDay: state.day + (params.creditDueDays ?? 7),
      reason: `Trade credit for ${qty} ${comm.unitLabel}(s) of ${comm.name}`,
      missedPayments: 0,
      status: 'active',
    });
    recordTransaction(state, {
      sourceAccount: 'system_economy',
      destinationAccount: 'player_debts',
      amountCents: totalCost,
      category: 'credit_issued',
      associatedEntityId: params.sellerId,
      associatedEntityName: params.sellerName,
      description: `Credit extended for ${qty}x ${comm.name}`,
      allowOverdraft: true,
    });
  } else {
    const tx = recordTransaction(state, {
      sourceAccount: 'player_cash',
      destinationAccount: 'system_economy',
      amountCents: totalCost,
      category: 'trade_purchase',
      associatedEntityId: params.sellerId,
      associatedEntityName: params.sellerName,
      description: `Purchased ${qty} ${comm.unitLabel}(s) of ${comm.name} @ ${formatCents(params.unitPriceCents)}`,
    });
    if (!tx.ok) {
      return { ok: false, message: tx.error ?? 'Unable to complete purchase.' };
    }
  }

  // Add to inventory (merge if same commodity & location)
  const existing = state.inventory.find(
    (lot) => lot.commodityId === params.commodityId && lot.locationPropertyId === params.propertyId
  );
  if (existing) {
    const weightedTotal =
      existing.quantity * existing.unitCostCents + qty * ensureIntCents(params.unitPriceCents);
    existing.quantity += qty;
    existing.unitCostCents = Math.round(weightedTotal / existing.quantity);
  } else {
    state.inventory.push({
      commodityId: params.commodityId,
      quantity: qty,
      unitCostCents: ensureIntCents(params.unitPriceCents),
      locationPropertyId: params.propertyId,
    });
  }

  // Impact real supply & demand!
  comm.availableSupply = Math.max(10, comm.availableSupply - qty);
  comm.currentDemand = Math.min(360, comm.currentDemand + Math.ceil(qty * 0.6));

  // Underground heat & skill gain
  if (params.isUnderground || comm.isRestricted) {
    const heatAdd = params.heatImpact ?? Math.max(4, qty * 2);
    state.player.heat = Math.min(100, state.player.heat + heatAdd);
    state.player.streetReputation = Math.min(100, state.player.streetReputation + 1);
  }
  awardSkillExperience(state, 'negotiation', 1.2);
  awardSkillExperience(state, 'organization', 0.8);

  // Reduce active property offer quantity if applicable
  const prop = state.properties[params.propertyId];
  if (
    prop?.activeOffer &&
    prop.activeOffer.side === 'sell_to_player' &&
    prop.activeOffer.commodityId === params.commodityId
  ) {
    prop.activeOffer.quantityAvailable = Math.max(0, prop.activeOffer.quantityAvailable - qty);
    if (prop.activeOffer.quantityAvailable === 0) {
      prop.activeOffer = null;
    }
  }

  if (state.tutorialStep === 1) state.tutorialStep = 2;

  return {
    ok: true,
    message: `Acquired ${qty} ${comm.unitLabel}(s) of ${comm.name} for ${formatCents(totalCost)}${params.onCredit ? ' on credit' : ''}.`,
  };
}

/**
 * Sell commodity units from player inventory.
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
    isUnderground?: boolean;
    heatImpact?: number;
  }
): { ok: boolean; message: string; profitCents?: number } {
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

  const revenue = ensureIntCents(qty * ensureIntCents(params.unitPriceCents));
  const profit = revenue - costBasisCents;

  recordTransaction(state, {
    sourceAccount: 'system_economy',
    destinationAccount: 'player_cash',
    amountCents: revenue,
    category: 'trade_sale',
    associatedEntityId: params.buyerId,
    associatedEntityName: params.buyerName,
    description: `Sold ${qty} ${comm.unitLabel}(s) of ${comm.name} @ ${formatCents(params.unitPriceCents)}`,
  });

  // Update real market supply/demand
  comm.availableSupply = Math.min(360, comm.availableSupply + qty);
  comm.currentDemand = Math.max(15, comm.currentDemand - Math.ceil(qty * 0.5));

  if (params.isUnderground || comm.isRestricted) {
    const heatAdd = params.heatImpact ?? Math.max(5, qty * 2);
    state.player.heat = Math.min(100, state.player.heat + heatAdd);
    state.player.streetReputation = Math.min(100, state.player.streetReputation + 2);
  } else {
    state.player.publicReputation = Math.min(100, state.player.publicReputation + 1);
  }

  awardSkillExperience(state, 'negotiation', 1.4);
  awardSkillExperience(state, 'accounting', 0.9);

  if (params.propertyId) {
    const prop = state.properties[params.propertyId];
    if (
      prop?.activeOffer &&
      prop.activeOffer.side === 'buy_from_player' &&
      prop.activeOffer.commodityId === params.commodityId
    ) {
      prop.activeOffer.quantityAvailable = Math.max(0, prop.activeOffer.quantityAvailable - qty);
      if (prop.activeOffer.quantityAvailable === 0) {
        prop.activeOffer = null;
      }
    }
  }

  return {
    ok: true,
    message: `Sold ${qty} ${comm.unitLabel}(s) of ${comm.name} for ${formatCents(revenue)} (${profit >= 0 ? 'net +' : 'net '}${formatCents(profit)}).`,
    profitCents: profit,
  };
}

/**
 * Bank deposit / withdrawal (strictly balanced between player_cash and player_bank).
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

  const res = recordTransaction(state, {
    sourceAccount: source,
    destinationAccount: dest,
    amountCents: amt,
    category: 'bank_transfer',
    associatedEntityId: 'bank_first_chicago',
    associatedEntityName: 'First Continental Bank of Chicago',
    description: direction === 'deposit' ? 'Cash deposit into bank account' : 'Cash withdrawal from bank account',
  });

  if (!res.ok) return { ok: false, message: res.error ?? 'Transfer failed.' };
  return {
    ok: true,
    message:
      direction === 'deposit'
        ? `Deposited ${formatCents(amt)} into First Continental Bank.`
        : `Withdrew ${formatCents(amt)} in cash.`,
  };
}

/**
 * Apply for a legitimate job at a property with a job opening.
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
 * Complete a work shift: pays exact wage, consumes real time & fatigue, builds skill with diminishing returns.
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
  const enduranceFactor = 1 - Math.min(0.35, state.player.skills.endurance.value / 260);
  const actualFatigue = Math.max(10, Math.round(emp.fatigueCost * enduranceFactor));

  // Modest productivity bonus from primary skill (integer cents)
  const skillVal = state.player.skills[emp.primarySkill]?.value ?? 10;
  const skillBonusCents = Math.round((emp.shiftWageCents * Math.min(25, Math.floor(skillVal / 4))) / 100);
  const totalWage = ensureIntCents(emp.shiftWageCents + skillBonusCents);

  recordTransaction(state, {
    sourceAccount: 'system_employer',
    destinationAccount: 'player_cash',
    amountCents: totalWage,
    category: 'employment',
    associatedEntityId: emp.propertyId,
    associatedEntityName: prop?.name ?? 'Employer',
    description: `${emp.title} shift wages (${emp.shiftHours}h)`,
  });

  emp.shiftsCompleted += 1;
  state.player.fatigue = Math.min(100, state.player.fatigue + actualFatigue);
  state.player.stress = Math.min(100, state.player.stress + 5);
  state.player.publicReputation = Math.min(100, state.player.publicReputation + 1);

  awardSkillExperience(state, emp.primarySkill, 2.2);
  awardSkillExperience(state, 'discipline', 1.0);

  // Employer remembers reliable worker
  const boss = state.npcs[emp.employerNpcId];
  if (boss) {
    boss.knownByPlayer = true;
    boss.relationshipToPlayer.familiarity = Math.min(100, boss.relationshipToPlayer.familiarity + 4);
    boss.relationshipToPlayer.trust = Math.min(100, boss.relationshipToPlayer.trust + 2);
    boss.relationshipToPlayer.respect = Math.min(100, boss.relationshipToPlayer.respect + 2);
    boss.relationshipToPlayer.lastInteractionDay = state.day;
    boss.relationshipToPlayer.lastChangeReason = 'Completed reliable paid work shift.';
  }

  if (state.tutorialStep === 0) state.tutorialStep = 1;

  return {
    ok: true,
    message: `Completed ${emp.shiftHours}h shift as ${emp.title} at ${prop?.name ?? 'work'}. Earned ${formatCents(totalWage)}.`,
    hoursWorked: emp.shiftHours,
    wageCents: totalWage,
  };
}

/**
 * Purchase a property (and any linked business) from cash + bank funds.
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

  // Pull from bank first, then cash
  const fromBank = Math.min(state.accounts.player_bank, price);
  const fromCash = price - fromBank;

  if (fromBank > 0) {
    recordTransaction(state, {
      sourceAccount: 'player_bank',
      destinationAccount: 'system_economy',
      amountCents: fromBank,
      category: 'property_purchase',
      associatedEntityId: prop.id,
      associatedEntityName: prop.name,
      description: `Deed closing payment (bank) for ${prop.name}`,
    });
  }
  if (fromCash > 0) {
    recordTransaction(state, {
      sourceAccount: 'player_cash',
      destinationAccount: 'system_economy',
      amountCents: fromCash,
      category: 'property_purchase',
      associatedEntityId: prop.id,
      associatedEntityName: prop.name,
      description: `Deed closing payment (cash) for ${prop.name}`,
    });
  }

  prop.ownerId = 'player';
  prop.ownerName = `${state.player.firstName} ${state.player.lastName}`;
  prop.forSale = false;

  if (prop.businessId && state.businesses[prop.businessId]) {
    const biz = state.businesses[prop.businessId];
    biz.ownerId = 'player';
    biz.isOpen = true;
    biz.inputStock = Math.max(biz.inputStock, 4);
    biz.operatingFundsCents = 0;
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
 * Restock a player-owned business directly from player inventory OR by purchasing supplies at market price.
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
  const qty = Math.floor(units);
  if (qty <= 0) return { ok: false, message: 'Select at least 1 unit.' };

  const room = biz.storageCapacity - biz.inputStock;
  if (room < qty) {
    return { ok: false, message: `Business storage only has room for ${room} more unit(s).` };
  }

  const comm = state.market[biz.inputCommodityId];
  if (!comm) return { ok: false, message: 'Supply commodity missing.' };

  if (!useMarketCash) {
    // Transfer from player inventory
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

  // Buy directly from market using cash or business funds
  const totalCost = ensureIntCents(qty * comm.currentPriceCents);
  const source =
    state.accounts.player_business_funds >= totalCost ? 'player_business_funds' : 'player_cash';

  const tx = recordTransaction(state, {
    sourceAccount: source,
    destinationAccount: 'system_economy',
    amountCents: totalCost,
    category: 'business_expense',
    associatedEntityId: biz.id,
    associatedEntityName: biz.name,
    description: `Restocked ${qty} ${comm.unitLabel}(s) of ${comm.name} for ${biz.name}`,
  });
  if (!tx.ok) return { ok: false, message: tx.error ?? 'Insufficient funds to restock.' };

  biz.inputStock += qty;
  comm.availableSupply = Math.max(10, comm.availableSupply - qty);
  comm.currentDemand = Math.min(360, comm.currentDemand + qty);
  return {
    ok: true,
    message: `Restocked ${biz.name} with ${qty} ${comm.unitLabel}(s) of ${comm.name} for ${formatCents(totalCost)}.`,
  };
}

/**
 * Transfer profits from separate Business Funds into Player Cash or Bank.
 */
export function withdrawBusinessFunds(
  state: WorldState,
  amountCents: number,
  destination: 'player_cash' | 'player_bank'
): { ok: boolean; message: string } {
  const amt = ensureIntCents(amountCents);
  if (amt <= 0) return { ok: false, message: 'Enter a positive amount.' };
  const tx = recordTransaction(state, {
    sourceAccount: 'player_business_funds',
    destinationAccount: destination,
    amountCents: amt,
    category: 'bank_transfer',
    associatedEntityId: 'player_business_funds',
    associatedEntityName: 'Business Operating Account',
    description: `Owner draw from business funds to ${destination === 'player_cash' ? 'cash' : 'bank'}`,
  });
  if (!tx.ok) return { ok: false, message: tx.error ?? 'Unable to transfer funds.' };
  return { ok: true, message: `Transferred ${formatCents(amt)} from Business Funds.` };
}

/**
 * Repay an active player debt (partial or full).
 */
export function repayDebt(
  state: WorldState,
  debtId: string,
  amountCents: number
): { ok: boolean; message: string } {
  const debt = state.debts.find((d) => d.id === debtId && d.status === 'active');
  if (!debt) return { ok: false, message: 'Active debt not found.' };

  const pay = Math.min(debt.remainingCents, ensureIntCents(amountCents));
  if (pay <= 0) return { ok: false, message: 'Payment must be positive.' };

  const tx = recordTransaction(state, {
    sourceAccount: 'player_cash',
    destinationAccount: 'system_economy',
    amountCents: pay,
    category: 'debt_repayment',
    associatedEntityId: debt.creditorId,
    associatedEntityName: debt.creditorName,
    description: `Debt repayment to ${debt.creditorName}`,
  });
  if (!tx.ok) return { ok: false, message: tx.error ?? 'Insufficient cash on hand.' };

  debt.remainingCents = ensureIntCents(debt.remainingCents - pay);
  state.accounts.player_debts = Math.max(0, ensureIntCents(state.accounts.player_debts - pay));

  if (debt.remainingCents <= 0) {
    debt.status = 'paid';
  }

  // Creditor remembers punctual payment
  const creditor = state.npcs[debt.creditorId];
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
      summary: `Honored debt repayment of ${formatCents(pay)}.`,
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
    recordTransaction(state, {
      sourceAccount: 'player_cash',
      destinationAccount: 'system_economy',
      amountCents: fromCash,
      category: 'possession_purchase',
      associatedEntityId: item.id,
      associatedEntityName: item.name,
      description: `Purchased ${item.name} (cash)`,
    });
  }
  if (fromBank > 0) {
    recordTransaction(state, {
      sourceAccount: 'player_bank',
      destinationAccount: 'system_economy',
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
 * Pay weekly family kick-up tribute (for Associates and above).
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
  const tx = recordTransaction(state, {
    sourceAccount: 'player_cash',
    destinationAccount: 'system_organization',
    amountCents: pay,
    category: 'kick_up',
    associatedEntityId: org.id,
    associatedEntityName: org.name,
    description: `Weekly kick-up envelope to ${org.name}`,
  });
  if (!tx.ok) return { ok: false, message: tx.error ?? 'Not enough cash on hand.' };

  state.player.kickUpPaidThisWeekCents = ensureIntCents(
    state.player.kickUpPaidThisWeekCents + pay
  );
  org.treasuryCents = ensureIntCents(org.treasuryCents + pay);
  state.player.streetReputation = Math.min(100, state.player.streetReputation + 2);

  // Boss / Underboss appreciate reliable tribute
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
 * Consumes real input resources, pays payroll & maintenance, and computes real revenue.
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
    const repFactor = 0.7 + (biz.reputation / 100) * 0.5;
    const skillFactor =
      biz.ownerId === 'player'
        ? 1 + state.player.skills.businessManagement.value / 250
        : 1.0;

    // NPC businesses auto-restock if they can afford it
    if (biz.ownerId !== 'player' && biz.inputStock < biz.inputUnitsPerDay) {
      const comm = state.market[biz.inputCommodityId];
      const buyQty = biz.inputUnitsPerDay * 2;
      const cost = buyQty * comm.currentPriceCents;
      if (biz.operatingFundsCents >= cost) {
        biz.operatingFundsCents -= cost;
        biz.inputStock += buyQty;
        comm.availableSupply = Math.max(10, comm.availableSupply - buyQty);
        comm.currentDemand = Math.min(360, comm.currentDemand + buyQty);
      }
    }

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
      // Supply shortage cuts output sharply and hurts reputation!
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

    const expenses = ensureIntCents(biz.dailyPayrollCents + biz.dailyMaintenanceCents);
    const net = revenue - expenses;
    biz.lastDailyRevenueCents = revenue;
    biz.lastDailyProfitCents = net;
    biz.totalLifetimeProfitCents = ensureIntCents(biz.totalLifetimeProfitCents + net);

    if (biz.ownerId === 'player') {
      playerRevenueCents += revenue;
      playerPayrollCents += biz.dailyPayrollCents;
      playerProfitCents += net;

      if (revenue > 0) {
        recordTransaction(state, {
          sourceAccount: 'system_economy',
          destinationAccount: 'player_business_funds',
          amountCents: revenue,
          category: 'business_revenue',
          associatedEntityId: biz.id,
          associatedEntityName: biz.name,
          description: `Daily sales revenue — ${biz.name}${hasStock ? '' : ' (shortage)'}`,
        });
      }

      // Pay payroll & maintenance from business funds, falling back to cash or creating debt if bankrupt
      const paySource =
        state.accounts.player_business_funds >= expenses
          ? 'player_business_funds'
          : state.accounts.player_cash >= expenses
            ? 'player_cash'
            : null;

      if (paySource) {
        recordTransaction(state, {
          sourceAccount: paySource,
          destinationAccount: 'system_economy',
          amountCents: expenses,
          category: 'payroll',
          associatedEntityId: biz.id,
          associatedEntityName: biz.name,
          description: `Daily payroll & maintenance — ${biz.name}`,
        });
      } else {
        // Real financial failure consequence: unpaid payroll creates arrears debt & lowers reputation
        state.debts.push({
          id: `debt_payroll_${biz.id}_${state.day}`,
          creditorId: 'system_economy',
          creditorName: `${biz.name} Staff & Suppliers`,
          debtorId: 'player',
          debtorName: `${state.player.firstName} ${state.player.lastName}`,
          principalCents: expenses,
          remainingCents: expenses,
          interestBpsWeekly: 500,
          dueDay: state.day + 5,
          reason: `Missed payroll & maintenance at ${biz.name}`,
          missedPayments: 1,
          status: 'active',
        });
        state.accounts.player_debts = ensureIntCents(state.accounts.player_debts + expenses);
        biz.reputation = Math.max(10, biz.reputation - 8);
      }
    } else {
      biz.operatingFundsCents = ensureIntCents(biz.operatingFundsCents + net);
      if (biz.operatingFundsCents < -50000) {
        biz.isOpen = false;
      }
    }
  }

  return { playerProfitCents, playerPayrollCents, playerRevenueCents };
}
