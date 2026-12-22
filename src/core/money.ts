/**
 * Integer-Cent Financial Math & Balanced Double-Entry Accounting
 * Strictly prohibits floating-point currency arithmetic.
 */

import { GAME_CONFIG } from './config';
import type {
  FinancialAccountId,
  LedgerEntry,
  PurchaseForecast,
  TransactionCategory,
  WorldState,
} from './types';

export function ensureIntCents(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid currency amount: ${value}`);
  }
  return Math.round(value);
}

/**
 * Format integer cents to USD string without float drift, e.g. 124000 -> "$1,240" or "$1,240.50"
 */
export function formatCents(cents: number, showDecimals = false): string {
  const safe = ensureIntCents(cents);
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const dollarsFormatted = dollars.toLocaleString('en-US');
  const sign = negative ? '-' : '';
  if (!showDecimals && rem === 0) {
    return `${sign}$${dollarsFormatted}`;
  }
  return `${sign}$${dollarsFormatted}.${rem.toString().padStart(2, '0')}`;
}

export function formatSignedCents(cents: number, showDecimals = false): string {
  const safe = ensureIntCents(cents);
  if (safe > 0) return `+${formatCents(safe, showDecimals)}`;
  return formatCents(safe, showDecimals);
}

/**
 * Apply a balanced double-entry accounting transaction between two accounts.
 * Prevents negative cash/bank balances unless explicitly allowed by an agreed debt/credit mechanism.
 */
export function recordTransaction(
  state: WorldState,
  params: {
    sourceAccount: FinancialAccountId;
    destinationAccount: FinancialAccountId;
    amountCents: number;
    category: TransactionCategory;
    associatedEntityId: string | null;
    associatedEntityName: string;
    description: string;
    allowOverdraft?: boolean;
  }
): { ok: boolean; error?: string; entry?: LedgerEntry } {
  const amount = ensureIntCents(params.amountCents);
  if (amount <= 0) {
    return { ok: false, error: 'Transaction amount must be positive.' };
  }

  // Validate source balance if player-controlled account
  if (!params.allowOverdraft) {
    if (params.sourceAccount === 'player_cash' && state.accounts.player_cash < amount) {
      return { ok: false, error: 'Insufficient cash on hand for this transaction.' };
    }
    if (params.sourceAccount === 'player_bank' && state.accounts.player_bank < amount) {
      return { ok: false, error: 'Insufficient bank balance for this transaction.' };
    }
    if (
      params.sourceAccount === 'player_business_funds' &&
      state.accounts.player_business_funds < amount
    ) {
      return { ok: false, error: 'Insufficient business operating funds.' };
    }
  }

  // Debit source if player account
  if (params.sourceAccount in state.accounts) {
    const key = params.sourceAccount as keyof WorldState['accounts'];
    state.accounts[key] = ensureIntCents(state.accounts[key] - amount);
  }

  // Credit destination if player account
  if (params.destinationAccount in state.accounts) {
    const key = params.destinationAccount as keyof WorldState['accounts'];
    state.accounts[key] = ensureIntCents(state.accounts[key] + amount);
  }

  const entry: LedgerEntry = {
    id: `tx_${state.day}_${state.totalMinutesElapsed}_${state.ledger.length + 1}`,
    timestampMinutes: state.totalMinutesElapsed,
    day: state.day,
    sourceAccount: params.sourceAccount,
    destinationAccount: params.destinationAccount,
    amountCents: amount,
    category: params.category,
    associatedEntityId: params.associatedEntityId,
    associatedEntityName: params.associatedEntityName,
    description: params.description,
    playerCashAfterCents: state.accounts.player_cash,
    playerBankAfterCents: state.accounts.player_bank,
  };

  state.ledger.unshift(entry);
  if (state.ledger.length > 400) {
    state.ledger.length = 400;
  }

  return { ok: true, entry };
}

/**
 * Computes player total used & available storage capacity across residence + possessions + owned warehouses.
 */
export function getPlayerStorageSummary(state: WorldState): {
  usedUnits: number;
  capacityUnits: number;
  availableUnits: number;
} {
  let capacity = state.player.baseStorageCapacity;

  for (const item of state.player.possessions) {
    capacity += item.storageBonusUnits;
  }

  for (const prop of Object.values(state.properties)) {
    if (prop.ownerId === 'player') {
      capacity += prop.storageCapacity;
    }
  }

  let used = 0;
  for (const lot of state.inventory) {
    const comm = state.market[lot.commodityId];
    used += lot.quantity * (comm ? comm.unitStorageSize : 1);
  }

  return {
    usedUnits: used,
    capacityUnits: capacity,
    availableUnits: Math.max(0, capacity - used),
  };
}

/**
 * Computes player's upcoming immediate financial obligations (rent + living upkeep + due debts/kick-up)
 * matching runSingleDayTick() to the exact integer cent.
 */
export function getUpcomingObligations(state: WorldState): {
  totalCents: number;
  label: string;
} {
  let total = 0;
  const parts: string[] = [];

  if (!state.prison.isImprisoned) {
    const upkeep = state.player.possessions.reduce((s, p) => s + p.dailyUpkeepCents, 0);
    const livingAndRent = ensureIntCents(
      state.player.dailyRentCents + GAME_CONFIG.dailyLivingExpenseCents + upkeep
    );
    if (livingAndRent > 0) {
      total += livingAndRent;
      parts.push(upkeep > 0 ? 'Rent, living & upkeep' : 'Rent & living tonight');
    }
  }

  const kickUpRemaining = Math.max(
    0,
    state.player.weeklyKickUpCents - state.player.kickUpPaidThisWeekCents
  );
  if (state.player.organizationId && kickUpRemaining > 0 && state.day % 7 === 0) {
    total += kickUpRemaining;
    parts.push('Family kick-up');
  }

  for (const debt of state.debts) {
    if (debt.status === 'active' && debt.debtorId === 'player' && debt.dueDay <= state.day + 1) {
      total += Math.min(debt.remainingCents, Math.max(5000, Math.round(debt.remainingCents / 3)));
      parts.push(`Debt due (${debt.creditorName})`);
    }
  }

  return {
    totalCents: ensureIntCents(total),
    label: parts.length > 0 ? parts.join(' + ') : 'Daily upkeep',
  };
}

/**
 * Generates the vintage pre-confirmation financial forecast matching Section 9 of the spec.
 */
export function buildPurchaseForecast(
  state: WorldState,
  purchaseCostCents: number,
  requiredStorageUnits: number
): PurchaseForecast {
  const cash = state.accounts.player_cash;
  const obligations = getUpcomingObligations(state);
  const storage = getPlayerStorageSummary(state);
  const cost = ensureIntCents(purchaseCostCents);
  const projected = cash - obligations.totalCents - cost;

  const warnings: string[] = [];
  const canAffordCash = cash >= cost;
  const hasStorageRoom = storage.availableUnits >= requiredStorageUnits;

  if (!canAffordCash) {
    warnings.push(
      `Short by ${formatCents(cost - cash)} in cash on hand. Withdraw from bank or negotiate credit.`
    );
  } else if (projected < 0) {
    warnings.push(
      `Warning: Projected balance after obligations is ${formatCents(projected)}. Missing tonight's rent risks eviction or debt penalties.`
    );
  }

  if (!hasStorageRoom) {
    warnings.push(
      `Insufficient storage: requires ${requiredStorageUnits} units, only ${storage.availableUnits} available.`
    );
  }

  return {
    cashOnHandCents: cash,
    upcomingObligationsCents: obligations.totalCents,
    obligationLabel: obligations.label,
    purchaseCostCents: cost,
    projectedBalanceCents: projected,
    availableStorageUnits: storage.availableUnits,
    requiredStorageUnits,
    canAffordCash,
    hasStorageRoom,
    warnings,
  };
}

export function getPlayerNetWorthCents(state: WorldState): number {
  let total =
    state.accounts.player_cash +
    state.accounts.player_bank +
    state.accounts.player_business_funds +
    state.accounts.player_receivables -
    state.accounts.player_debts;

  for (const lot of state.inventory) {
    const marketItem = state.market[lot.commodityId];
    if (marketItem) {
      total += lot.quantity * marketItem.currentPriceCents;
    }
  }

  for (const prop of Object.values(state.properties)) {
    if (prop.ownerId === 'player') {
      total += prop.valueCents;
    }
  }

  for (const p of state.player.possessions) {
    total += p.purchaseValueCents;
  }

  return ensureIntCents(total);
}
