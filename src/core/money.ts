/**
 * MADE — Central Financial Transaction Engine & Reconciliation Module (Alpha 0.1.3)
 *
 * Guarantees:
 * - Strictly integer-cent financial accounting (no floating point currency math).
 * - Every money movement routes through executeTransfer() with explicit payer & recipient.
 * - Equal debit and credit on every transfer; zero silent money creation or destruction.
 * - Idempotency guard via processedTxIds prevents duplicate transaction execution.
 * - Explicit external economic sectors track every dollar entering/leaving Chicago.
 * - Single authoritative getUpcomingObligationsBreakdown() shared across simulation & all UI.
 */

import { GAME_CONFIG } from './config';
import type {
  CommodityId,
  DebtObligationType,
  DebtRecord,
  EconomicFlowStats,
  EconomyReconciliationReport,
  ExternalSectorAccountId,
  FinancialAccountId,
  LedgerEntry,
  NeighborhoodId,
  ObligationBreakdown,
  ObligationLineItem,
  Property,
  PurchaseForecast,
  TradePreview,
  TransactionCategory,
  WorldState,
} from './types';

type TimeAdvanceHandler = (state: WorldState, minutes: number) => void;
let registeredTimeAdvancer: TimeAdvanceHandler | null = null;

export function registerTimeAdvancer(handler: TimeAdvanceHandler): void {
  registeredTimeAdvancer = handler;
}

export function advanceTradeClockMinutes(state: WorldState, minutes: number): void {
  const safe = Math.max(0, Math.floor(minutes));
  if (safe <= 0) return;
  if (registeredTimeAdvancer) {
    registeredTimeAdvancer(state, safe);
    return;
  }
  state.totalMinutesElapsed += safe;
  const totalDayMins = state.hour * 60 + state.minute + safe;
  const dayRoll = Math.floor(totalDayMins / 1440);
  const remMins = totalDayMins % 1440;
  state.hour = Math.floor(remMins / 60);
  state.minute = remMins % 60;
  if (dayRoll > 0) {
    state.day += dayRoll;
  }
}

const EXTERNAL_SECTORS: ReadonlySet<string> = new Set<ExternalSectorAccountId>([
  'external_consumer_sector',
  'external_wholesale_producers',
  'external_landlords',
  'external_labor_market',
  'external_municipal_court',
  'external_bank_interest',
  'external_retail_dealers',
]);

const LEGACY_TO_EXTERNAL_MAP: Record<string, ExternalSectorAccountId> = {
  system_economy: 'external_consumer_sector',
  system_employer: 'external_labor_market',
  system_landlord: 'external_landlords',
  system_tax_and_fees: 'external_municipal_court',
  system_organization: 'external_consumer_sector',
};

export function ensureIntCents(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value);
}

export function formatMoney(cents: number, showCents = false): string {
  const safe = ensureIntCents(cents);
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const dollars = Math.floor(abs / 100);
  const remainder = abs % 100;
  const formattedDollars = dollars.toLocaleString('en-US');
  const sign = negative ? '-' : '';
  if (showCents || remainder !== 0) {
    return `${sign}$${formattedDollars}.${remainder.toString().padStart(2, '0')}`;
  }
  return `${sign}$${formattedDollars}`;
}

export function formatMoneySigned(cents: number): string {
  const safe = ensureIntCents(cents);
  if (safe > 0) return `+${formatMoney(safe)}`;
  return formatMoney(safe);
}

// Legacy compatibility aliases used across UI & tests
export const formatCents = formatMoney;
export const formatSignedCents = formatMoneySigned;

export function normalizeAccountId(accountId: FinancialAccountId): FinancialAccountId {
  if (accountId in LEGACY_TO_EXTERNAL_MAP) {
    return LEGACY_TO_EXTERNAL_MAP[accountId];
  }
  return accountId;
}

export function isExternalAccount(accountId: FinancialAccountId): boolean {
  const normalized = normalizeAccountId(accountId);
  return EXTERNAL_SECTORS.has(normalized);
}

export function isPlayerLedgerAccount(accountId: FinancialAccountId): boolean {
  return (
    accountId === 'player_cash' ||
    accountId === 'player_bank' ||
    accountId === 'player_business_funds'
  );
}

export function computeMarketQuotes(midPriceCents: number): {
  buyQuoteCents: number;
  sellQuoteCents: number;
} {
  const safeMid = Math.max(100, ensureIntCents(midPriceCents));
  const bid = Math.max(
    50,
    Math.round((safeMid * (10000 - GAME_CONFIG.marketBidSpreadBps)) / 10000)
  );
  const ask = Math.max(
    bid + 200,
    Math.round((safeMid * (10000 + GAME_CONFIG.marketAskSpreadBps)) / 10000)
  );
  return { buyQuoteCents: bid, sellQuoteCents: ask };
}

export function getMarketBuyQuoteCents(state: WorldState, commodityId: CommodityId): number {
  const m = state.market[commodityId];
  if (!m) return 0;
  if (typeof m.buyQuoteCents === 'number' && m.buyQuoteCents > 0) {
    return ensureIntCents(m.buyQuoteCents);
  }
  return computeMarketQuotes(m.currentPriceCents).buyQuoteCents;
}

export function getMarketSellQuoteCents(state: WorldState, commodityId: CommodityId): number {
  const m = state.market[commodityId];
  if (!m) return 0;
  if (typeof m.sellQuoteCents === 'number' && m.sellQuoteCents > 0) {
    return ensureIntCents(m.sellQuoteCents);
  }
  return computeMarketQuotes(m.currentPriceCents).sellQuoteCents;
}

export function getTradeHandlingMinutes(
  playerNeighborhoodId: NeighborhoodId,
  targetNeighborhoodId: NeighborhoodId
): number {
  return playerNeighborhoodId === targetNeighborhoodId
    ? GAME_CONFIG.tradeSameDistrictMinutes
    : GAME_CONFIG.tradeCrossDistrictMinutes;
}

export function syncPlayerBusinessFundsAccount(state: WorldState): number {
  const sum = Object.values(state.businesses)
    .filter((b) => b.ownerId === 'player')
    .reduce((acc, b) => acc + ensureIntCents(b.operatingFundsCents), 0);
  state.accounts.player_business_funds = sum;
  return sum;
}

export function reconcilePlayerDebtAccount(state: WorldState): void {
  const owed = state.debts
    .filter((d) => d.debtorId === 'player' && d.status !== 'paid')
    .reduce((sum, d) => sum + Math.max(0, ensureIntCents(d.remainingCents)), 0);
  state.accounts.player_debts = owed;

  const receivables = state.debts
    .filter((d) => d.creditorId === 'player' && d.status !== 'paid')
    .reduce((sum, d) => sum + Math.max(0, ensureIntCents(d.remainingCents)), 0);
  state.accounts.player_receivables = receivables;
}

export function getAccountBalanceCents(state: WorldState, accountId: FinancialAccountId): number {
  const id = normalizeAccountId(accountId);
  if (id === 'player_cash') return ensureIntCents(state.accounts.player_cash);
  if (id === 'player_bank') return ensureIntCents(state.accounts.player_bank);
  if (id === 'player_business_funds') return syncPlayerBusinessFundsAccount(state);
  if (id.startsWith('npc:')) {
    const npc = state.npcs[id.slice(4)];
    return npc ? ensureIntCents(npc.cashCents) : 0;
  }
  if (id.startsWith('biz:')) {
    const biz = state.businesses[id.slice(4)];
    return biz ? ensureIntCents(biz.operatingFundsCents) : 0;
  }
  if (id.startsWith('org:')) {
    const org = state.organizations[id.slice(4)];
    return org ? ensureIntCents(org.treasuryCents) : 0;
  }
  if (id.startsWith('market:')) {
    const commodityId = id.slice(7) as CommodityId;
    const m = state.market[commodityId];
    return m ? ensureIntCents(m.purchasingBudgetCents ?? 0) : 0;
  }
  return Number.MAX_SAFE_INTEGER;
}

function adjustTrackedAccount(
  state: WorldState,
  accountId: FinancialAccountId,
  deltaCents: number
): boolean {
  const id = normalizeAccountId(accountId);
  if (isExternalAccount(id)) return true;

  if (id === 'player_cash') {
    state.accounts.player_cash = ensureIntCents(state.accounts.player_cash + deltaCents);
    return true;
  }
  if (id === 'player_bank') {
    state.accounts.player_bank = ensureIntCents(state.accounts.player_bank + deltaCents);
    return true;
  }
  if (id === 'player_business_funds') {
    // Route direct legacy calls to the first player-owned business if any exists
    const playerBiz = Object.values(state.businesses).find((b) => b.ownerId === 'player');
    if (playerBiz) {
      playerBiz.operatingFundsCents = ensureIntCents(playerBiz.operatingFundsCents + deltaCents);
      syncPlayerBusinessFundsAccount(state);
    } else {
      state.accounts.player_business_funds = ensureIntCents(
        state.accounts.player_business_funds + deltaCents
      );
    }
    return true;
  }
  if (id.startsWith('npc:')) {
    const npc = state.npcs[id.slice(4)];
    if (!npc) return false;
    npc.cashCents = ensureIntCents(npc.cashCents + deltaCents);
    return true;
  }
  if (id.startsWith('biz:')) {
    const biz = state.businesses[id.slice(4)];
    if (!biz) return false;
    biz.operatingFundsCents = ensureIntCents(biz.operatingFundsCents + deltaCents);
    if (biz.ownerId === 'player') {
      syncPlayerBusinessFundsAccount(state);
    }
    return true;
  }
  if (id.startsWith('org:')) {
    const org = state.organizations[id.slice(4)];
    if (!org) return false;
    org.treasuryCents = ensureIntCents(org.treasuryCents + deltaCents);
    return true;
  }
  if (id.startsWith('market:')) {
    const commodityId = id.slice(7) as CommodityId;
    const m = state.market[commodityId];
    if (!m) return false;
    m.purchasingBudgetCents = ensureIntCents((m.purchasingBudgetCents ?? 0) + deltaCents);
    return true;
  }
  return false;
}

export function computeTrackedWorldSupplyCents(state: WorldState): {
  totalCents: number;
  breakdown: EconomyReconciliationReport['breakdown'];
} {
  const playerCashCents = ensureIntCents(state.accounts.player_cash);
  const playerBankCents = ensureIntCents(state.accounts.player_bank);
  let playerBusinessFundsCents = 0;
  let npcBusinessFundsCents = 0;
  for (const biz of Object.values(state.businesses)) {
    const funds = ensureIntCents(biz.operatingFundsCents);
    if (biz.ownerId === 'player') {
      playerBusinessFundsCents += funds;
    } else {
      npcBusinessFundsCents += funds;
    }
  }
  const npcCashCents = Object.values(state.npcs).reduce(
    (sum, n) => sum + ensureIntCents(n.cashCents),
    0
  );
  const orgTreasuryCents = Object.values(state.organizations).reduce(
    (sum, o) => sum + ensureIntCents(o.treasuryCents),
    0
  );
  const marketBudgetCents = Object.values(state.market).reduce(
    (sum, m) => sum + ensureIntCents(m.purchasingBudgetCents ?? 0),
    0
  );

  // Notice: player_business_funds is NEVER double-counted because we sum biz.operatingFundsCents once!
  const totalCents =
    playerCashCents +
    playerBankCents +
    playerBusinessFundsCents +
    npcCashCents +
    npcBusinessFundsCents +
    orgTreasuryCents +
    marketBudgetCents;

  return {
    totalCents,
    breakdown: {
      playerCashCents,
      playerBankCents,
      playerBusinessFundsCents,
      npcCashCents,
      npcBusinessFundsCents,
      orgTreasuryCents,
      marketBudgetCents,
    },
  };
}

export function ensureEconomicFlowStats(state: WorldState): EconomicFlowStats {
  if (!state.economicFlowStats) {
    const supply = computeTrackedWorldSupplyCents(state);
    state.economicFlowStats = {
      openingTrackedSupplyCents: supply.totalCents,
      externalInflowsCents: 0,
      externalOutflowsCents: 0,
      inflowsBySector: {},
      outflowsBySector: {},
      totalTransactionsCount: 0,
      rejectedTransactionsCount: 0,
      processedTxIds: [],
    };
  }
  return state.economicFlowStats;
}

export function reconcileWorldEconomy(state: WorldState): EconomyReconciliationReport {
  syncPlayerBusinessFundsAccount(state);
  const stats = ensureEconomicFlowStats(state);
  const current = computeTrackedWorldSupplyCents(state);
  const expectedTrackedSupplyCents =
    stats.openingTrackedSupplyCents + stats.externalInflowsCents - stats.externalOutflowsCents;
  const reconciliationDifferenceCents = current.totalCents - expectedTrackedSupplyCents;

  return {
    openingTrackedSupplyCents: stats.openingTrackedSupplyCents,
    currentTrackedSupplyCents: current.totalCents,
    externalInflowsCents: stats.externalInflowsCents,
    externalOutflowsCents: stats.externalOutflowsCents,
    expectedTrackedSupplyCents,
    reconciliationDifferenceCents,
    breakdown: current.breakdown,
    inflowsBySector: { ...stats.inflowsBySector },
    outflowsBySector: { ...stats.outflowsBySector },
  };
}

export interface TransferParams {
  txId?: string;
  sourceAccount: FinancialAccountId;
  destinationAccount: FinancialAccountId;
  amountCents: number;
  category: TransactionCategory;
  associatedEntityId: string | null;
  associatedEntityName: string;
  contractOrEventId?: string | null;
  description: string;
  allowOverdraft?: boolean;
  recordInPlayerLedger?: boolean;
}

export interface TransferResult {
  ok: boolean;
  entry?: LedgerEntry;
  reason?: string;
}

/**
 * Central atomic financial transaction engine.
 * Every money movement across player, NPCs, businesses, organizations, markets, and
 * external sectors MUST pass through this function.
 */
export function executeTransfer(state: WorldState, params: TransferParams): TransferResult {
  const stats = ensureEconomicFlowStats(state);
  if (!Number.isFinite(params.amountCents) || !Number.isInteger(params.amountCents)) {
    stats.rejectedTransactionsCount += 1;
    return { ok: false, reason: 'Transaction amount must be an exact integer number of cents.' };
  }
  const amount = params.amountCents;
  if (amount <= 0) {
    stats.rejectedTransactionsCount += 1;
    return { ok: false, reason: 'Transaction amount must be greater than $0.' };
  }

  // Idempotency guard against duplicate execution
  if (params.txId) {
    if (stats.processedTxIds.includes(params.txId)) {
      stats.rejectedTransactionsCount += 1;
      return { ok: false, reason: 'Duplicate transaction rejected (already processed).' };
    }
  }

  const source = normalizeAccountId(params.sourceAccount);
  const destination = normalizeAccountId(params.destinationAccount);
  if (source === destination) {
    stats.rejectedTransactionsCount += 1;
    return { ok: false, reason: 'Source and destination accounts cannot be identical.' };
  }

  const sourceIsExternal = isExternalAccount(source);
  const destIsExternal = isExternalAccount(destination);
  const isLiabilityMemo =
    source === 'player_debts' ||
    destination === 'player_debts' ||
    source === 'player_receivables' ||
    destination === 'player_receivables';

  // Validate existence of internal accounts before mutating anything
  if (!isLiabilityMemo && !sourceIsExternal && !accountExists(state, source)) {
    stats.rejectedTransactionsCount += 1;
    return { ok: false, reason: `Payer account "${source}" does not exist.` };
  }
  if (!isLiabilityMemo && !destIsExternal && !accountExists(state, destination)) {
    stats.rejectedTransactionsCount += 1;
    return { ok: false, reason: `Recipient account "${destination}" does not exist.` };
  }

  // Validate available funds on internal payer accounts unless overdraft is explicitly permitted
  if (!isLiabilityMemo && !sourceIsExternal && !params.allowOverdraft) {
    const balance = getAccountBalanceCents(state, source);
    if (balance < amount) {
      stats.rejectedTransactionsCount += 1;
      return {
        ok: false,
        reason: `Insufficient funds in ${source} (need ${formatMoney(amount)}, have ${formatMoney(balance)}).`,
      };
    }
  }

  // Atomic equal debit and credit (skip cash mutation for non-cash credit memo entries)
  if (!isLiabilityMemo) {
    adjustTrackedAccount(state, source, -amount);
    adjustTrackedAccount(state, destination, amount);

    // Track external sector inflows/outflows explicitly for exact reconciliation
    if (sourceIsExternal && !destIsExternal) {
      stats.externalInflowsCents += amount;
      stats.inflowsBySector[source] = (stats.inflowsBySector[source] ?? 0) + amount;
    } else if (!sourceIsExternal && destIsExternal) {
      stats.externalOutflowsCents += amount;
      stats.outflowsBySector[destination] = (stats.outflowsBySector[destination] ?? 0) + amount;
    }
  } else {
    reconcilePlayerDebtAccount(state);
  }

  stats.totalTransactionsCount += 1;
  const generatedTxId =
    params.txId ??
    `tx_${state.day}_${state.totalMinutesElapsed}_${stats.totalTransactionsCount}`;
  if (params.txId) {
    stats.processedTxIds.push(params.txId);
    if (stats.processedTxIds.length > GAME_CONFIG.maxProcessedTxIds) {
      stats.processedTxIds.splice(
        0,
        stats.processedTxIds.length - GAME_CONFIG.maxProcessedTxIds
      );
    }
  }

  const touchesPlayer =
    isPlayerLedgerAccount(source) ||
    isPlayerLedgerAccount(destination) ||
    isLiabilityMemo ||
    (source.startsWith('biz:') && state.businesses[source.slice(4)]?.ownerId === 'player') ||
    (destination.startsWith('biz:') &&
      state.businesses[destination.slice(4)]?.ownerId === 'player');

  const entry: LedgerEntry = {
    id: generatedTxId,
    txId: generatedTxId,
    timestampMinutes: state.totalMinutesElapsed,
    day: state.day,
    sourceAccount: source,
    destinationAccount: destination,
    amountCents: amount,
    category: params.category,
    associatedEntityId: params.associatedEntityId,
    associatedEntityName: params.associatedEntityName,
    contractOrEventId: params.contractOrEventId ?? null,
    description: params.description,
    status: 'completed',
    playerCashAfterCents: state.accounts.player_cash,
    playerBankAfterCents: state.accounts.player_bank,
  };

  if (params.recordInPlayerLedger ?? touchesPlayer) {
    state.ledger.unshift(entry);
    if (state.ledger.length > GAME_CONFIG.maxLedgerRecords) {
      state.ledger.length = GAME_CONFIG.maxLedgerRecords;
    }
  }

  return { ok: true, entry };
}

function accountExists(state: WorldState, accountId: FinancialAccountId): boolean {
  const id = normalizeAccountId(accountId);
  if (isExternalAccount(id)) return true;
  if (id === 'player_cash' || id === 'player_bank' || id === 'player_business_funds') return true;
  if (id.startsWith('npc:')) return Boolean(state.npcs[id.slice(4)]);
  if (id.startsWith('biz:')) return Boolean(state.businesses[id.slice(4)]);
  if (id.startsWith('org:')) return Boolean(state.organizations[id.slice(4)]);
  if (id.startsWith('market:')) return Boolean(state.market[id.slice(7) as CommodityId]);
  return false;
}

/**
 * Backward-compatible wrapper around executeTransfer() returning { ok, error, entry }.
 */
export function recordTransaction(
  state: WorldState,
  params: TransferParams
): { ok: boolean; error?: string; entry?: LedgerEntry } {
  const res = executeTransfer(state, params);
  return { ok: res.ok, error: res.reason, entry: res.entry };
}

export function resolveOwnerAccountId(
  state: WorldState,
  ownerId: string | null | undefined,
  fallback: ExternalSectorAccountId = 'external_landlords'
): FinancialAccountId {
  if (!ownerId || ownerId === 'city_chicago') {
    return fallback;
  }
  if (ownerId === 'system_landlord') {
    return 'external_landlords';
  }
  if (isExternalAccount(ownerId as FinancialAccountId)) {
    return normalizeAccountId(ownerId as FinancialAccountId);
  }
  if (ownerId === 'player' || ownerId === 'player_cash') return 'player_cash';
  if (ownerId === 'player_bank') return 'player_bank';
  if (ownerId === 'player_business_funds') return 'player_business_funds';
  if (
    ownerId.startsWith('npc:') ||
    ownerId.startsWith('biz:') ||
    ownerId.startsWith('org:') ||
    ownerId.startsWith('market:')
  ) {
    return ownerId as FinancialAccountId;
  }
  if (state.npcs[ownerId]) return `npc:${ownerId}`;
  if (state.organizations[ownerId]) return `org:${ownerId}`;
  if (state.businesses[ownerId]) return `biz:${ownerId}`;
  return fallback;
}

export function resolveCreditorEntityFromAccount(
  state: WorldState,
  accountId: FinancialAccountId,
  fallbackId: string,
  fallbackName: string
): {
  creditorId: string;
  creditorName: string;
  creditorAccountId: FinancialAccountId;
} {
  const normalized = normalizeAccountId(accountId);
  if (normalized.startsWith('biz:')) {
    const biz = state.businesses[normalized.slice(4)];
    return {
      creditorId: biz?.id ?? fallbackId,
      creditorName: biz?.name ?? fallbackName,
      creditorAccountId: normalized,
    };
  }
  if (normalized.startsWith('org:')) {
    const org = state.organizations[normalized.slice(4)];
    return {
      creditorId: org?.id ?? fallbackId,
      creditorName: org?.name ?? fallbackName,
      creditorAccountId: normalized,
    };
  }
  if (normalized.startsWith('npc:')) {
    const npc = state.npcs[normalized.slice(4)];
    return {
      creditorId: npc?.id ?? fallbackId,
      creditorName: npc ? `${npc.firstName} ${npc.lastName}` : fallbackName,
      creditorAccountId: normalized,
    };
  }
  if (isExternalAccount(normalized)) {
    return {
      creditorId: normalized,
      creditorName: fallbackName,
      creditorAccountId: normalized,
    };
  }
  return {
    creditorId: fallbackId,
    creditorName: fallbackName,
    creditorAccountId: normalized,
  };
}

export function resolveDebtCreditorAccountId(
  state: WorldState,
  debt: DebtRecord
): FinancialAccountId {
  if (debt.creditorAccountId) {
    return normalizeAccountId(debt.creditorAccountId);
  }
  const fallback: ExternalSectorAccountId =
    debt.obligationType === 'rent_arrears' || debt.obligationType === 'business_rent'
      ? 'external_landlords'
      : debt.obligationType === 'living_arrears'
        ? 'external_consumer_sector'
        : debt.obligationType === 'business_payroll'
          ? 'external_labor_market'
          : 'external_wholesale_producers';
  return resolveOwnerAccountId(state, debt.creditorId, fallback);
}

/**
 * Settles a player obligation from liquid funds in deterministic order:
 * player_cash first, then player_bank for any remaining balance.
 * When both accounts contribute, executes an explicit bank_transfer sweep into cash
 * followed by a single obligation transfer so ledger entries remain exact and non-duplicated.
 */
export function settleObligationFromLiquidFunds(
  state: WorldState,
  params: {
    amountCents: number;
    destinationAccount: FinancialAccountId;
    category: TransactionCategory;
    associatedEntityId: string;
    associatedEntityName: string;
    description: string;
  }
): {
  paidCents: number;
  unpaidCents: number;
  paidFromCashCents: number;
  paidFromBankCents: number;
} {
  const due = Math.max(0, ensureIntCents(params.amountCents));
  if (due <= 0) {
    return { paidCents: 0, unpaidCents: 0, paidFromCashCents: 0, paidFromBankCents: 0 };
  }

  const availCash = Math.max(0, ensureIntCents(state.accounts.player_cash));
  const availBank = Math.max(0, ensureIntCents(state.accounts.player_bank));
  const fromCash = Math.min(availCash, due);
  const remainingAfterCash = due - fromCash;
  const fromBank = Math.min(availBank, remainingAfterCash);
  const totalPayable = fromCash + fromBank;

  if (totalPayable <= 0) {
    return { paidCents: 0, unpaidCents: due, paidFromCashCents: 0, paidFromBankCents: 0 };
  }

  if (fromCash > 0 && fromBank > 0) {
    const sweep = executeTransfer(state, {
      sourceAccount: 'player_bank',
      destinationAccount: 'player_cash',
      amountCents: fromBank,
      category: 'bank_transfer',
      associatedEntityId: 'bank_first_chicago',
      associatedEntityName: 'First Continental Bank',
      description: `Automatic bank sweep to settle ${params.associatedEntityName}`,
    });
    if (!sweep.ok) {
      return { paidCents: 0, unpaidCents: due, paidFromCashCents: 0, paidFromBankCents: 0 };
    }
    const payTx = executeTransfer(state, {
      sourceAccount: 'player_cash',
      destinationAccount: params.destinationAccount,
      amountCents: totalPayable,
      category: params.category,
      associatedEntityId: params.associatedEntityId,
      associatedEntityName: params.associatedEntityName,
      description: params.description,
    });
    if (!payTx.ok) {
      return { paidCents: 0, unpaidCents: due, paidFromCashCents: 0, paidFromBankCents: 0 };
    }
  } else {
    const paySource: FinancialAccountId = fromCash > 0 ? 'player_cash' : 'player_bank';
    const payTx = executeTransfer(state, {
      sourceAccount: paySource,
      destinationAccount: params.destinationAccount,
      amountCents: totalPayable,
      category: params.category,
      associatedEntityId: params.associatedEntityId,
      associatedEntityName: params.associatedEntityName,
      description: params.description,
    });
    if (!payTx.ok) {
      return { paidCents: 0, unpaidCents: due, paidFromCashCents: 0, paidFromBankCents: 0 };
    }
  }

  return {
    paidCents: totalPayable,
    unpaidCents: due - totalPayable,
    paidFromCashCents: fromCash,
    paidFromBankCents: fromBank,
  };
}

export function getPropertyMerchandiseUnits(prop: Property): number {
  if (!prop.merchandiseStock) return 0;
  let total = 0;
  for (const qty of Object.values(prop.merchandiseStock)) {
    if (typeof qty === 'number' && qty > 0) total += qty;
  }
  return total;
}

export function syncPropertyStorageUsed(state: WorldState, prop: Property): number {
  const linkedBiz = prop.businessId ? state.businesses[prop.businessId] : null;
  const used = (linkedBiz ? Math.max(0, linkedBiz.inputStock) : 0) + getPropertyMerchandiseUnits(prop);
  prop.storageUsed = used;
  return used;
}

export function getPropertyAvailableReceiveCapacity(
  state: WorldState,
  prop: Property,
  commodityId: CommodityId
): number {
  const linkedBiz = prop.businessId ? state.businesses[prop.businessId] : null;
  if (linkedBiz && linkedBiz.inputCommodityId === commodityId) {
    return Math.max(0, linkedBiz.storageCapacity - linkedBiz.inputStock);
  }
  const used = (linkedBiz ? Math.max(0, linkedBiz.inputStock) : 0) + getPropertyMerchandiseUnits(prop);
  return Math.max(0, prop.storageCapacity - used);
}

/**
 * Consolidates recurring unpaid obligations into a single arrears record per
 * (debtor, creditor, obligationType, contractOrLeaseId) instead of spawning daily rows.
 */
export function recordOrConsolidateArrears(
  state: WorldState,
  params: {
    debtorId: string;
    debtorName: string;
    creditorId: string;
    creditorName: string;
    creditorAccountId?: FinancialAccountId;
    representativeNpcId?: string | null;
    obligationType: DebtObligationType;
    contractOrLeaseId: string;
    amountCents: number;
    interestBpsWeekly: number;
    dueDay: number;
    reason: string;
    termsSummary: string;
    collateralAssetId?: string | null;
  }
): DebtRecord {
  const amount = ensureIntCents(params.amountCents);
  const resolvedAccount =
    params.creditorAccountId ??
    resolveOwnerAccountId(
      state,
      params.creditorId,
      params.obligationType === 'rent_arrears' || params.obligationType === 'business_rent'
        ? 'external_landlords'
        : params.obligationType === 'living_arrears'
          ? 'external_consumer_sector'
          : params.obligationType === 'business_payroll'
            ? 'external_labor_market'
            : 'external_wholesale_producers'
    );

  const existing = state.debts.find(
    (d) =>
      d.status !== 'paid' &&
      d.debtorId === params.debtorId &&
      d.creditorId === params.creditorId &&
      d.obligationType === params.obligationType &&
      d.contractOrLeaseId === params.contractOrLeaseId
  );

  if (existing) {
    existing.principalCents = ensureIntCents(existing.principalCents + amount);
    existing.remainingCents = ensureIntCents(existing.remainingCents + amount);
    existing.creditorAccountId = existing.creditorAccountId ?? resolvedAccount;
    existing.mostRecentDueDay = params.dueDay;
    existing.dueDay = Math.min(existing.dueDay, params.dueDay);
    existing.missedPayments += 1;
    existing.reason = params.reason;
    existing.termsSummary = params.termsSummary;
    reconcilePlayerDebtAccount(state);
    return existing;
  }

  const created: DebtRecord = {
    id: `debt_${params.obligationType}_${state.day}_${state.debts.length + 1}`,
    creditorId: params.creditorId,
    creditorName: params.creditorName,
    creditorAccountId: resolvedAccount,
    representativeNpcId: params.representativeNpcId ?? null,
    debtorId: params.debtorId,
    debtorName: params.debtorName,
    obligationType: params.obligationType,
    contractOrLeaseId: params.contractOrLeaseId,
    principalCents: amount,
    accruedChargesCents: 0,
    paymentsReceivedCents: 0,
    remainingCents: amount,
    interestBpsWeekly: params.interestBpsWeekly,
    originalDueDay: params.dueDay,
    mostRecentDueDay: params.dueDay,
    dueDay: params.dueDay,
    nextReviewDay: params.dueDay + 2,
    reason: params.reason,
    termsSummary: params.termsSummary,
    collateralAssetId: params.collateralAssetId ?? null,
    missedPayments: 1,
    enforcementStage: 'current',
    status: 'active',
  };
  state.debts.push(created);
  reconcilePlayerDebtAccount(state);
  return created;
}

export function getPlayerTotalStorageCapacity(state: WorldState): number {
  let cap = state.player.baseStorageCapacity;
  for (const prop of Object.values(state.properties)) {
    if (prop.ownerId === 'player') {
      cap += prop.storageCapacity;
    }
  }
  for (const pos of state.player.possessions) {
    cap += pos.storageBonusUnits;
  }
  return cap;
}

export function getPlayerUsedStorageUnits(state: WorldState): number {
  let used = 0;
  for (const lot of state.inventory) {
    const commodity = state.market[lot.commodityId];
    const unitSize = commodity ? commodity.unitStorageSize : 1;
    used += lot.quantity * unitSize;
  }
  return used;
}

export function getPlayerAvailableStorageUnits(state: WorldState): number {
  return Math.max(0, getPlayerTotalStorageCapacity(state) - getPlayerUsedStorageUnits(state));
}

export function getPlayerStorageSummary(state: WorldState): {
  usedUnits: number;
  maxUnits: number;
  capacityUnits: number;
  availableUnits: number;
} {
  const maxUnits = getPlayerTotalStorageCapacity(state);
  const usedUnits = getPlayerUsedStorageUnits(state);
  return {
    usedUnits,
    maxUnits,
    capacityUnits: maxUnits,
    availableUnits: Math.max(0, maxUnits - usedUnits),
  };
}

/**
 * Single authoritative source of truth for upcoming player obligations.
 * Used identically by midnight settlement ticks and every UI screen.
 */
export function getUpcomingObligationsBreakdown(state: WorldState): ObligationBreakdown {
  const items: ObligationLineItem[] = [];

  const rentCents = ensureIntCents(state.player.dailyRentCents);
  if (rentCents > 0) {
    const residence = state.properties[state.player.residencePropertyId];
    items.push({
      category: 'rent',
      label: residence ? `Rent (${residence.name})` : 'Housing Rent',
      amountCents: rentCents,
      creditorName: residence?.ownerName ?? 'Kowalczyk Realty',
    });
  }

  const livingCents = state.prison.isImprisoned
    ? 0
    : ensureIntCents(GAME_CONFIG.dailyLivingExpenseCents);
  if (livingCents > 0) {
    items.push({
      category: 'living_expense',
      label: 'Daily Living (Food & Transit)',
      amountCents: livingCents,
    });
  }

  let upkeepCents = 0;
  for (const pos of state.player.possessions) {
    const u = ensureIntCents(pos.dailyUpkeepCents);
    if (u > 0) {
      upkeepCents += u;
    }
  }
  if (upkeepCents > 0) {
    items.push({
      category: 'possession_upkeep',
      label: 'Possessions & Vehicle Upkeep',
      amountCents: upkeepCents,
    });
  }

  const nightlyTotalCents = rentCents + livingCents + upkeepCents;

  let dueDebtsCents = 0;
  for (const d of state.debts) {
    if (d.debtorId === 'player' && d.status !== 'paid' && d.dueDay <= state.day + 1) {
      const amt = ensureIntCents(d.remainingCents);
      dueDebtsCents += amt;
      items.push({
        category: 'due_debt',
        label: `Due Debt (${d.creditorName})`,
        amountCents: amt,
        creditorName: d.creditorName,
      });
    }
  }

  let kickUpCents = 0;
  if (state.player.organizationId && state.player.weeklyKickUpCents > 0) {
    const remainingKickUp = Math.max(
      0,
      ensureIntCents(state.player.weeklyKickUpCents - state.player.kickUpPaidThisWeekCents)
    );
    const daysUntilWeekEnd = 7 - ((state.day - 1) % 7);
    if (remainingKickUp > 0 && daysUntilWeekEnd <= 2) {
      kickUpCents = remainingKickUp;
      const org = state.organizations[state.player.organizationId];
      items.push({
        category: 'kick_up',
        label: `Weekly Kick-Up (${org?.shortName ?? 'Family'})`,
        amountCents: kickUpCents,
        creditorName: org?.name,
      });
    }
  }

  const totalCents = nightlyTotalCents + dueDebtsCents + kickUpCents;
  const periodLabel =
    dueDebtsCents > 0 || kickUpCents > 0
      ? 'Tonight + Due Soon (48h)'
      : 'Tonight at Midnight';

  return {
    periodLabel,
    rentCents,
    livingCents,
    upkeepCents,
    dueDebtsCents,
    kickUpCents,
    nightlyTotalCents,
    totalCents,
    items,
  };
}

/**
 * Computes exact upcoming obligations (delegates directly to getUpcomingObligationsBreakdown).
 */
export function getUpcomingObligations(state: WorldState): {
  totalCents: number;
  label: string;
  breakdown: ObligationBreakdown;
} {
  const breakdown = getUpcomingObligationsBreakdown(state);
  const parts: string[] = [];
  if (breakdown.rentCents > 0) parts.push(`Rent ${formatMoney(breakdown.rentCents)}`);
  if (breakdown.livingCents > 0) parts.push(`Living ${formatMoney(breakdown.livingCents)}`);
  if (breakdown.upkeepCents > 0) parts.push(`Upkeep ${formatMoney(breakdown.upkeepCents)}`);
  if (breakdown.dueDebtsCents > 0) parts.push(`Due Debts ${formatMoney(breakdown.dueDebtsCents)}`);
  if (breakdown.kickUpCents > 0) parts.push(`Kick-Up ${formatMoney(breakdown.kickUpCents)}`);

  return {
    totalCents: breakdown.totalCents,
    label: parts.length > 0 ? parts.join(' + ') : 'No Immediate Obligations',
    breakdown,
  };
}

export function buildPurchaseForecast(
  state: WorldState,
  purchaseCostCents: number,
  requiredStorageUnits: number
): PurchaseForecast {
  const cash = state.accounts.player_cash;
  const bank = state.accounts.player_bank;
  const combinedLiquid = cash + bank;
  const obligations = getUpcomingObligations(state);
  const cost = ensureIntCents(purchaseCostCents);
  const projected = cash - obligations.totalCents - cost;
  const projectedCombined = combinedLiquid - obligations.totalCents - cost;
  const availStorage = getPlayerAvailableStorageUnits(state);

  const warnings: string[] = [];
  if (cash < cost) {
    warnings.push(`Insufficient cash on hand (short ${formatMoney(cost - cash)}).`);
  } else if (projectedCombined < 0) {
    warnings.push(
      `Combined cash & bank after purchase (${formatMoney(combinedLiquid - cost)}) is ${formatMoney(
        Math.abs(projectedCombined)
      )} short of upcoming obligations (${formatMoney(obligations.totalCents)}: ${obligations.label}).`
    );
  } else if (projected < 0) {
    warnings.push(
      `Cash after purchase (${formatMoney(cash - cost)}) is below upcoming obligations (${formatMoney(
        obligations.totalCents
      )}); remainder (${formatMoney(Math.abs(projected))}) will draw from bank balance (${formatMoney(bank)}).`
    );
  }
  if (requiredStorageUnits > availStorage) {
    warnings.push(
      `Requires ${requiredStorageUnits} storage units, but only ${availStorage} units available.`
    );
  }

  return {
    cashOnHandCents: cash,
    bankBalanceCents: bank,
    combinedLiquidCents: combinedLiquid,
    upcomingObligationsCents: obligations.totalCents,
    obligationLabel: obligations.label,
    obligationBreakdown: obligations.breakdown,
    purchaseCostCents: cost,
    projectedBalanceCents: projected,
    projectedCombinedLiquidCents: projectedCombined,
    availableStorageUnits: availStorage,
    requiredStorageUnits,
    canAffordCash: cash >= cost,
    hasStorageRoom: requiredStorageUnits <= availStorage,
    warnings,
  };
}

/**
 * Authoritative pre-confirmation preview for both Spot Market and Property Offer trades.
 */
export function buildTradePreview(
  state: WorldState,
  params: {
    side: 'buy' | 'sell';
    commodityId: CommodityId;
    quantity: number;
    unitPriceCents: number;
    propertyId?: string;
    counterpartyAccountId?: FinancialAccountId;
  }
): TradePreview {
  const commodity = state.market[params.commodityId];
  const qty = Math.max(0, Math.floor(params.quantity));
  const unitPrice = ensureIntCents(params.unitPriceCents);
  const totalAmountCents = qty * unitPrice;

  const prop = params.propertyId ? state.properties[params.propertyId] : null;
  const targetNeighborhoodId: NeighborhoodId =
    prop?.neighborhoodId ?? commodity?.locationNeighborhoodId ?? state.player.currentNeighborhoodId;
  const handlingMinutes = getTradeHandlingMinutes(
    state.player.currentNeighborhoodId,
    targetNeighborhoodId
  );

  const warnings: string[] = [];
  let blockingReason: string | null = null;
  let counterpartyAvailableUnits = 0;
  let counterpartyBudgetCents: number | null = null;
  let estimatedCostBasisCents = 0;
  let estimatedNetProfitCents = 0;

  if (!commodity || qty <= 0) {
    blockingReason = 'Enter a valid quantity.';
  } else if (state.prison.isImprisoned) {
    blockingReason = 'Cannot conduct street trades while imprisoned.';
  } else if (params.side === 'buy') {
    counterpartyAvailableUnits = prop?.activeOffer
      ? prop.activeOffer.quantityAvailable
      : commodity.availableSupply;

    const reqStorage = qty * commodity.unitStorageSize;
    const availStorage = getPlayerAvailableStorageUnits(state);
    if (qty > counterpartyAvailableUnits) {
      blockingReason = `Only ${counterpartyAvailableUnits} units available from this seller.`;
    } else if (reqStorage > availStorage) {
      blockingReason = `Need ${reqStorage} storage units; only ${availStorage} free.`;
    } else if (state.accounts.player_cash < totalAmountCents) {
      blockingReason = `Insufficient cash (need ${formatMoney(totalAmountCents)}).`;
    }

    const spotBid = getMarketBuyQuoteCents(state, params.commodityId);
    estimatedCostBasisCents = totalAmountCents;
    estimatedNetProfitCents = qty * spotBid - totalAmountCents;
    if (estimatedNetProfitCents < 0) {
      warnings.push(
        `Instant Spot liquidation at ${formatMoney(spotBid)}/unit would lose ${formatMoney(
          Math.abs(estimatedNetProfitCents)
        )}. Sell to a district buyer or hold for higher prices.`
      );
    }
    const obligations = getUpcomingObligations(state);
    if (state.accounts.player_cash - totalAmountCents < obligations.totalCents) {
      warnings.push(
        `Cash after trade (${formatMoney(
          state.accounts.player_cash - totalAmountCents
        )}) falls below upcoming obligations (${formatMoney(obligations.totalCents)}).`
      );
    }
  } else {
    // Selling from player inventory
    const ownedLots = state.inventory.filter((l) => l.commodityId === params.commodityId);
    const totalOwned = ownedLots.reduce((s, l) => s + l.quantity, 0);
    const avgCost =
      totalOwned > 0
        ? Math.round(
            ownedLots.reduce((s, l) => s + l.quantity * l.unitCostCents, 0) / totalOwned
          )
        : 0;
    estimatedCostBasisCents = qty * avgCost;
    estimatedNetProfitCents = totalAmountCents - estimatedCostBasisCents;

    const buyerAcct: FinancialAccountId =
      params.counterpartyAccountId ??
      prop?.activeOffer?.counterpartyAccountId ??
      `market:${params.commodityId}`;
    counterpartyBudgetCents = isExternalAccount(buyerAcct)
      ? null
      : getAccountBalanceCents(state, buyerAcct);
    counterpartyAvailableUnits = prop?.activeOffer ? prop.activeOffer.quantityAvailable : qty;

    const buyerRoom = prop
      ? getPropertyAvailableReceiveCapacity(state, prop, params.commodityId)
      : Math.max(0, (commodity.storageCapacity ?? 240) - commodity.availableSupply);

    if (qty > totalOwned) {
      blockingReason = `You only hold ${totalOwned} units in inventory.`;
    } else if (prop?.activeOffer && qty > prop.activeOffer.quantityAvailable) {
      blockingReason = `Buyer only needs ${prop.activeOffer.quantityAvailable} units.`;
    } else if (qty > buyerRoom) {
      blockingReason = `${prop ? prop.name : 'Buyer'} only has storage room for ${buyerRoom} more unit(s).`;
    } else if (counterpartyBudgetCents !== null && counterpartyBudgetCents < totalAmountCents) {
      blockingReason = `Buyer lacks funds (budget ${formatMoney(counterpartyBudgetCents)}).`;
    }
    if (estimatedNetProfitCents < 0) {
      warnings.push(
        `Selling below your average cost basis (${formatMoney(avgCost)}/unit): net loss ${formatMoney(
          Math.abs(estimatedNetProfitCents)
        )}.`
      );
    }
  }

  return {
    side: params.side,
    commodityId: params.commodityId,
    quantity: qty,
    unitPriceCents: unitPrice,
    totalAmountCents,
    estimatedCostBasisCents,
    estimatedNetProfitCents,
    handlingMinutes,
    counterpartyAvailableUnits,
    counterpartyBudgetCents,
    canExecute: blockingReason === null,
    blockingReason,
    warnings,
  };
}

export function computePlayerNetWorthCents(state: WorldState): number {
  syncPlayerBusinessFundsAccount(state);
  reconcilePlayerDebtAccount(state);

  const liquid =
    state.accounts.player_cash +
    state.accounts.player_bank +
    state.accounts.player_business_funds +
    state.accounts.player_receivables;

  const inventoryValue = state.inventory.reduce((sum, lot) => {
    const bid = getMarketBuyQuoteCents(state, lot.commodityId);
    return sum + lot.quantity * bid;
  }, 0);

  const propertyValue = Object.values(state.properties)
    .filter((p) => p.ownerId === 'player')
    .reduce((sum, p) => sum + p.valueCents, 0);

  const possessionsValue = state.player.possessions.reduce(
    (sum, p) => sum + Math.round((p.purchaseValueCents * p.condition) / 100),
    0
  );

  return liquid + inventoryValue + propertyValue + possessionsValue - state.accounts.player_debts;
}

export const getPlayerNetWorthCents = computePlayerNetWorthCents;
