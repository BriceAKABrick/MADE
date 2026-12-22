import {ensureCircles} from "./social";
/**
 * Persistent Local Storage, Non-Destructive Save Migration (v1/v2 -> v3) & Atomic Backup Manager
 * Explicitly reports Local Development Profile status — never fakes cloud sync or Google login.
 */

import { COMMODITIES, GAME_CONFIG } from './config';
import {
  computeMarketQuotes,
  computeTrackedWorldSupplyCents,
  reconcilePlayerDebtAccount,
  resolveOwnerAccountId,
  syncPlayerBusinessFundsAccount,
  syncPropertyStorageUsed,
} from './money';
import { ensureAllNpcIntelligence } from './npcIntelligence';
import { cloneWorldState } from './simulationClock';
import { backfillTutorial } from './tutorial';
import type {
  CommodityId,
  DebtObligationType,
  DebtRecord,
  WorldState,
} from './types';

const PRIMARY_KEY = 'made_chicago_1986_save_v1';
const BACKUP_KEY = 'made_chicago_1986_backup_v1';

export interface SaveStatusInfo {
  hasSave: boolean;
  lastSavedEpochMs: number | null;
  profileMode: 'local_development_profile';
  cloudSyncConfigured: false;
  cloudStatusLabel: string;
}

export interface WorldValidationResult {
  valid: boolean;
  unsupportedFutureVersion?: number;
  reason?: string;
}

export function validateWorldState(data: unknown): WorldValidationResult {
  if (!data || typeof data !== 'object') {
    return { valid: false, reason: 'Snapshot is not a valid object.' };
  }
  const obj = data as Partial<WorldState>;
  if (typeof obj.saveVersion === 'number' && obj.saveVersion > GAME_CONFIG.saveVersion) {
    return {
      valid: false,
      unsupportedFutureVersion: obj.saveVersion,
      reason: `Unsupported future save schema v${obj.saveVersion} (max supported: v${GAME_CONFIG.saveVersion}).`,
    };
  }
  if (typeof obj.worldSeed !== 'number' || !Number.isFinite(obj.worldSeed)) {
    return { valid: false, reason: 'Missing or invalid worldSeed.' };
  }
  if (typeof obj.day !== 'number' || !Number.isFinite(obj.day) || obj.day < 1) {
    return { valid: false, reason: 'Missing or invalid day counter.' };
  }
  if (!obj.player || typeof obj.player.firstName !== 'string' || !obj.player.firstName.trim()) {
    return { valid: false, reason: 'Missing player profile.' };
  }
  if (
    !obj.accounts ||
    typeof obj.accounts.player_cash !== 'number' ||
    !Number.isFinite(obj.accounts.player_cash) ||
    typeof obj.accounts.player_bank !== 'number' ||
    !Number.isFinite(obj.accounts.player_bank)
  ) {
    return { valid: false, reason: 'Missing or corrupted financial accounts.' };
  }
  if (!obj.neighborhoods || typeof obj.neighborhoods !== 'object') {
    return { valid: false, reason: 'Missing Chicago neighborhoods.' };
  }
  if (!obj.market || typeof obj.market !== 'object') {
    return { valid: false, reason: 'Missing commodity markets.' };
  }
  if (!obj.properties || typeof obj.properties !== 'object') {
    return { valid: false, reason: 'Missing Chicago properties.' };
  }
  if (!obj.npcs || typeof obj.npcs !== 'object') {
    return { valid: false, reason: 'Missing NPC directory.' };
  }
  if (obj.saveVersion !== undefined && (!Number.isInteger(obj.saveVersion) || obj.saveVersion < 1))
    return { valid: false, reason: 'Invalid save version.' };
  if (!obj.prison || typeof obj.prison.isImprisoned !== 'boolean' ||
      !obj.settings || !Number.isFinite(obj.settings.realMinutesPerGameDay) ||
      !obj.scheduled || !obj.businesses || !obj.organizations ||
      ![obj.day, obj.hour, obj.minute, obj.rngState, obj.totalMinutesElapsed,
        obj.lastRealTickEpochMs].every(Number.isSafeInteger) ||
      ![obj.debts, obj.ledger, obj.inventory, obj.policeCases, obj.notifications,
        obj.newspapers, obj.simulationLog].every(a => Array.isArray(a) && a.every(x => x && typeof x === 'object')) ||
      !Object.values(obj.accounts).every(Number.isSafeInteger) ||
      !COMMODITIES.every(c => Number.isSafeInteger(obj.market?.[c.id]?.currentPriceCents)) ||
      !Object.keys(obj.npcs).length ||
      !Object.values(obj.npcs).every(n => n && n.personality && Number.isSafeInteger(n.cashCents)
        && Array.isArray(n.goals) && Array.isArray(n.memories) && obj.neighborhoods?.[n.neighborhoodId]) ||
      !Object.values(obj.properties).every(p => p && typeof p.ownerId === 'string') ||
      !Object.values(obj.businesses).every(b => b && obj.properties?.[b.propertyId] && Number.isSafeInteger(b.operatingFundsCents)))
    return { valid: false, reason: 'Incomplete world, invalid finances or missing simulation records.' };
  return { valid: true };
}

function isValidWorldState(data: unknown): data is WorldState {
  return validateWorldState(data).valid;
}

function inferDebtObligationType(debt: DebtRecord): DebtObligationType {
  if (debt.obligationType) return debt.obligationType;
  const idLower = debt.id.toLowerCase();
  const reasonLower = debt.reason.toLowerCase();
  if (
    idLower.startsWith('debt_rent_') ||
    debt.creditorId === 'system_landlord' ||
    reasonLower.includes('rent')
  ) {
    return 'rent_arrears';
  }
  if (
    idLower.startsWith('debt_living_') ||
    reasonLower.includes('living') ||
    reasonLower.includes('upkeep')
  ) {
    return 'living_arrears';
  }
  if (idLower.startsWith('debt_payroll_') || reasonLower.includes('payroll')) {
    return 'business_payroll';
  }
  if (reasonLower.includes('business rent')) {
    return 'business_rent';
  }
  if (
    idLower.startsWith('debt_trade_') ||
    reasonLower.includes('wholesale') ||
    reasonLower.includes('trade')
  ) {
    return 'trade_credit';
  }
  if (debt.collateralAssetId) {
    return 'secured_loan';
  }
  return 'personal_loan';
}

/**
 * Safely migrates older Alpha 0.1 / 0.1.2 save files (v1/v2 -> v3) without losing any
 * financial accounts, NPC memories, properties, vehicles, inventory, or world history.
 * Consolidates legacy duplicate recurring rent/living/business debts while preserving exact
 * total remaining cents, and initializes Alpha 0.1.3 economic flow tracking & market fields.
 */
export function migrateWorldState(raw: WorldState): WorldState {
  const cloned = cloneWorldState(raw);
  const fromVersion = typeof cloned.saveVersion === 'number' ? cloned.saveVersion : 1;

  const migrated: WorldState = {
    ...cloned,
    saveVersion: GAME_CONFIG.saveVersion,
    contracts: Array.isArray(cloned.contracts) ? cloned.contracts : [],
    promises: Array.isArray(cloned.promises) ? cloned.promises : [],
    archivedCharacters: Array.isArray(cloned.archivedCharacters) ? cloned.archivedCharacters : [],
    pendingDecisions: Array.isArray(cloned.pendingDecisions) ? cloned.pendingDecisions : [],
    player: {
      ...cloned.player,
      weeksPaidKickUp:
        typeof cloned.player.weeksPaidKickUp === 'number' ? cloned.player.weeksPaidKickUp : 0,
      housingTier:
        cloned.player.housingTier ??
        (cloned.player.dailyRentCents <= GAME_CONFIG.boardingRoomDailyRentCents
          ? 'boarding_room'
          : 'walkup_apartment'),
      evictedCount: typeof cloned.player.evictedCount === 'number' ? cloned.player.evictedCount : 0,
    },
  };

  // 1. Backfill market liquidity, bid/ask spreads, budgets, and demand/supply counters
  for (const cfg of COMMODITIES) {
    const existing = migrated.market[cfg.id as CommodityId];
    if (!existing) continue;
    const quotes = computeMarketQuotes(existing.currentPriceCents);
    existing.buyQuoteCents =
      typeof existing.buyQuoteCents === 'number' && existing.buyQuoteCents > 0
        ? existing.buyQuoteCents
        : quotes.buyQuoteCents;
    existing.sellQuoteCents =
      typeof existing.sellQuoteCents === 'number' && existing.sellQuoteCents > existing.buyQuoteCents
        ? existing.sellQuoteCents
        : quotes.sellQuoteCents;
    existing.normalStockTarget =
      typeof existing.normalStockTarget === 'number' ? existing.normalStockTarget : cfg.normalStockTarget;
    existing.replenishmentRate =
      typeof existing.replenishmentRate === 'number' ? existing.replenishmentRate : cfg.replenishmentRate;
    existing.storageCapacity =
      typeof existing.storageCapacity === 'number' ? existing.storageCapacity : cfg.storageCapacity;
    existing.purchasingBudgetCents =
      typeof existing.purchasingBudgetCents === 'number'
        ? existing.purchasingBudgetCents
        : cfg.initialBudgetCents;
    existing.targetBudgetCents =
      typeof existing.targetBudgetCents === 'number'
        ? existing.targetBudgetCents
        : cfg.initialBudgetCents;
    existing.locationNeighborhoodId =
      existing.locationNeighborhoodId ?? cfg.locationNeighborhoodId;
    existing.inventoryOwnerId = existing.inventoryOwnerId ?? `market:${cfg.id}`;
    existing.recentDemand = typeof existing.recentDemand === 'number' ? existing.recentDemand : 0;
    existing.attemptedDemand =
      typeof existing.attemptedDemand === 'number' ? existing.attemptedDemand : 0;
    existing.recentSupply = typeof existing.recentSupply === 'number' ? existing.recentSupply : 0;
    existing.lastPriceUpdateDay =
      typeof existing.lastPriceUpdateDay === 'number' ? existing.lastPriceUpdateDay : migrated.day;
    existing.daysAtPriceLimit =
      typeof existing.daysAtPriceLimit === 'number' ? existing.daysAtPriceLimit : 0;
  }

  // 2. Backfill properties landlordAccountId and offer version / counterparty metadata
  for (const prop of Object.values(migrated.properties)) {
    if (!prop.landlordAccountId) {
      if (prop.ownerId === 'player') {
        prop.landlordAccountId = 'external_municipal_court';
      } else if (prop.ownerId.startsWith('org_') && migrated.organizations[prop.ownerId]) {
        prop.landlordAccountId = `org:${prop.ownerId}`;
      } else if (migrated.npcs[prop.ownerId]) {
        prop.landlordAccountId = `npc:${prop.ownerId}`;
      } else {
        prop.landlordAccountId = 'external_landlords';
      }
    }

    if (!prop.merchandiseStock) {
      prop.merchandiseStock = {};
    }

    if (prop.activeOffer) {
      if (typeof prop.activeOffer.offerVersion !== 'number') {
        prop.activeOffer.offerVersion = 1;
      }
      if (!prop.activeOffer.counterpartyAccountId) {
        if (prop.businessId && migrated.businesses[prop.businessId]) {
          prop.activeOffer.counterpartyAccountId = `biz:${prop.businessId}`;
        } else {
          const broker = migrated.npcs[prop.activeOffer.brokerNpcId];
          if (broker?.organizationId && migrated.organizations[broker.organizationId]) {
            prop.activeOffer.counterpartyAccountId = `org:${broker.organizationId}`;
          } else if (broker) {
            prop.activeOffer.counterpartyAccountId = `npc:${broker.id}`;
          } else {
            prop.activeOffer.counterpartyAccountId = `market:${prop.activeOffer.commodityId}`;
          }
        }
      }
      if (prop.activeOffer.side === 'sell_to_player') {
        if (!prop.activeOffer.stockSource) {
          const linkedBiz = prop.businessId ? migrated.businesses[prop.businessId] : null;
          if (
            linkedBiz &&
            linkedBiz.inputCommodityId === prop.activeOffer.commodityId &&
            linkedBiz.inputStock >= prop.activeOffer.quantityAvailable
          ) {
            prop.activeOffer.stockSource = 'business_input';
          } else {
            prop.activeOffer.stockSource = 'property_merchandise';
          }
        }
        if (
          prop.activeOffer.stockSource === 'property_merchandise' &&
          (prop.merchandiseStock[prop.activeOffer.commodityId] ?? 0) < prop.activeOffer.quantityAvailable
        ) {
          prop.merchandiseStock[prop.activeOffer.commodityId] = prop.activeOffer.quantityAvailable;
        }
      }
    }
    syncPropertyStorageUsed(migrated, prop);
  }

  // 3. Backfill businesses landlordAccountId and closure metadata
  for (const biz of Object.values(migrated.businesses)) {
    const prop = migrated.properties[biz.propertyId];
    if (!biz.landlordAccountId) {
      if (biz.ownerId === 'player') {
        biz.landlordAccountId = 'external_municipal_court';
      } else if (prop?.landlordAccountId) {
        biz.landlordAccountId = prop.landlordAccountId;
      } else {
        const hood = migrated.neighborhoods[biz.neighborhoodId];
        biz.landlordAccountId =
          hood?.controllingOrgId && migrated.organizations[hood.controllingOrgId]
            ? `org:${hood.controllingOrgId}`
            : 'external_landlords';
      }
    }
    if (typeof biz.lastDailyRentPaidCents !== 'number') {
      biz.lastDailyRentPaidCents = 0;
    }
    if (!biz.closureStatus) {
      biz.closureStatus = biz.isOpen ? 'open' : 'insolvent_closed';
    }
    if (biz.closedDay === undefined) {
      biz.closedDay = biz.isOpen ? null : migrated.day;
    }
    if (typeof biz.consecutiveInsolventDays !== 'number') {
      biz.consecutiveInsolventDays = 0;
    }
  }

  // 4. Consolidate legacy duplicate recurring debts (v1/v2 -> v3) while preserving exact total cents
  const consolidatedDebts: DebtRecord[] = [];
  const recurringGroups = new Map<string, DebtRecord>();

  for (const rawDebt of migrated.debts) {
    const obligationType = inferDebtObligationType(rawDebt);
    const debtorId = rawDebt.debtorId ?? 'player';
    const normalizedCreditorId =
      obligationType === 'rent_arrears' && rawDebt.creditorId === 'system_landlord'
        ? 'external_landlords'
        : obligationType === 'living_arrears' && rawDebt.creditorId === 'system_landlord'
          ? 'external_consumer_sector'
          : rawDebt.creditorId;

    const inferredCreditorAccount =
      rawDebt.creditorAccountId ??
      resolveOwnerAccountId(
        migrated,
        normalizedCreditorId,
        obligationType === 'rent_arrears' || obligationType === 'business_rent'
          ? 'external_landlords'
          : obligationType === 'living_arrears'
            ? 'external_consumer_sector'
            : obligationType === 'business_payroll'
              ? 'external_labor_market'
              : 'external_wholesale_producers'
      );

    const normalizedDebt: DebtRecord = {
      ...rawDebt,
      debtorId,
      creditorId: normalizedCreditorId,
      creditorAccountId: inferredCreditorAccount,
      representativeNpcId:
        rawDebt.representativeNpcId !== undefined
          ? rawDebt.representativeNpcId
          : migrated.npcs[normalizedCreditorId]
            ? normalizedCreditorId
            : null,
      obligationType,
      contractOrLeaseId:
        rawDebt.contractOrLeaseId ??
        (obligationType === 'rent_arrears'
          ? migrated.player.residencePropertyId
          : obligationType === 'living_arrears'
            ? 'household_living'
            : undefined),
      accruedChargesCents:
        typeof rawDebt.accruedChargesCents === 'number' ? rawDebt.accruedChargesCents : 0,
      paymentsReceivedCents:
        typeof rawDebt.paymentsReceivedCents === 'number' ? rawDebt.paymentsReceivedCents : 0,
      missedPayments:
        typeof rawDebt.missedPayments === 'number'
          ? rawDebt.missedPayments
          : rawDebt.status === 'active'
            ? 1
            : 0,
      originalDueDay:
        typeof rawDebt.originalDueDay === 'number' ? rawDebt.originalDueDay : rawDebt.dueDay,
      mostRecentDueDay:
        typeof rawDebt.mostRecentDueDay === 'number' ? rawDebt.mostRecentDueDay : rawDebt.dueDay,
      enforcementStage: rawDebt.enforcementStage ?? 'current',
      collateralAssetId: rawDebt.collateralAssetId ?? null,
      termsSummary:
        rawDebt.termsSummary ??
        (obligationType === 'rent_arrears'
          ? 'Consolidated Residential Lease Arrears'
          : obligationType === 'living_arrears'
            ? 'Consolidated Daily Living & Upkeep Arrears'
            : obligationType === 'business_payroll' || obligationType === 'business_rent'
              ? 'Consolidated Business Operating Arrears'
              : 'Private Note'),
    };

    const isRecurringArrears =
      normalizedDebt.status === 'active' &&
      (obligationType === 'rent_arrears' ||
        obligationType === 'living_arrears' ||
        obligationType === 'business_rent' ||
        obligationType === 'business_payroll');

    if (!isRecurringArrears) {
      consolidatedDebts.push(normalizedDebt);
      continue;
    }

    const groupKey = `${debtorId}|${normalizedCreditorId}|${obligationType}|${normalizedDebt.contractOrLeaseId ?? ''}`;
    const existing = recurringGroups.get(groupKey);
    if (!existing) {
      recurringGroups.set(groupKey, normalizedDebt);
      consolidatedDebts.push(normalizedDebt);
    } else {
      existing.principalCents += normalizedDebt.principalCents;
      existing.accruedChargesCents =
        (existing.accruedChargesCents ?? 0) + (normalizedDebt.accruedChargesCents ?? 0);
      existing.paymentsReceivedCents =
        (existing.paymentsReceivedCents ?? 0) + (normalizedDebt.paymentsReceivedCents ?? 0);
      existing.remainingCents += normalizedDebt.remainingCents;
      existing.missedPayments += Math.max(1, normalizedDebt.missedPayments);
      existing.originalDueDay = Math.min(
        existing.originalDueDay ?? existing.dueDay,
        normalizedDebt.originalDueDay ?? normalizedDebt.dueDay
      );
      existing.mostRecentDueDay = Math.max(
        existing.mostRecentDueDay ?? existing.dueDay,
        normalizedDebt.mostRecentDueDay ?? normalizedDebt.dueDay
      );
      existing.dueDay = Math.min(existing.dueDay, normalizedDebt.dueDay);

      if (obligationType === 'rent_arrears') {
        existing.creditorName = 'Residential Landlord';
        existing.reason = `Consolidated Unpaid Rent (${existing.missedPayments} missed day(s))`;
      } else if (obligationType === 'living_arrears') {
        existing.reason = `Consolidated Daily Living & Upkeep Arrears (${existing.missedPayments} missed day(s))`;
      } else {
        existing.reason = `Consolidated Business Operating Arrears (${existing.missedPayments} missed day(s))`;
      }
    }
  }

  migrated.debts = consolidatedDebts;

  // Sync derived account views cleanly
  reconcilePlayerDebtAccount(migrated);
  syncPlayerBusinessFundsAccount(migrated);

  // 5. Initialize or repair economicFlowStats so migrated saves reconcile cleanly to $0.00
  if (!migrated.economicFlowStats || fromVersion < 3) {
    const supply = computeTrackedWorldSupplyCents(migrated);
    migrated.economicFlowStats = {
      openingTrackedSupplyCents: supply.totalCents,
      externalInflowsCents: 0,
      externalOutflowsCents: 0,
      inflowsBySector: {},
      outflowsBySector: {},
      totalTransactionsCount: migrated.ledger.length,
      rejectedTransactionsCount: 0,
      processedTxIds: [],
    };
  } else if (!Array.isArray(migrated.economicFlowStats.processedTxIds)) {
    migrated.economicFlowStats.processedTxIds = [];
  }

  // 6. Backfill Alpha 0.2.0 autonomous NPC intelligence state cleanly
  ensureAllNpcIntelligence(migrated);
  ensureCircles(migrated);
  backfillTutorial(migrated);

  return migrated;
}

export function saveWorldLocally(state: WorldState): { ok: boolean; error?: string } {
  try {
    const stamped: WorldState = {
      ...state,
      saveVersion: GAME_CONFIG.saveVersion,
      lastSavedEpochMs: Date.now(),
    };
    const serialized = JSON.stringify(stamped);

    const existing = window.localStorage.getItem(PRIMARY_KEY);
    if (existing) {
      window.localStorage.setItem(BACKUP_KEY, existing);
    }

    window.localStorage.setItem(PRIMARY_KEY, serialized);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to write local save.',
    };
  }
}

export function loadWorldLocally(): {
  state: WorldState | null;
  recoveredFromBackup: boolean;
  error?: string;
} {
  try {
    const raw = window.localStorage.getItem(PRIMARY_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidWorldState(parsed)) {
        return { state: migrateWorldState(parsed), recoveredFromBackup: false };
      }
    }
  } catch {
    // Fall through to backup recovery
  }

  try {
    const backupRaw = window.localStorage.getItem(BACKUP_KEY);
    if (backupRaw) {
      const parsed: unknown = JSON.parse(backupRaw);
      if (isValidWorldState(parsed)) {
        const migrated = migrateWorldState(parsed);
        window.localStorage.setItem(PRIMARY_KEY, JSON.stringify(migrated));
        return { state: migrated, recoveredFromBackup: true };
      }
    }
  } catch (err) {
    return {
      state: null,
      recoveredFromBackup: false,
      error: err instanceof Error ? err.message : 'Save file corrupted.',
    };
  }

  return { state: null, recoveredFromBackup: false };
}

export function clearLocalSave(): void {
  try {
    window.localStorage.removeItem(PRIMARY_KEY);
    window.localStorage.removeItem(BACKUP_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getSaveStatus(): SaveStatusInfo {
  const loaded = loadWorldLocally();
  return {
    hasSave: Boolean(loaded.state),
    lastSavedEpochMs: loaded.state?.lastSavedEpochMs ?? null,
    profileMode: 'local_development_profile',
    cloudSyncConfigured: false,
    cloudStatusLabel: 'Local Profile Only (Offline Storage — Cloud Sync Not Configured)',
  };
}

export function exportWorldJson(state: WorldState): string {
  return JSON.stringify(state, null, 2);
}

export function importWorldJson(jsonText: string): { ok: boolean; state?: WorldState; error?: string } {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    if (!isValidWorldState(parsed)) {
      return { ok: false, error: 'File is not a valid MADE 1986 save snapshot.' };
    }
    const migrated = migrateWorldState(parsed);
    saveWorldLocally(migrated);
    return { ok: true, state: migrated };
  } catch {
    return { ok: false, error: 'Invalid JSON format.' };
  }
}
