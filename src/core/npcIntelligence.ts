/**
 * MADE — Chicago 1986
 * Autonomous NPC Intelligence Engine (Alpha 0.2.0)
 *
 * Pure, deterministic, offline-local NPC autonomy grounded in the central
 * integer-cent economy (`executeTransfer`). Zero external AI API calls.
 *
 * Implements:
 * - Dynamic needs & personality-weighted utility evaluation
 * - Activated goal lifecycle (create, pursue, complete, fail, abandon, replace)
 * - Abstract 24-hour daily routines & time-budget schedules
 * - Funded income, employment continuity, job-seeking, rent & living costs
 * - Autonomous bounded commodity commerce respecting finite stock, capacity & budgets
 * - Bounded, reversible adaptive preference learning with gradual mean reversion
 * - 3-tier population detail architecture (major / secondary / abstract districts)
 * - Bounded diagnostic decision history (max 12 per NPC) & observable UI cues
 */

import { GAME_CONFIG } from './config';
import {
  ensureIntCents,
  executeTransfer,
  formatCents,
  getMarketBuyQuoteCents,
  getMarketSellQuoteCents,
} from './money';
import { SeededRNG } from './rng';
import type {
  CommodityId,
  FinancialAccountId,
  NeighborhoodId,
  NPC,
  NPCAdaptivePreferences,
  NPCDecisionRecord,
  NPCDetailTier,
  NPCEmploymentRecord,
  NPCGoal,
  NPCGoalType,
  NPCNeeds,
  NPCSchedule,
  NPCScheduleActivity,
  NPCScheduleBlock,
  NPCSimulationMetrics,
  WorldState,
} from './types';

export const MAX_NPC_DECISION_HISTORY = 12;
export const MAX_NPC_RECENT_ACTIONS = 6;
export const MAX_NPC_ACTIVE_GOALS = 3;
export const MAX_NPC_GOALS_STORED = 8;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function createEmptyNpcMetrics(): NPCSimulationMetrics {
  return {
    totalWagesPaidCents: 0,
    totalLivingPaidCents: 0,
    totalRentPaidCents: 0,
    totalDebtPaidCents: 0,
    totalAutonomousTrades: 0,
    totalAutonomousTradeVolumeCents: 0,
    totalEmploymentChanges: 0,
    totalGoalsCompleted: 0,
    totalGoalsFailed: 0,
    totalGoalsAbandoned: 0,
    totalHardshipEpisodes: 0,
    actionCounts: {},
  };
}

export function ensureNpcMetrics(state: WorldState): NPCSimulationMetrics {
  if (!state.npcSimulationMetrics) {
    state.npcSimulationMetrics = createEmptyNpcMetrics();
  }
  return state.npcSimulationMetrics;
}

export function determineNpcDetailTier(npc: NPC): NPCDetailTier {
  if (
    npc.roleCategory === 'business_owner' ||
    npc.roleCategory === 'broker' ||
    npc.roleCategory === 'lawyer' ||
    npc.roleCategory === 'detective' ||
    npc.roleCategory === 'federal_agent' ||
    npc.roleCategory === 'judge' ||
    npc.rank === 'Boss' ||
    npc.rank === 'Underboss' ||
    npc.rank === 'Consigliere' ||
    npc.rank === 'Caporegime'
  ) {
    return 'major';
  }
  return 'secondary';
}

function getNpcStorageUsed(npc: NPC): number {
  const inv = npc.inventory ?? [];
  return inv.reduce((sum, lot) => sum + lot.quantity, 0);
}

function computeInitialEmployment(state: WorldState, npc: NPC): NPCEmploymentRecord {
  if (npc.status === 'imprisoned' || npc.roleCategory === 'inmate') {
    return {
      employerType: 'unemployed',
      employerId: null,
      propertyId: npc.workPropertyId,
      title: npc.occupation,
      dailyWageCents: 0,
      daysEmployed: 0,
      missedPaydays: 0,
      unemployedDays: 0,
    };
  }

  // 1. Owns an open business
  const ownedBiz = Object.values(state.businesses).find((b) => b.ownerId === npc.id);
  if (ownedBiz) {
    return {
      employerType: 'self_employed',
      employerId: ownedBiz.id,
      propertyId: ownedBiz.propertyId,
      title: npc.occupation,
      dailyWageCents: 0, // Funded via owner draws
      daysEmployed: 30,
      missedPaydays: 0,
      unemployedDays: 0,
    };
  }

  // 2. Works at a tracked business property
  const workProp = npc.workPropertyId ? state.properties[npc.workPropertyId] : null;
  const linkedBiz = workProp?.businessId ? state.businesses[workProp.businessId] : null;
  if (linkedBiz && linkedBiz.isOpen) {
    // Wage sized within the business's real daily payroll envelope
    const wageShare = Math.max(
      4200,
      Math.min(11000, Math.round(linkedBiz.dailyPayrollCents / Math.max(2, linkedBiz.employeeCount)))
    );
    return {
      employerType: 'business',
      employerId: linkedBiz.id,
      propertyId: linkedBiz.propertyId,
      title: npc.occupation,
      dailyWageCents: ensureIntCents(wageShare),
      daysEmployed: 14,
      missedPaydays: 0,
      unemployedDays: 0,
    };
  }

  // 3. Organization member without separate commercial employer
  if (npc.organizationId && state.organizations[npc.organizationId]) {
    const rankWageMap: Record<string, number> = {
      Boss: 18000,
      Underboss: 14500,
      Consigliere: 13500,
      Caporegime: 11500,
      Soldier: 8500,
      Associate: 6500,
      Civilian: 5500,
    };
    return {
      employerType: 'organization',
      employerId: npc.organizationId,
      propertyId: npc.workPropertyId,
      title: npc.occupation,
      dailyWageCents: rankWageMap[npc.rank] ?? 7000,
      daysEmployed: 20,
      missedPaydays: 0,
      unemployedDays: 0,
    };
  }

  // 4. Civic, legal, law-enforcement, guard, or general salaried neighborhood worker
  const civicWage =
    npc.roleCategory === 'judge' || npc.roleCategory === 'lawyer'
      ? 14500
      : npc.roleCategory === 'detective' || npc.roleCategory === 'federal_agent'
        ? 10500
        : npc.roleCategory === 'guard' || npc.roleCategory === 'police'
          ? 8200
          : npc.roleCategory === 'broker'
            ? 8800
            : 6400;

  return {
    employerType: 'civic',
    employerId: workProp?.id ?? 'chicago_civic_labor',
    propertyId: npc.workPropertyId,
    title: npc.occupation,
    dailyWageCents: civicWage,
    daysEmployed: 12,
    missedPaydays: 0,
    unemployedDays: 0,
  };
}

function buildGoalForType(
  state: WorldState,
  npc: NPC,
  type: NPCGoalType,
  priority: number
): NPCGoal {
  const day = state.day;
  const seq = (npc.goals?.length ?? 0) + (npc.goalsCompletedCount ?? 0) + (npc.goalsFailedCount ?? 0) + 1;
  const id = `goal_${npc.id}_${type}_${day}_${seq}`;

  switch (type) {
    case 'secure_employment':
      return {
        id,
        type,
        label: 'Secure steady paid employment',
        priority: clamp(priority, 1, 100),
        progress: 0,
        status: 'active',
        targetValue: 1,
        deadlineDay: day + 14,
        createdDay: day,
        completedDay: null,
      };
    case 'recover_hardship': {
      const target = Math.max(25000, ((npc.dailyLivingCostCents ?? 2500) + (npc.dailyRentCents ?? 2000)) * 7);
      return {
        id,
        type,
        label: `Rebuild emergency reserve to ${formatCents(target)}`,
        priority: clamp(priority, 1, 100),
        progress: clamp(Math.round((npc.cashCents / Math.max(1, target)) * 100), 0, 99),
        status: 'active',
        targetValue: target,
        deadlineDay: day + 21,
        createdDay: day,
        completedDay: null,
      };
    }
    case 'debt_repayment':
      return {
        id,
        type,
        label: 'Pay down outstanding personal debt',
        priority: clamp(priority, 1, 100),
        progress: 0,
        status: 'active',
        targetValue: Math.max(5000, npc.debtsCents),
        deadlineDay: day + 30,
        createdDay: day,
        completedDay: null,
      };
    case 'build_savings': {
      const target = ensureIntCents(
        Math.max(npc.cashCents + 35000, Math.round(npc.cashCents * 1.28))
      );
      return {
        id,
        type,
        label: `Accumulate personal savings target (${formatCents(target)})`,
        priority: clamp(priority, 1, 100),
        progress: clamp(Math.round((npc.cashCents / Math.max(1, target)) * 100), 0, 95),
        status: 'active',
        targetValue: target,
        deadlineDay: day + 35,
        createdDay: day,
        completedDay: null,
      };
    }
    case 'develop_business': {
      const owned = Object.values(state.businesses).find((b) => b.ownerId === npc.id && b.isOpen);
      const target = owned ? Math.max(owned.operatingFundsCents + 60000, 260000) : 250000;
      return {
        id,
        type,
        label: owned ? `Strengthen ${owned.name} reserves` : 'Build commercial operating capital',
        priority: clamp(priority, 1, 100),
        progress: owned
          ? clamp(Math.round((owned.operatingFundsCents / Math.max(1, target)) * 100), 0, 95)
          : 0,
        status: 'active',
        targetValue: target,
        deadlineDay: day + 40,
        createdDay: day,
        completedDay: null,
        relatedEntityId: owned?.id ?? null,
      };
    }
    case 'improve_skill': {
      const current = npc.skillLevel ?? 35;
      const target = Math.min(98, current + 8);
      return {
        id,
        type,
        label: 'Sharpen professional craft & trade skills',
        priority: clamp(priority, 1, 100),
        progress: 0,
        status: 'active',
        targetValue: target,
        deadlineDay: day + 28,
        createdDay: day,
        completedDay: null,
      };
    }
    case 'purchase_asset': {
      const targetAsset = (npc.assetValueCents ?? 0) + 45000;
      return {
        id,
        type,
        label: 'Acquire practical trade equipment or household asset',
        priority: clamp(priority, 1, 100),
        progress: clamp(Math.round((npc.cashCents / 90000) * 100), 0, 95),
        status: 'active',
        targetValue: targetAsset,
        deadlineDay: day + 45,
        createdDay: day,
        completedDay: null,
      };
    }
    case 'org_responsibility': {
      const org = npc.organizationId ? state.organizations[npc.organizationId] : null;
      return {
        id,
        type,
        label: org ? `Fulfill standing obligations to ${org.shortName}` : 'Maintain organization standing',
        priority: clamp(priority, 1, 100),
        progress: 15,
        status: 'active',
        targetValue: 100,
        deadlineDay: day + 21,
        createdDay: day,
        completedDay: null,
        relatedEntityId: npc.organizationId,
      };
    }
    case 'maintain_housing':
      return {
        id,
        type,
        label: 'Keep rent & household bills current',
        priority: clamp(priority, 1, 100),
        progress: 25,
        status: 'active',
        targetValue: 14,
        deadlineDay: day + 20,
        createdDay: day,
        completedDay: null,
      };
    case 'maintain_reputation':
    default:
      return {
        id,
        type: 'maintain_reputation',
        label: 'Protect neighborhood standing and reliability',
        priority: clamp(priority, 1, 100),
        progress: 20,
        status: 'active',
        targetValue: 100,
        deadlineDay: day + 30,
        createdDay: day,
        completedDay: null,
      };
  }
}

/**
 * Idempotently initializes or backfills all Alpha 0.2.0 NPC intelligence fields
 * on a single NPC (safe for both fresh worlds and migrated v1/v2/v3 saves).
 */
export function ensureNpcIntelligenceState(state: WorldState, npc: NPC): void {
  if (!npc.detailTier) {
    npc.detailTier = determineNpcDetailTier(npc);
  }

  const hood = state.neighborhoods[npc.neighborhoodId];
  const hoodRent = hood?.rentLevelCents ?? 4200;

  if (typeof npc.dailyLivingCostCents !== 'number') {
    const baseLiving =
      npc.status === 'imprisoned' || npc.roleCategory === 'inmate'
        ? 0
        : npc.roleCategory === 'business_owner' || npc.rank === 'Boss' || npc.rank === 'Underboss'
          ? 3800
          : npc.roleCategory === 'lawyer' || npc.roleCategory === 'judge'
            ? 3600
            : npc.roleCategory === 'broker' || npc.rank === 'Caporegime'
              ? 3100
              : 2200;
    npc.dailyLivingCostCents = baseLiving;
  }

  if (typeof npc.dailyRentCents !== 'number') {
    const ownsProperty = Object.values(state.properties).some((p) => p.ownerId === npc.id);
    if (npc.status === 'imprisoned' || npc.roleCategory === 'inmate') {
      npc.dailyRentCents = 0;
    } else if (ownsProperty) {
      npc.dailyRentCents = Math.round(hoodRent * 0.22); // municipal property upkeep/carry
    } else {
      npc.dailyRentCents = Math.round(hoodRent * 0.62);
    }
  }

  if (!npc.housingStatus) {
    const weeklyRunway = ((npc.dailyLivingCostCents ?? 2200) + (npc.dailyRentCents ?? 2500)) * 7;
    npc.housingStatus =
      npc.cashCents >= weeklyRunway * 2
        ? 'housed'
        : npc.cashCents >= weeklyRunway
          ? 'struggling'
          : 'precarious';
  }

  if (typeof npc.storageCapacity !== 'number') {
    npc.storageCapacity =
      npc.roleCategory === 'broker'
        ? 18
        : npc.roleCategory === 'business_owner'
          ? 16
          : npc.organizationId
            ? 12
            : 8;
  }

  if (!Array.isArray(npc.inventory)) {
    npc.inventory = [];
  }

  if (typeof npc.assetValueCents !== 'number') {
    npc.assetValueCents =
      npc.roleCategory === 'business_owner' || npc.rank === 'Boss'
        ? 95000
        : npc.roleCategory === 'lawyer' || npc.roleCategory === 'broker'
          ? 55000
          : 20000;
  }

  if (typeof npc.skillLevel !== 'number') {
    npc.skillLevel = clamp(
      Math.round(28 + npc.personality.intelligence * 0.35 + npc.personality.discipline * 0.2),
      20,
      88
    );
  }

  if (!npc.employment) {
    npc.employment = computeInitialEmployment(state, npc);
  }

  if (!npc.adaptivePrefs) {
    npc.adaptivePrefs = {
      commerceConfidence: 0,
      careerConfidence: 0,
      riskAppetiteBias: 0,
      creditCaution: 0,
      stabilityPriorityBias: 0,
      preferredCommodities: {},
      lastUpdatedDay: state.day,
    };
  }

  if (!Array.isArray(npc.recentActions)) {
    npc.recentActions = [];
  }

  if (!Array.isArray(npc.decisionHistory)) {
    npc.decisionHistory = [];
  }

  if (typeof npc.goalsCompletedCount !== 'number') npc.goalsCompletedCount = 0;
  if (typeof npc.goalsFailedCount !== 'number') npc.goalsFailedCount = 0;

  if (!npc.needs) {
    const dailyBurden = Math.max(1000, (npc.dailyLivingCostCents ?? 2200) + (npc.dailyRentCents ?? 2400));
    const runwayDays = npc.cashCents / dailyBurden;
    npc.needs = {
      financialSecurity: clamp(Math.round(runwayDays * 3.5 - npc.debtsCents / 4000), 10, 95),
      rest: 76,
      health: 84,
      socialBelonging: clamp(Math.round(45 + npc.personality.sociability * 0.4), 25, 90),
      stability: npc.employment.employerType === 'unemployed' ? 32 : 70,
      advancement: clamp(Math.round(75 - npc.personality.ambition * 0.4), 20, 85),
      familyObligation: npc.organizationId ? 65 : 80,
      reputation: clamp(Math.round(50 + npc.personality.pride * 0.3), 30, 88),
      independence: clamp(Math.round(55 + (npc.cashCents > 100000 ? 15 : -10)), 25, 90),
    };
  }

  // Ensure every existing goal has full Alpha 0.2.0 lifecycle fields
  if (!Array.isArray(npc.goals)) {
    npc.goals = [];
  }
  for (const g of npc.goals) {
    if (!g.status) g.status = 'active';
    if (typeof g.createdDay !== 'number') g.createdDay = state.day;
    if (typeof g.deadlineDay !== 'number') g.deadlineDay = state.day + 30;
    if (g.completedDay === undefined) g.completedDay = null;
  }

  // Seed active goals if NPC currently has fewer than 2 active goals
  const activeCount = npc.goals.filter((g) => g.status === 'active').length;
  if (activeCount < 2 && npc.status === 'active') {
    const existingTypes = new Set(npc.goals.filter((g) => g.status === 'active').map((g) => g.type));
    const candidates: { type: NPCGoalType; priority: number }[] = [];

    if (npc.employment.employerType === 'unemployed') {
      candidates.push({ type: 'secure_employment', priority: 92 });
    }
    if (npc.debtsCents > 0) {
      candidates.push({ type: 'debt_repayment', priority: 84 });
    }
    if (npc.employment.employerType === 'self_employed') {
      candidates.push({ type: 'develop_business', priority: 78 });
    }
    if (npc.organizationId) {
      candidates.push({ type: 'org_responsibility', priority: 70 + Math.round(npc.personality.loyalty * 0.2) });
    }
    candidates.push({
      type: 'build_savings',
      priority: 62 + Math.round((npc.personality.caution + npc.personality.greed) * 0.15),
    });
    candidates.push({
      type: 'improve_skill',
      priority: 52 + Math.round((npc.personality.ambition + npc.personality.intelligence) * 0.18),
    });
    candidates.push({
      type: 'maintain_housing',
      priority: 58 + Math.round(npc.personality.caution * 0.2),
    });

    candidates.sort((a, b) => b.priority - a.priority);
    let currentActive = activeCount;
    for (const c of candidates) {
      if (currentActive >= 2) break;
      if (existingTypes.has(c.type)) continue;
      npc.goals.push(buildGoalForType(state, npc, c.type, c.priority));
      existingTypes.add(c.type);
      currentActive += 1;
    }
  }

  if (!npc.schedule) {
    npc.schedule = buildDailyNpcSchedule(state, npc, npc.employment.employerType === 'unemployed' ? 'seek_employment' : 'work');
  }
}

export function ensureAllNpcIntelligence(state: WorldState): void {
  ensureNpcMetrics(state);
  for (const npc of Object.values(state.npcs)) {
    ensureNpcIntelligenceState(state, npc);
  }
  if (!state.abstractDistrictPopulations) {
    state.abstractDistrictPopulations = {};
    updateAbstractDistrictPopulations(state);
  }
}

/**
 * Updates NPC internal needs from real financial, employment, housing, and org circumstances.
 */
export function updateNpcNeeds(state: WorldState, npc: NPC): void {
  ensureNpcIntelligenceState(state, npc);
  const needs = npc.needs!;
  const dailyObligation = Math.max(
    1000,
    (npc.dailyLivingCostCents ?? 2200) + (npc.dailyRentCents ?? 2400)
  );
  const runwayDays = npc.cashCents / dailyObligation;
  const debtRatio = npc.debtsCents / Math.max(10000, npc.cashCents + 10000);

  // Financial security reflects real cash runway & debt pressure (responds rapidly to acute cash crisis)
  const targetFinSec = clamp(
    Math.round(Math.min(100, runwayDays * 3.8) - debtRatio * 35),
    2,
    98
  );
  const weightOld = targetFinSec < needs.financialSecurity - 20 ? 0.25 : 0.55;
  const smoothedFinSec = Math.round(needs.financialSecurity * weightOld + targetFinSec * (1 - weightOld));
  needs.financialSecurity = clamp(
    runwayDays < 1.5 ? Math.min(smoothedFinSec, 26) : smoothedFinSec,
    0,
    100
  );

  // Housing status derived directly from financial reality
  if (npc.cashCents < dailyObligation * 2 || npc.debtsCents > dailyObligation * 10) {
    npc.housingStatus = 'precarious';
  } else if (npc.cashCents < dailyObligation * 6 || npc.debtsCents > dailyObligation * 4) {
    npc.housingStatus = 'struggling';
  } else {
    npc.housingStatus = 'housed';
  }

  // Stability reacts to employment, housing, and debt
  let stabilityDelta = 0;
  if (npc.employment?.employerType === 'unemployed') stabilityDelta -= 7;
  else if ((npc.employment?.missedPaydays ?? 0) > 0) stabilityDelta -= 5;
  else stabilityDelta += 2;
  if (npc.housingStatus === 'precarious') stabilityDelta -= 8;
  else if (npc.housingStatus === 'struggling') stabilityDelta -= 3;
  else stabilityDelta += 2;
  needs.stability = clamp(needs.stability + stabilityDelta, 5, 100);

  // Natural daily fatigue/rest & social drift
  const workStrain = npc.employment?.employerType === 'unemployed' ? 2 : 5;
  needs.rest = clamp(needs.rest - workStrain + (npc.housingStatus === 'housed' ? 3 : 0), 10, 100);
  needs.health = clamp(
    needs.health + (needs.rest < 28 ? -4 : needs.rest > 60 ? 2 : 0) + (npc.housingStatus === 'precarious' ? -2 : 0),
    15,
    100
  );
  needs.socialBelonging = clamp(
    needs.socialBelonging - (npc.personality.sociability > 60 ? 3 : 1),
    10,
    100
  );

  // Ambition creates gentle hunger for advancement
  needs.advancement = clamp(
    needs.advancement - (npc.personality.ambition > 65 ? 3 : 1),
    10,
    100
  );

  // Organization loyalty obligation drift
  if (npc.organizationId) {
    needs.familyObligation = clamp(
      needs.familyObligation - (npc.personality.loyalty > 60 ? 3 : 2),
      10,
      100
    );
  }

  // Independence reflects freedom from debt and self-sufficiency
  needs.independence = clamp(
    Math.round(needs.financialSecurity * 0.6 + (npc.debtsCents === 0 ? 30 : 8)),
    5,
    100
  );
}

/**
 * Evaluates active goals against real state, completes/fails/abandons expired or invalid goals,
 * and replaces them with context-appropriate active goals.
 */
export function evaluateAndManageNpcGoals(state: WorldState, npc: NPC): void {
  ensureNpcIntelligenceState(state, npc);
  const metrics = ensureNpcMetrics(state);
  const needs = npc.needs!;
  const prefs = npc.adaptivePrefs!;

  for (const goal of npc.goals) {
    if (goal.status !== 'active') continue;

    // 1. Check whether goal target entity became invalid (e.g., business permanently closed)
    if (goal.type === 'develop_business' && goal.relatedEntityId) {
      const biz = state.businesses[goal.relatedEntityId];
      if (!biz || !biz.isOpen || biz.ownerId !== npc.id) {
        goal.status = 'abandoned';
        metrics.totalGoalsAbandoned += 1;
        prefs.stabilityPriorityBias = clamp(prefs.stabilityPriorityBias + 3, -25, 25);
        continue;
      }
    }

    // 2. Compute real progress & completion conditions
    let completed = false;
    switch (goal.type) {
      case 'secure_employment': {
        if (npc.employment && npc.employment.employerType !== 'unemployed') {
          goal.progress = 100;
          completed = true;
        }
        break;
      }
      case 'recover_hardship': {
        const target = goal.targetValue ?? 30000;
        goal.progress = clamp(Math.round((npc.cashCents / Math.max(1, target)) * 100), 0, 100);
        if (npc.cashCents >= target && npc.housingStatus !== 'precarious') {
          completed = true;
        }
        break;
      }
      case 'debt_repayment': {
        const initialDebt = Math.max(1, goal.targetValue ?? 10000);
        if (npc.debtsCents <= 0) {
          goal.progress = 100;
          completed = true;
        } else {
          goal.progress = clamp(Math.round(((initialDebt - npc.debtsCents) / initialDebt) * 100), 0, 99);
        }
        break;
      }
      case 'build_savings': {
        const target = Math.max(1, goal.targetValue ?? 100000);
        goal.progress = clamp(Math.round((npc.cashCents / target) * 100), 0, 100);
        if (npc.cashCents >= target) {
          completed = true;
        }
        break;
      }
      case 'develop_business': {
        const biz = goal.relatedEntityId ? state.businesses[goal.relatedEntityId] : null;
        if (biz && biz.isOpen) {
          const target = Math.max(1, goal.targetValue ?? 250000);
          goal.progress = clamp(Math.round((biz.operatingFundsCents / target) * 100), 0, 100);
          if (biz.operatingFundsCents >= target) {
            completed = true;
          }
        }
        break;
      }
      case 'improve_skill': {
        const target = goal.targetValue ?? 60;
        const cur = npc.skillLevel ?? 35;
        if (cur >= target) {
          goal.progress = 100;
          completed = true;
        } else {
          goal.progress = clamp(Math.round((cur / Math.max(1, target)) * 100), 0, 99);
        }
        break;
      }
      case 'purchase_asset': {
        const targetAsset = goal.targetValue ?? 50000;
        if ((npc.assetValueCents ?? 0) >= targetAsset) {
          goal.progress = 100;
          completed = true;
        } else {
          goal.progress = clamp(Math.round((npc.cashCents / Math.max(1, 90000)) * 90), 0, 95);
        }
        break;
      }
      case 'maintain_housing': {
        if (npc.housingStatus === 'housed') {
          goal.progress = clamp(goal.progress + 8, 0, 100);
          if (goal.progress >= 100) completed = true;
        } else {
          goal.progress = Math.max(0, goal.progress - 12);
        }
        break;
      }
      case 'org_responsibility':
      case 'family_loyalty':
      case 'maintain_reputation':
      case 'financial_security':
      case 'career_advancement':
      case 'business_expansion':
      case 'personal_safety':
      case 'law_enforcement':
      case 'revenge': {
        if (goal.progress >= 100) {
          completed = true;
        }
        break;
      }
    }

    if (completed) {
      goal.status = 'completed';
      goal.completedDay = state.day;
      npc.goalsCompletedCount = (npc.goalsCompletedCount ?? 0) + 1;
      metrics.totalGoalsCompleted += 1;
      needs.advancement = clamp(needs.advancement + 18, 0, 100);
      needs.reputation = clamp(needs.reputation + 8, 0, 100);
      prefs.careerConfidence = clamp(prefs.careerConfidence + 2, -30, 30);
      continue;
    }

    // 3. Check deadline expiration -> failed goal triggers adaptive adjustment
    if (typeof goal.deadlineDay === 'number' && state.day > goal.deadlineDay) {
      goal.status = 'failed';
      npc.goalsFailedCount = (npc.goalsFailedCount ?? 0) + 1;
      metrics.totalGoalsFailed += 1;
      if (goal.type === 'build_savings' || goal.type === 'purchase_asset') {
        prefs.riskAppetiteBias = clamp(prefs.riskAppetiteBias - 2, -25, 25);
        prefs.stabilityPriorityBias = clamp(prefs.stabilityPriorityBias + 2, -25, 25);
      } else if (goal.type === 'secure_employment') {
        prefs.careerConfidence = clamp(prefs.careerConfidence - 3, -30, 30);
      }
    }
  }

  // 4. Re-prioritize & ensure 2..3 active context-driven goals
  const activeGoals = npc.goals.filter((g) => g.status === 'active');
  const activeTypes = new Set(activeGoals.map((g) => g.type));

  const desired: { type: NPCGoalType; priority: number }[] = [];
  if (npc.employment?.employerType === 'unemployed') {
    desired.push({ type: 'secure_employment', priority: 96 });
  }
  if (npc.housingStatus === 'precarious' || needs.financialSecurity < 30) {
    desired.push({ type: 'recover_hardship', priority: 94 });
  }
  if (npc.debtsCents > 0) {
    desired.push({
      type: 'debt_repayment',
      priority: 82 + Math.min(15, Math.round(npc.debtsCents / 15000)),
    });
  }
  const ownedOpenBiz = Object.values(state.businesses).find(
    (b) => b.ownerId === npc.id && b.isOpen
  );
  if (ownedOpenBiz) {
    desired.push({
      type: 'develop_business',
      priority: 74 + Math.round(npc.personality.ambition * 0.2),
    });
  }
  if (npc.organizationId) {
    desired.push({
      type: 'org_responsibility',
      priority: 64 + Math.round(npc.personality.loyalty * 0.25),
    });
  }
  desired.push({
    type: 'build_savings',
    priority: 60 + Math.round((npc.personality.caution + npc.personality.greed) * 0.16) + Math.round(prefs.stabilityPriorityBias * 0.3),
  });
  if ((npc.skillLevel ?? 35) < 88) {
    desired.push({
      type: 'improve_skill',
      priority: 54 + Math.round((npc.personality.ambition + npc.personality.intelligence) * 0.18),
    });
  }
  if ((npc.storageCapacity ?? 10) < 28 && npc.cashCents > 75000 && npc.debtsCents === 0) {
    desired.push({
      type: 'purchase_asset',
      priority: 58 + Math.round((npc.personality.pride + npc.personality.ambition) * 0.16),
    });
  }
  desired.push({
    type: 'maintain_housing',
    priority: 55 + (npc.housingStatus === 'struggling' ? 25 : 0),
  });
  desired.push({
    type: 'maintain_reputation',
    priority: 48 + Math.round(npc.personality.pride * 0.2),
  });

  desired.sort((a, b) => b.priority - a.priority);
  let activeCount = activeGoals.length;
  for (const cand of desired) {
    if (activeCount >= MAX_NPC_ACTIVE_GOALS) break;
    if (activeTypes.has(cand.type)) continue;
    // Give completed objectives a cooldown unless the need is urgent.
    if (!['secure_employment','recover_hardship','debt_repayment'].includes(cand.type) && npc.goals.some(g => g.type === cand.type &&
        g.completedDay != null && state.day - g.completedDay < 14)) continue;
    npc.goals.push(buildGoalForType(state, npc, cand.type, cand.priority));
    activeTypes.add(cand.type);
    activeCount += 1;
  }

  // Keep stored goals bounded (active first + recent completed/failed)
  if (npc.goals.length > MAX_NPC_GOALS_STORED) {
    const actives = npc.goals.filter((g) => g.status === 'active');
    const history = npc.goals
      .filter((g) => g.status !== 'active')
      .slice(-(MAX_NPC_GOALS_STORED - actives.length));
    npc.goals = [...actives, ...history];
  }
}

/**
 * Builds an abstract 24-hour daily schedule matching employment, obligations, and chosen action.
 */
export function buildDailyNpcSchedule(
  state: WorldState,
  npc: NPC,
  primaryAction: string
): NPCSchedule {
  const hoodId = npc.neighborhoodId;
  const workPropId = npc.employment?.propertyId ?? npc.workPropertyId ?? null;
  const workPropName = workPropId ? state.properties[workPropId]?.name ?? 'workplace' : 'district';
  const hoodName = state.neighborhoods[hoodId]?.name ?? 'Chicago';

  const blocks: NPCScheduleBlock[] = [];
  let hoursAllocated = 0;

  const pushBlock = (
    activity: NPCScheduleActivity,
    hours: number,
    locationPropertyId: string | null,
    label: string
  ) => {
    const h = Math.min(hours, Math.max(0, 24 - hoursAllocated));
    if (h <= 0) return;
    blocks.push({ activity, hours: h, locationPropertyId, neighborhoodId: hoodId, label });
    hoursAllocated += h;
  };

  // Sleep block
  pushBlock('sleeping', (npc.needs?.rest ?? 70) < 35 ? 9 : 7, null, `Resting at residence in ${hoodName}`);

  // Work block if employed
  if (npc.employment && npc.employment.employerType !== 'unemployed') {
    pushBlock('working', 8, workPropId, `${npc.employment.title} at ${workPropName}`);
  } else {
    pushBlock('pursuing_goal', 4, null, `Seeking work openings around ${hoodName}`);
  }

  // Obligations block
  pushBlock('paying_obligations', 1, null, 'Settling rent, bills & household books');

  // Primary autonomous action block
  switch (primaryAction) {
    case 'buy_commodity':
    case 'sell_commodity':
      pushBlock('shopping', 3, workPropId, `Inspecting wholesale lots in ${hoodName}`);
      break;
    case 'business_management':
      pushBlock('managing_assets', 3, workPropId, `Reviewing commercial ledger at ${workPropName}`);
      break;
    case 'org_obligation':
      pushBlock('meeting', 3, workPropId, `Attending private sit-down in ${hoodName}`);
      break;
    case 'seek_employment':
      pushBlock('traveling', 3, null, `Visiting storefronts & hiring desks across Chicago`);
      break;
    case 'improve_skill':
      pushBlock('pursuing_goal', 3, workPropId, `Studying trade craft & commercial records`);
      break;
    case 'repay_debt':
      pushBlock('paying_obligations', 2, null, `Meeting creditor to pay down obligations`);
      break;
    case 'purchase_asset':
      pushBlock('managing_assets', 2, null, `Closing personal asset acquisition`);
      break;
    case 'recover_hardship':
      pushBlock('working', 3, null, `Taking day-labor shift & cutting household costs`);
      break;
    default:
      pushBlock('socializing', 2, null, `Keeping up with neighbors in ${hoodName}`);
      break;
  }

  // Fill remainder with rest / social
  if (hoursAllocated < 24) {
    pushBlock('resting', 24 - hoursAllocated, null, `Evening downtime in ${hoodName}`);
  }

  // Select current block based on world clock hour
  let cursor = 0;
  let current = blocks[0];
  for (const b of blocks) {
    if (state.hour >= cursor && state.hour < cursor + b.hours) {
      current = b;
      break;
    }
    cursor += b.hours;
  }

  return {
    day: state.day,
    totalHoursBudget: 24,
    hoursAllocated,
    currentActivity: current?.activity ?? 'resting',
    currentLabel: current?.label ?? `Active in ${hoodName}`,
    blocks,
  };
}

/**
 * Pays funded daily living expenses, rent, and non-business employment wages/stipends.
 * Business employees receive wages from their employer business inside `processDailyBusinesses`.
 * Strictly routed through `executeTransfer` — zero arbitrary money creation!
 */
export function processNpcDailyFinancesAndEmployment(
  state: WorldState,
  npc: NPC,
  rng: SeededRNG
): void {
  ensureNpcIntelligenceState(state, npc);
  const metrics = ensureNpcMetrics(state);
  const emp = npc.employment!;

  // 1. Verify employment continuity
  if (emp.employerType === 'business' && emp.employerId) {
    const biz = state.businesses[emp.employerId];
    if (!biz || !biz.isOpen) {
      emp.employerType = 'unemployed';
      emp.employerId = null;
      emp.propertyId = null;
      emp.dailyWageCents = 0;
      emp.daysEmployed = 0;
      emp.unemployedDays = 1;
      metrics.totalEmploymentChanges += 1;
      npc.adaptivePrefs!.careerConfidence = clamp(npc.adaptivePrefs!.careerConfidence - 4, -30, 30);
    } else if (emp.missedPaydays >= 3) {
      // Leave chronically insolvent employer
      emp.employerType = 'unemployed';
      emp.employerId = null;
      emp.propertyId = null;
      emp.dailyWageCents = 0;
      emp.daysEmployed = 0;
      emp.missedPaydays = 0;
      emp.unemployedDays = 1;
      metrics.totalEmploymentChanges += 1;
      npc.adaptivePrefs!.careerConfidence = clamp(npc.adaptivePrefs!.careerConfidence - 3, -30, 30);
    }
  } else if (emp.employerType === 'self_employed' && emp.employerId) {
    const biz = state.businesses[emp.employerId];
    if (!biz || !biz.isOpen || biz.ownerId !== npc.id) {
      emp.employerType = 'unemployed';
      emp.employerId = null;
      emp.propertyId = null;
      emp.dailyWageCents = 0;
      emp.unemployedDays = 1;
      metrics.totalEmploymentChanges += 1;
    }
  } else if (emp.employerType === 'unemployed') {
    emp.unemployedDays += 1;
  }

  // 2. Funded wages for civic/salaried roles & organization stipends
  if (emp.employerType === 'civic' && emp.dailyWageCents > 0) {
    const skillMult = 0.92 + ((npc.skillLevel ?? 35) / 100) * 0.25;
    const wage = ensureIntCents(emp.dailyWageCents * skillMult);
    const tx = executeTransfer(state, {
      sourceAccount: 'external_labor_market',
      destinationAccount: `npc:${npc.id}`,
      amountCents: wage,
      category: 'npc_income',
      associatedEntityId: npc.id,
      associatedEntityName: `${npc.firstName} ${npc.lastName}`,
      description: `Funded daily salary (${emp.title})`,
      recordInPlayerLedger: false,
    });
    if (tx.ok) {
      emp.daysEmployed += 1;
      metrics.totalWagesPaidCents += wage;
    }
  } else if (emp.employerType === 'organization' && emp.employerId && emp.dailyWageCents > 0) {
    const org = state.organizations[emp.employerId];
    if (org && org.treasuryCents >= emp.dailyWageCents + 150000) {
      const tx = executeTransfer(state, {
        sourceAccount: `org:${org.id}`,
        destinationAccount: `npc:${npc.id}`,
        amountCents: emp.dailyWageCents,
        category: 'npc_income',
        associatedEntityId: org.id,
        associatedEntityName: org.name,
        description: `Funded organization stipend to ${npc.firstName} ${npc.lastName}`,
        recordInPlayerLedger: false,
      });
      if (tx.ok) {
        emp.daysEmployed += 1;
        emp.missedPaydays = 0;
        metrics.totalWagesPaidCents += emp.dailyWageCents;
      }
    } else {
      emp.missedPaydays += 1;
    }
  }

  // 3. Real daily living expenses (strictly conserved outflow to external_consumer_sector)
  const livingDue = ensureIntCents(npc.dailyLivingCostCents ?? 2200);
  if (livingDue > 0) {
    const payLiving = Math.min(Math.max(0, npc.cashCents), livingDue);
    if (payLiving > 0) {
      const tx = executeTransfer(state, {
        sourceAccount: `npc:${npc.id}`,
        destinationAccount: 'external_consumer_sector',
        amountCents: payLiving,
        category: 'bills',
        associatedEntityId: npc.id,
        associatedEntityName: `${npc.firstName} ${npc.lastName}`,
        description: `${npc.firstName} ${npc.lastName} daily household living costs`,
        recordInPlayerLedger: false,
      });
      if (tx.ok) {
        metrics.totalLivingPaidCents += payLiving;
      }
    }
    const livingShortfall = livingDue - payLiving;
    if (livingShortfall > 0) {
      npc.debtsCents = ensureIntCents(npc.debtsCents + livingShortfall);
      metrics.totalHardshipEpisodes += 1;
    }
  }

  // 4. Real daily rent / housing carry (paid to external_landlords or neighborhood org)
  const rentDue = ensureIntCents(npc.dailyRentCents ?? 2400);
  if (rentDue > 0) {
    const payRent = Math.min(Math.max(0, npc.cashCents), rentDue);
    if (payRent > 0) {
      const tx = executeTransfer(state, {
        sourceAccount: `npc:${npc.id}`,
        destinationAccount: 'external_landlords',
        amountCents: payRent,
        category: 'rent',
        associatedEntityId: npc.id,
        associatedEntityName: `${npc.firstName} ${npc.lastName}`,
        description: `${npc.firstName} ${npc.lastName} daily housing rent`,
        recordInPlayerLedger: false,
      });
      if (tx.ok) {
        metrics.totalRentPaidCents += payRent;
      }
    }
    const rentShortfall = rentDue - payRent;
    if (rentShortfall > 0) {
      npc.debtsCents = ensureIntCents(npc.debtsCents + rentShortfall);
      metrics.totalHardshipEpisodes += 1;
    }
  }

  // 5. Periodic gentle mean reversion on adaptive preferences (prevents permanent runaway bias)
  if (state.day % 14 === 0 && npc.adaptivePrefs) {
    const p = npc.adaptivePrefs;
    const decay = (v: number) => (v > 0 ? Math.max(0, v - 1) : v < 0 ? Math.min(0, v + 1) : 0);
    p.commerceConfidence = decay(p.commerceConfidence);
    p.careerConfidence = decay(p.careerConfidence);
    p.riskAppetiteBias = decay(p.riskAppetiteBias);
    p.creditCaution = decay(p.creditCaution);
    p.stabilityPriorityBias = decay(p.stabilityPriorityBias);
    for (const k of Object.keys(p.preferredCommodities) as CommodityId[]) {
      const cur = p.preferredCommodities[k] ?? 0;
      const next = decay(cur);
      if (next === 0) delete p.preferredCommodities[k];
      else p.preferredCommodities[k] = next;
    }
    p.lastUpdatedDay = state.day;
  }

  // Minor organic debt interest on unpaid NPC arrears once a week
  if (state.day % 7 === 0 && npc.debtsCents > 0 && rng.chance(0.5)) {
    npc.debtsCents = ensureIntCents(Math.round(npc.debtsCents * 1.02));
  }
}

function recordNpcDecision(
  state: WorldState,
  npc: NPC,
  entry: NPCDecisionRecord
): void {
  if (!npc.decisionHistory) npc.decisionHistory = [];
  npc.decisionHistory.unshift(entry);
  if (npc.decisionHistory.length > MAX_NPC_DECISION_HISTORY) {
    npc.decisionHistory.length = MAX_NPC_DECISION_HISTORY;
  }

  if (!npc.recentActions) npc.recentActions = [];
  npc.recentActions.unshift(entry.action);
  if (npc.recentActions.length > MAX_NPC_RECENT_ACTIONS) {
    npc.recentActions.length = MAX_NPC_RECENT_ACTIONS;
  }

  npc.lastDecisionDay = state.day;
  const metrics = ensureNpcMetrics(state);
  metrics.actionCounts[entry.action] = (metrics.actionCounts[entry.action] ?? 0) + 1;
}

/**
 * Evaluates candidate autonomous actions using needs, active goals, personality,
 * adaptive preferences, and anti-repetition penalties, then executes the selected action
 * strictly within real economic limits.
 */
// A solvent business can dedicate a lead position to an experienced broker.
// Keep part of the daily envelope available for its remaining staff.
function jobOffer(state: WorldState, id: string, applicant: string): number {
  const b = state.businesses[id];
  const n = state.npcs[applicant];
  const standard = clamp(Math.round(b.dailyPayrollCents / Math.max(2,b.employeeCount)),4500,10500);
  if (n.roleCategory !== 'broker' || (n.skillLevel ?? 0) < 75 ||
      b.operatingFundsCents < 10 * (b.dailyPayrollCents + b.dailyRentCents)) return standard;
  return Math.max(standard, Math.min(10500, Math.floor(b.dailyPayrollCents * 0.74)));
}

function hasPayrollOpening(state: WorldState, id: string, applicant: string): boolean {
  const b = state.businesses[id];
  const hired = Object.values(state.npcs).filter(n => n.id !== applicant && n.status === 'active' &&
    n.employment?.employerType === 'business' && n.employment.employerId === id);
  const committed = hired.reduce((sum,n) => sum + n.employment!.dailyWageCents, 0);
  const offer = jobOffer(state,id,applicant);
  return hired.length < b.employeeCount && committed + offer <= b.dailyPayrollCents;
}

export function runSingleNpcAutonomousDecision(
  state: WorldState,
  npc: NPC,
  rng: SeededRNG
): { action: string; familyDevelopment: boolean } {
  ensureNpcIntelligenceState(state, npc);
  const metrics = ensureNpcMetrics(state);
  const needs = npc.needs!;
  const prefs = npc.adaptivePrefs!;
  const emp = npc.employment!;
  const inv = npc.inventory!;
  const recent = npc.recentActions ?? [];
  const activeGoals = npc.goals.filter((g) => g.status === 'active');

  const hasGoal = (type: NPCGoalType): NPCGoal | undefined =>
    activeGoals.find((g) => g.type === type);

  const repetitionPenalty = (action: string): number => {
    let count = 0;
    for (let i = 0; i < Math.min(4, recent.length); i++) {
      if (recent[i] === action) count += 1;
    }
    return count * 14;
  };

  const dailyBurden = Math.max(
    1000,
    (npc.dailyLivingCostCents ?? 2200) + (npc.dailyRentCents ?? 2400)
  );
  const safetyReserveCents = ensureIntCents(
    dailyBurden * (5 + Math.round((npc.personality.caution + prefs.creditCaution) / 20))
  );

  const ownedOpenBiz = Object.values(state.businesses).find(
    (b) => b.ownerId === npc.id && b.isOpen
  );

  // Check commerce sell opportunities from held NPC inventory
  let bestSellLot: { commodityId: CommodityId; qty: number; bidCents: number; profitPerUnit: number } | null = null;
  for (const lot of inv) {
    if (lot.quantity <= 0) continue;
    const comm = state.market[lot.commodityId];
    if (!comm) continue;
    const bidCents = getMarketBuyQuoteCents(state, comm.id);
    const maxBudgetQty = bidCents > 0 ? Math.floor((comm.purchasingBudgetCents ?? 0) / bidCents) : 0;
    const maxCapRoom = Math.max(0, (comm.storageCapacity ?? 240) - comm.availableSupply);
    const sellableQty = Math.min(lot.quantity, maxBudgetQty, maxCapRoom);
    if (sellableQty <= 0) continue;
    const profitPerUnit = bidCents - lot.avgCostCents;
    lot.acquiredDay ??= state.day;
    const holdingLimit = 25 + Math.round(npc.personality.caution / 3);
    const willingToSell =
      state.day - lot.acquiredDay >= holdingLimit ||
      profitPerUnit > 0 ||
      npc.housingStatus === 'precarious' ||
      needs.financialSecurity < 35 ||
      bidCents >= Math.round(lot.avgCostCents * 0.96);
    if (willingToSell && (!bestSellLot || profitPerUnit > bestSellLot.profitPerUnit)) {
      bestSellLot = { commodityId: comm.id, qty: sellableQty, bidCents, profitPerUnit };
    }
  }

  // Check commerce buy opportunities (respecting finite supply, storage capacity, safety reserve, and spread)
  let bestBuyCandidate: { commodityId: CommodityId; qty: number; askCents: number; score: number } | null = null;
  const freeStorage = Math.max(0, (npc.storageCapacity ?? 10) - getNpcStorageUsed(npc));
  const spendableCapital = Math.max(0, npc.cashCents - safetyReserveCents);
  if (freeStorage > 0 && spendableCapital > 3000) {
    for (const comm of Object.values(state.market)) {
      // Law-abiding civic NPCs avoid contraband
      if (
        comm.isRestricted &&
        !npc.organizationId &&
        npc.personality.honesty > 55
      ) {
        continue;
      }
      if (comm.availableSupply <= 0) continue;
      const askCents = getMarketSellQuoteCents(state, comm.id);
      if (askCents <= 0 || askCents > spendableCapital) continue;
      const priceRatio = comm.currentPriceCents / Math.max(1, comm.basePriceCents);
      // Attractive when priced below 1.15x base (room for future appreciation)
      if (priceRatio > 1.28) continue;
      const prefBias = prefs.preferredCommodities[comm.id] ?? 0;
      const score = (1.28 - priceRatio) * 100 + prefBias + (comm.currentDemand > comm.availableSupply ? 12 : 0);
      if (!bestBuyCandidate || score > bestBuyCandidate.score) {
        const maxQty = Math.min(
          freeStorage,
          comm.availableSupply,
          Math.floor(spendableCapital / askCents),
          npc.roleCategory === 'broker' ? 4 : 2
        );
        if (maxQty >= 1) {
          bestBuyCandidate = { commodityId: comm.id, qty: maxQty, askCents, score };
        }
      }
    }
  }

  // Score candidate actions dynamically
  const candidates: { action: string; score: number; goalId: string | null }[] = [];

  // 1. Seek employment
  if (emp.employerType === 'unemployed' || (emp.missedPaydays >= 1 && emp.employerType === 'business')) {
    const g = hasGoal('secure_employment');
    candidates.push({
      action: 'seek_employment',
      score:
        95 +
        (100 - needs.financialSecurity) * 0.4 +
        (g ? 22 : 0) +
        prefs.careerConfidence * 0.3 -
        repetitionPenalty('seek_employment') * 0.35,
      goalId: g?.id ?? null,
    });
  } else if ((emp.employerType === 'business' || npc.roleCategory === 'broker') &&
      emp.daysEmployed > 18 && (npc.personality.ambition > 55 || emp.missedPaydays > 0) &&
      Math.floor(state.day / 2) % 7 === npc.id.length % 7) {
    // Ambitious employed NPC occasionally evaluates better openings
    candidates.push({
      action: 'seek_employment',
      score: 77 + npc.personality.ambition * 0.25 + prefs.careerConfidence * 0.4 - repetitionPenalty('seek_employment'),
      goalId: hasGoal('career_advancement')?.id ?? null,
    });
  }

  // 2. Recover hardship
  if (npc.housingStatus === 'precarious' || needs.financialSecurity < 28) {
    const g = hasGoal('recover_hardship');
    candidates.push({
      action: 'recover_hardship',
      score:
        88 +
        (100 - needs.financialSecurity) * 0.45 +
        (g ? 20 : 0) -
        repetitionPenalty('recover_hardship') * 0.4,
      goalId: g?.id ?? null,
    });
  }

  // 3. Repay debt
  if (npc.debtsCents > 0 && npc.cashCents > dailyBurden * 3) {
    const g = hasGoal('debt_repayment');
    candidates.push({
      action: 'repay_debt',
      score:
        64 +
        npc.personality.honesty * 0.25 +
        npc.personality.caution * 0.25 +
        prefs.creditCaution * 0.4 +
        (g ? 24 : 0) -
        repetitionPenalty('repay_debt') * 0.5,
      goalId: g?.id ?? null,
    });
  }

  // 4. Sell held commodity inventory
  if (bestSellLot) {
    const g = hasGoal('build_savings') ?? hasGoal('recover_hardship');
    candidates.push({
      action: 'sell_commodity',
      score:
        62 +
        (bestSellLot.profitPerUnit > 0 ? 22 : 6) +
        (npc.housingStatus === 'precarious' ? 28 : 0) +
        prefs.commerceConfidence * 0.45 +
        (g ? 14 : 0) -
        repetitionPenalty('sell_commodity') * 0.5,
      goalId: g?.id ?? null,
    });
  }

  // 5. Buy commodity (autonomous wholesale trading)
  if (bestBuyCandidate) {
    const g = hasGoal('build_savings') ?? hasGoal('develop_business');
    candidates.push({
      action: 'buy_commodity',
      score:
        44 +
        bestBuyCandidate.score * 0.45 +
        npc.personality.greed * 0.25 +
        npc.personality.riskTolerance * 0.2 +
        prefs.commerceConfidence * 0.6 +
        prefs.riskAppetiteBias * 0.5 +
        (npc.roleCategory === 'broker' ? 18 : 0) +
        (g ? 12 : 0) -
        repetitionPenalty('buy_commodity'),
      goalId: g?.id ?? null,
    });
  }

  // 6. Business management (owner draw or rescue capital contribution)
  if (ownedOpenBiz) {
    const g = hasGoal('develop_business');
    const needsRescue = ownedOpenBiz.operatingFundsCents < (ownedOpenBiz.dailyPayrollCents + ownedOpenBiz.dailyRentCents) * 2 && npc.cashCents > safetyReserveCents + 20000;
    const hasSurplus = ownedOpenBiz.operatingFundsCents > 220000;
    if (needsRescue || hasSurplus) {
      candidates.push({
        action: 'business_management',
        score:
          68 +
          (needsRescue ? 22 : 10) +
          npc.personality.discipline * 0.2 +
          (g ? 18 : 0) -
          repetitionPenalty('business_management'),
        goalId: g?.id ?? null,
      });
    }
  }

  // 7. Organization obligation / tribute / stipend
  if (npc.organizationId && state.organizations[npc.organizationId]) {
    const g = hasGoal('org_responsibility');
    candidates.push({
      action: 'org_obligation',
      score:
        46 +
        npc.personality.loyalty * 0.35 +
        (100 - needs.familyObligation) * 0.35 +
        (g ? 16 : 0) -
        repetitionPenalty('org_obligation'),
      goalId: g?.id ?? null,
    });
  }

  // 8. Improve skill
  if ((npc.skillLevel ?? 35) < 92) {
    const g = hasGoal('improve_skill');
    candidates.push({
      action: 'improve_skill',
      score:
        38 +
        npc.personality.ambition * 0.25 +
        npc.personality.intelligence * 0.2 +
        (100 - needs.advancement) * 0.25 +
        (g ? 20 : 0) -
        repetitionPenalty('improve_skill'),
      goalId: g?.id ?? null,
    });
  }

  // 9. Purchase personal/trade asset
  if ((npc.storageCapacity ?? 10) < 28 && npc.cashCents >= safetyReserveCents + 45000 && npc.debtsCents === 0) {
    const g = hasGoal('purchase_asset');
    candidates.push({
      action: 'purchase_asset',
      score:
        42 +
        npc.personality.pride * 0.22 +
        npc.personality.ambition * 0.18 +
        (g ? 26 : 0) -
        repetitionPenalty('purchase_asset'),
      goalId: g?.id ?? null,
    });
  }

  // 10. Rest & socialize (always available fallback & genuine need recovery)
  candidates.push({
    action: 'rest_and_socialize',
    score:
      34 +
      (100 - needs.rest) * 0.45 +
      (100 - needs.socialBelonging) * 0.35 +
      npc.personality.sociability * 0.2 -
      repetitionPenalty('rest_and_socialize'),
    goalId: hasGoal('maintain_reputation')?.id ?? null,
  });

  // Add subtle deterministic stochastic tie-breaking so different NPCs diverge naturally
  for (const c of candidates) {
    c.score += rng.float(-7, 7);
  }
  candidates.sort((a, b) => b.score - a.score);
  const chosen = candidates[0];

  const cashBefore = npc.cashCents;
  let outcome: NPCDecisionRecord['outcome'] = 'success';
  let contextSummary = '';
  let prefDeltaSummary = 'none';
  let familyDevelopment = false;

  switch (chosen.action) {
    case 'seek_employment': {
      // Find open businesses with solvent payroll capacity (sorted by wage & neighborhood fit)
      const openBusinesses = Object.values(state.businesses)
        .filter(
          (b) =>
            b.isOpen &&
            b.ownerId !== npc.id &&
            b.id !== emp.employerId &&
            hasPayrollOpening(state, b.id, npc.id) &&
            b.operatingFundsCents >= (b.dailyPayrollCents + b.dailyRentCents) * 1.4
        )
        .sort((a, b) => {
          const scoreA = jobOffer(state,a.id,npc.id) + (a.neighborhoodId === npc.neighborhoodId ? 200 : 0);
          const scoreB = jobOffer(state,b.id,npc.id) + (b.neighborhoodId === npc.neighborhoodId ? 200 : 0);
          return scoreB - scoreA;
        });

      const currentWage = emp.employerType === 'unemployed' ? 0 : emp.dailyWageCents;
      const targetBiz = openBusinesses[0];
      if (targetBiz) {
        const offeredWage = jobOffer(state, targetBiz.id, npc.id);
        if (emp.employerType === 'unemployed' || offeredWage > currentWage + 1000 || emp.missedPaydays > 0) {
          emp.employerType = 'business';
          emp.employerId = targetBiz.id;
          emp.propertyId = targetBiz.propertyId;
          emp.title = `Staff (${targetBiz.name})`;
          emp.dailyWageCents = ensureIntCents(offeredWage);
          emp.daysEmployed = 0;
          emp.missedPaydays = 0;
          emp.unemployedDays = 0;
          npc.workPropertyId = targetBiz.propertyId;
          metrics.totalEmploymentChanges += 1;
          prefs.careerConfidence = clamp(prefs.careerConfidence + 3, -30, 30);
          contextSummary = `Hired at ${targetBiz.name} (${formatCents(offeredWage)}/day)`;
          prefDeltaSummary = 'careerConfidence+3';
          state.simulationLog.unshift({
            id: `log_${state.day}_${state.simulationLog.length + 1}`,
            day: state.day,
            timeLabel: 'Daily Tick',
            actor: `${npc.firstName} ${npc.lastName}`,
            action: `Took employment at ${targetBiz.name}`,
            rationale: `Sought reliable payroll (${formatCents(offeredWage)}/day) after evaluating local openings.`,
          });
        } else {
          outcome = 'deferred';
          contextSummary = `Checked openings; kept current position (${formatCents(currentWage)}/day)`;
        }
      } else if (emp.employerType === 'unemployed') {
        // Fallback: take civic/neighborhood general wage job if businesses are full/closed
        const civicWage = clamp(5200 + Math.round((npc.skillLevel ?? 35) * 35), 5200, 8200);
        emp.employerType = 'civic';
        emp.employerId = 'chicago_civic_labor';
        emp.propertyId = null;
        emp.title = `${state.neighborhoods[npc.neighborhoodId]?.name ?? 'Chicago'} Laborer`;
        emp.dailyWageCents = ensureIntCents(civicWage);
        emp.daysEmployed = 0;
        emp.unemployedDays = 0;
        metrics.totalEmploymentChanges += 1;
        prefs.careerConfidence = clamp(prefs.careerConfidence + 1, -30, 30);
        contextSummary = `Secured neighborhood wage labor (${formatCents(civicWage)}/day)`;
        prefDeltaSummary = 'careerConfidence+1';
      } else {
        outcome = 'failed';
        prefs.careerConfidence = clamp(prefs.careerConfidence - 2, -30, 30);
        contextSummary = 'No better solvent openings available today';
        prefDeltaSummary = 'careerConfidence-2';
      }
      break;
    }

    case 'recover_hardship': {
      // 1. If holding personal assets above minimal threshold, liquidate part to survive
      if ((npc.assetValueCents ?? 0) >= 25000 && npc.cashCents < dailyBurden * 2) {
        const liquidate = 18000;
        const tx = executeTransfer(state, {
          sourceAccount: 'external_retail_dealers',
          destinationAccount: `npc:${npc.id}`,
          amountCents: liquidate,
          category: 'possession_sale',
          associatedEntityId: npc.id,
          associatedEntityName: `${npc.firstName} ${npc.lastName}`,
          description: `${npc.firstName} ${npc.lastName} liquidated personal belongings during hardship`,
          recordInPlayerLedger: false,
        });
        if (tx.ok) {
          npc.assetValueCents = Math.max(0, (npc.assetValueCents ?? 0) - 22000);
          prefs.stabilityPriorityBias = clamp(prefs.stabilityPriorityBias + 4, -25, 25);
          prefs.riskAppetiteBias = clamp(prefs.riskAppetiteBias - 3, -25, 25);
          contextSummary = `Liquidated personal asset for ${formatCents(liquidate)} to stabilize expenses`;
          prefDeltaSummary = 'stability+4,risk-3';
          break;
        }
      }
      // 2. Otherwise take an extra funded day-labor shift & tighten spending
      const dayLaborWage = ensureIntCents(rng.int(4200, 6200));
      const tx = executeTransfer(state, {
        sourceAccount: 'external_labor_market',
        destinationAccount: `npc:${npc.id}`,
        amountCents: dayLaborWage,
        category: 'npc_income',
        associatedEntityId: npc.id,
        associatedEntityName: `${npc.firstName} ${npc.lastName}`,
        description: `${npc.firstName} ${npc.lastName} extra day-labor shift during financial strain`,
        recordInPlayerLedger: false,
      });
      if (tx.ok) {
        metrics.totalWagesPaidCents += dayLaborWage;
        needs.rest = clamp(needs.rest - 12, 10, 100);
        prefs.stabilityPriorityBias = clamp(prefs.stabilityPriorityBias + 2, -25, 25);
        contextSummary = `Worked emergency day-labor shift (+${formatCents(dayLaborWage)})`;
        prefDeltaSummary = 'stability+2';
      } else {
        outcome = 'failed';
        contextSummary = 'Could not secure day labor shift';
      }
      break;
    }

    case 'repay_debt': {
      const surplus = Math.max(0, npc.cashCents - dailyBurden * 2);
      const pay = Math.min(npc.debtsCents, Math.max(2500, Math.round(surplus * 0.45)));
      if (pay > 0 && npc.cashCents >= pay) {
        const tx = executeTransfer(state, {
          sourceAccount: `npc:${npc.id}`,
          destinationAccount: 'external_landlords',
          amountCents: pay,
          category: 'debt_repayment',
          associatedEntityId: npc.id,
          associatedEntityName: `${npc.firstName} ${npc.lastName}`,
          description: `${npc.firstName} ${npc.lastName} paid down personal debt`,
          recordInPlayerLedger: false,
        });
        if (tx.ok) {
          npc.debtsCents = Math.max(0, ensureIntCents(npc.debtsCents - pay));
          metrics.totalDebtPaidCents += pay;
          prefs.creditCaution = clamp(prefs.creditCaution + 2, -25, 25);
          contextSummary = `Repaid ${formatCents(pay)} debt (remaining ${formatCents(npc.debtsCents)})`;
          prefDeltaSummary = 'creditCaution+2';
        } else {
          outcome = 'failed';
          contextSummary = 'Insufficient funds for scheduled debt payment';
        }
      } else {
        outcome = 'deferred';
        contextSummary = 'Preserved cash runway before paying down debt';
      }
      break;
    }

    case 'sell_commodity': {
      if (bestSellLot) {
        const comm = state.market[bestSellLot.commodityId];
        const totalRevenue = ensureIntCents(bestSellLot.qty * bestSellLot.bidCents);
        const lot = inv.find((l) => l.commodityId === bestSellLot!.commodityId);
        if (
          lot &&
          lot.quantity >= bestSellLot.qty &&
          (comm.purchasingBudgetCents ?? 0) >= totalRevenue &&
          comm.availableSupply + bestSellLot.qty <= (comm.storageCapacity ?? 240)
        ) {
          const tx = executeTransfer(state, {
            sourceAccount: `market:${comm.id}`,
            destinationAccount: `npc:${npc.id}`,
            amountCents: totalRevenue,
            category: 'trade_sale',
            associatedEntityId: comm.id,
            associatedEntityName: comm.name,
            description: `${npc.firstName} ${npc.lastName} sold ${bestSellLot.qty}x ${comm.name}`,
            recordInPlayerLedger: false,
          });
          if (tx.ok) {
            const realizedProfit = totalRevenue - ensureIntCents(bestSellLot.qty * lot.avgCostCents);
            lot.quantity -= bestSellLot.qty;
            if (lot.quantity <= 0) {
              const idx = inv.indexOf(lot);
              if (idx >= 0) inv.splice(idx, 1);
            }
            comm.availableSupply += bestSellLot.qty;
            comm.recentSupply = (comm.recentSupply ?? 0) + bestSellLot.qty;
            metrics.totalAutonomousTrades += 1;
            metrics.totalAutonomousTradeVolumeCents += totalRevenue;

            if (realizedProfit > 0) {
              prefs.commerceConfidence = clamp(prefs.commerceConfidence + 3, -30, 30);
              prefs.preferredCommodities[comm.id] = clamp(
                (prefs.preferredCommodities[comm.id] ?? 0) + 3,
                -20,
                20
              );
              prefDeltaSummary = `commerce+3,${comm.id}+3`;
            } else {
              prefs.commerceConfidence = clamp(prefs.commerceConfidence - 2, -30, 30);
              prefs.preferredCommodities[comm.id] = clamp(
                (prefs.preferredCommodities[comm.id] ?? 0) - 2,
                -20,
                20
              );
              prefDeltaSummary = `commerce-2,${comm.id}-2`;
            }
            contextSummary = `Sold ${bestSellLot.qty}x ${comm.name} for ${formatCents(totalRevenue)} (net ${formatCents(realizedProfit)})`;
            state.simulationLog.unshift({
              id: `log_${state.day}_${state.simulationLog.length + 1}`,
              day: state.day,
              timeLabel: 'Daily Tick',
              actor: `${npc.firstName} ${npc.lastName}`,
              action: `Sold ${bestSellLot.qty}x ${comm.name} (${formatCents(totalRevenue)})`,
              rationale: `Closed autonomous lot at bid ${formatCents(bestSellLot.bidCents)} (net ${formatCents(realizedProfit)}).`,
            });
          } else {
            outcome = 'failed';
            contextSummary = `Market lacked buyer budget for ${comm.name}`;
          }
        } else {
          outcome = 'failed';
          contextSummary = 'Commodity sale blocked by market budget or storage cap';
        }
      } else {
        outcome = 'deferred';
        contextSummary = 'No favorable sale quote today';
      }
      break;
    }

    case 'buy_commodity': {
      if (bestBuyCandidate) {
        const comm = state.market[bestBuyCandidate.commodityId];
        const cost = ensureIntCents(bestBuyCandidate.qty * bestBuyCandidate.askCents);
        if (comm.availableSupply >= bestBuyCandidate.qty && npc.cashCents >= cost + dailyBurden * 2) {
          const tx = executeTransfer(state, {
            sourceAccount: `npc:${npc.id}`,
            destinationAccount: `market:${comm.id}`,
            amountCents: cost,
            category: 'trade_purchase',
            associatedEntityId: comm.id,
            associatedEntityName: comm.name,
            description: `${npc.firstName} ${npc.lastName} bought ${bestBuyCandidate.qty}x ${comm.name}`,
            recordInPlayerLedger: false,
          });
          if (tx.ok) {
            comm.availableSupply = Math.max(0, comm.availableSupply - bestBuyCandidate.qty);
            comm.recentDemand = (comm.recentDemand ?? 0) + bestBuyCandidate.qty;
            const existing = inv.find((l) => l.commodityId === comm.id);
            if (existing) {
              const totalQty = existing.quantity + bestBuyCandidate.qty;
              existing.avgCostCents = Math.round(
                (existing.quantity * existing.avgCostCents + cost) / totalQty
              );
              existing.quantity = totalQty;
            } else {
              inv.push({
                commodityId: comm.id,
                quantity: bestBuyCandidate.qty,
                avgCostCents: bestBuyCandidate.askCents,
                acquiredDay: state.day,
              });
            }
            metrics.totalAutonomousTrades += 1;
            metrics.totalAutonomousTradeVolumeCents += cost;
            contextSummary = `Purchased ${bestBuyCandidate.qty}x ${comm.name} @ ${formatCents(bestBuyCandidate.askCents)}`;
            state.simulationLog.unshift({
              id: `log_${state.day}_${state.simulationLog.length + 1}`,
              day: state.day,
              timeLabel: 'Daily Tick',
              actor: `${npc.firstName} ${npc.lastName}`,
              action: `Bought ${bestBuyCandidate.qty}x ${comm.name} (${formatCents(cost)})`,
              rationale: `Funded autonomous wholesale buy within personal storage & reserve limits.`,
            });
          } else {
            outcome = 'failed';
            contextSummary = 'Transfer rejected for commodity purchase';
          }
        } else {
          comm.attemptedDemand = (comm.attemptedDemand ?? 0) + bestBuyCandidate.qty;
          outcome = 'failed';
          prefs.commerceConfidence = clamp(prefs.commerceConfidence - 1, -30, 30);
          contextSummary = `Shortage or reserve constraint blocked ${comm.name} purchase`;
          prefDeltaSummary = 'commerce-1';
        }
      } else {
        outcome = 'deferred';
        contextSummary = 'Chose not to trade under current ask quotes';
      }
      break;
    }

    case 'business_management': {
      if (ownedOpenBiz) {
        const dailyFixed = ownedOpenBiz.dailyPayrollCents + ownedOpenBiz.dailyMaintenanceCents + ownedOpenBiz.dailyRentCents;
        if (ownedOpenBiz.operatingFundsCents < dailyFixed * 2 && npc.cashCents > safetyReserveCents + 15000) {
          const inject = Math.min(45000, Math.round((npc.cashCents - safetyReserveCents) * 0.5));
          if (inject >= 5000) {
            const tx = executeTransfer(state, {
              sourceAccount: `npc:${npc.id}`,
              destinationAccount: `biz:${ownedOpenBiz.id}`,
              amountCents: inject,
              category: 'business_capital_contribution',
              associatedEntityId: ownedOpenBiz.id,
              associatedEntityName: ownedOpenBiz.name,
              description: `${npc.firstName} ${npc.lastName} injected working capital into ${ownedOpenBiz.name}`,
              recordInPlayerLedger: false,
            });
            if (tx.ok) {
              contextSummary = `Injected ${formatCents(inject)} working capital into ${ownedOpenBiz.name}`;
              prefDeltaSummary = 'stability+1';
              prefs.stabilityPriorityBias = clamp(prefs.stabilityPriorityBias + 1, -25, 25);
              break;
            }
          }
        }
        if (ownedOpenBiz.operatingFundsCents > 220000) {
          const draw = Math.min(35000, Math.round((ownedOpenBiz.operatingFundsCents - 180000) * 0.25));
          if (draw >= 2500) {
            const tx = executeTransfer(state, {
              sourceAccount: `biz:${ownedOpenBiz.id}`,
              destinationAccount: `npc:${npc.id}`,
              amountCents: draw,
              category: 'business_owner_draw',
              associatedEntityId: ownedOpenBiz.id,
              associatedEntityName: ownedOpenBiz.name,
              description: `${npc.firstName} ${npc.lastName} drew funded profit from ${ownedOpenBiz.name}`,
              recordInPlayerLedger: false,
            });
            if (tx.ok) {
              contextSummary = `Drew ${formatCents(draw)} funded dividend from ${ownedOpenBiz.name}`;
              state.simulationLog.unshift({
                id: `log_${state.day}_${state.simulationLog.length + 1}`,
                day: state.day,
                timeLabel: 'Daily Tick',
                actor: `${npc.firstName} ${npc.lastName}`,
                action: `Drew ${formatCents(draw)} profit from ${ownedOpenBiz.name}`,
                rationale: `Funded business surplus distributed to owner account.`,
              });
              break;
            }
          }
        }
        outcome = 'partial';
        contextSummary = `Audited ${ownedOpenBiz.name} operating books`;
      }
      break;
    }

    case 'org_obligation': {
      const org = npc.organizationId ? state.organizations[npc.organizationId] : null;
      if (org) {
        if (npc.cashCents > Math.max(180000, safetyReserveCents + 30000)) {
          const tribute = Math.min(
            Math.round((npc.cashCents - 150000) * rng.float(0.08, 0.14)),
            32000
          );
          if (tribute >= 2000) {
            const tx = executeTransfer(state, {
              sourceAccount: `npc:${npc.id}`,
              destinationAccount: `org:${org.id}`,
              amountCents: tribute,
              category: 'npc_tribute',
              associatedEntityId: org.id,
              associatedEntityName: org.name,
              description: `${npc.firstName} ${npc.lastName} remitted funded family tribute to ${org.shortName}`,
              recordInPlayerLedger: false,
            });
            if (tx.ok) {
              const hood = state.neighborhoods[npc.neighborhoodId];
              if (hood) {
                hood.familyInfluence[org.id] = clamp((hood.familyInfluence[org.id] ?? 20) + 1, 0, 100);
              }
              needs.familyObligation = clamp(needs.familyObligation + 25, 0, 100);
              const orgGoal = hasGoal('org_responsibility');
              if (orgGoal) orgGoal.progress = clamp(orgGoal.progress + 35, 0, 100);
              familyDevelopment = true;
              contextSummary = `Remitted ${formatCents(tribute)} tribute to ${org.shortName}`;
              state.simulationLog.unshift({
                id: `log_${state.day}_${state.simulationLog.length + 1}`,
                day: state.day,
                timeLabel: 'Daily Tick',
                actor: `${npc.firstName} ${npc.lastName}`,
                action: `Remitted ${formatCents(tribute)} tribute to ${org.shortName}`,
                rationale: `Funded from personal surplus (${formatCents(npc.cashCents)} remaining); reinforced district standing.`,
              });
              break;
            }
          }
        } else if (org.treasuryCents > 500000 && npc.cashCents < safetyReserveCents) {
          const stipend = rng.int(10000, 22000);
          const tx = executeTransfer(state, {
            sourceAccount: `org:${org.id}`,
            destinationAccount: `npc:${npc.id}`,
            amountCents: stipend,
            category: 'npc_income',
            associatedEntityId: org.id,
            associatedEntityName: org.name,
            description: `${org.shortName} paid funded operational stipend to ${npc.firstName} ${npc.lastName}`,
            recordInPlayerLedger: false,
          });
          if (tx.ok) {
            metrics.totalWagesPaidCents += stipend;
            needs.familyObligation = clamp(needs.familyObligation + 12, 0, 100);
            familyDevelopment = true;
            contextSummary = `Drew ${formatCents(stipend)} funded stipend from ${org.shortName}`;
            break;
          }
        }
        needs.familyObligation = clamp(needs.familyObligation + 14, 0, 100);
        const orgGoal = hasGoal('org_responsibility');
        if (orgGoal) orgGoal.progress = clamp(orgGoal.progress + 20, 0, 100);
        contextSummary = `Checked in with ${org.shortName} district captains`;
      }
      break;
    }

    case 'improve_skill': {
      const studyFee = npc.cashCents > safetyReserveCents + 6000 ? 3500 : 0;
      if (studyFee > 0) {
        executeTransfer(state, {
          sourceAccount: `npc:${npc.id}`,
          destinationAccount: 'external_consumer_sector',
          amountCents: studyFee,
          category: 'bills',
          associatedEntityId: npc.id,
          associatedEntityName: `${npc.firstName} ${npc.lastName}`,
          description: `${npc.firstName} ${npc.lastName} trade manuals & professional training`,
          recordInPlayerLedger: false,
        });
      }
      const gain = studyFee > 0 ? 3 : 2;
      npc.skillLevel = clamp((npc.skillLevel ?? 35) + gain, 10, 100);
      needs.advancement = clamp(needs.advancement + 14, 0, 100);
      prefs.careerConfidence = clamp(prefs.careerConfidence + 1, -30, 30);
      contextSummary = `Improved craft skill to ${npc.skillLevel}/100`;
      prefDeltaSummary = 'careerConfidence+1';
      break;
    }

    case 'purchase_asset': {
      const assetPrice = 45000;
      if (npc.cashCents >= safetyReserveCents + assetPrice) {
        const tx = executeTransfer(state, {
          sourceAccount: `npc:${npc.id}`,
          destinationAccount: 'external_retail_dealers',
          amountCents: assetPrice,
          category: 'possession_purchase',
          associatedEntityId: npc.id,
          associatedEntityName: `${npc.firstName} ${npc.lastName}`,
          description: `${npc.firstName} ${npc.lastName} purchased trade vehicle/equipment asset`,
          recordInPlayerLedger: false,
        });
        if (tx.ok) {
          npc.assetValueCents = ensureIntCents((npc.assetValueCents ?? 0) + assetPrice);
          npc.storageCapacity = Math.min(28, (npc.storageCapacity ?? 10) + 2);
          needs.reputation = clamp(needs.reputation + 10, 0, 100);
          contextSummary = `Purchased ${formatCents(assetPrice)} personal/trade asset (+2 storage)`;
          break;
        }
      }
      outcome = 'deferred';
      contextSummary = 'Deferred asset acquisition to protect cash reserve';
      break;
    }

    case 'rest_and_socialize':
    default: {
      needs.rest = clamp(needs.rest + 18, 0, 100);
      needs.health = clamp(needs.health + 6, 0, 100);
      needs.socialBelonging = clamp(needs.socialBelonging + 16, 0, 100);
      const repGoal = hasGoal('maintain_reputation');
      if (repGoal) repGoal.progress = clamp(repGoal.progress + 20, 0, 100);
      contextSummary = `Rested and maintained neighborhood ties in ${state.neighborhoods[npc.neighborhoodId]?.name ?? 'Chicago'}`;
      break;
    }
  }

  // Update daily schedule & log bounded decision record
  npc.schedule = buildDailyNpcSchedule(state, npc, chosen.action);
  recordNpcDecision(state, npc, {
    day: state.day,
    goalId: chosen.goalId,
    action: chosen.action,
    contextSummary,
    expectedBenefit: Math.round(chosen.score),
    outcome,
    cashDeltaCents: ensureIntCents(npc.cashCents - cashBefore),
    prefDeltaSummary,
  });

  // Re-evaluate goals immediately after action so completed goals advance promptly
  evaluateAndManageNpcGoals(state, npc);

  if (state.simulationLog.length > GAME_CONFIG.maxSimLogRecords) {
    state.simulationLog.length = GAME_CONFIG.maxSimLogRecords;
  }

  return { action: chosen.action, familyDevelopment };
}

/**
 * Updates the abstract district population summary tier (Tier 3) across all 12 Chicago neighborhoods
 * from real open businesses, neighborhood rent, and named NPC conditions.
 */
export function updateAbstractDistrictPopulations(state: WorldState): void {
  if (!state.abstractDistrictPopulations) {
    state.abstractDistrictPopulations = {};
  }
  const businesses = Object.values(state.businesses);
  const npcs = Object.values(state.npcs);

  for (const hood of Object.values(state.neighborhoods)) {
    const localOpenBiz = businesses.filter((b) => b.neighborhoodId === hood.id && b.isOpen).length;
    const localNpcs = npcs.filter((n) => n.neighborhoodId === hood.id && n.status === 'active');
    const localHardship =
      localNpcs.length > 0
        ? Math.round(
            (localNpcs.filter((n) => n.housingStatus !== 'housed').length / localNpcs.length) * 100
          )
        : hood.unemploymentPct;

    const employedPct = clamp(
      Math.round(100 - hood.unemploymentPct + Math.min(8, localOpenBiz * 2)),
      45,
      97
    );
    const avgSavings = ensureIntCents(
      Math.round(hood.avgHouseholdWealthCents * (0.28 + (employedPct / 100) * 0.22))
    );

    state.abstractDistrictPopulations[hood.id as NeighborhoodId] = {
      residents: hood.population,
      employedPct,
      averageSavingsCents: avgSavings,
      hardshipPct: clamp(Math.round((hood.unemploymentPct + localHardship) * 0.5), 2, 75),
      lastUpdatedDay: state.day,
    };
  }
}

/**
 * Full daily autonomous NPC intelligence pass:
 * - Processes funded daily living expenses, rent, civic/org wages, and employment checks for all active NPCs
 * - Updates needs and goal lifecycles
 * - Runs autonomous decisions (major NPCs every day; secondary NPCs every day if in hardship/unemployed,
 *   or staggered cleanly by day parity to scale smoothly to large populations!)
 * - Updates abstract district population summaries
 */
export function runDailyNpcIntelligence(state: WorldState, rng: SeededRNG): number {
  ensureAllNpcIntelligence(state);
  let familyDevelopments = 0;

  const npcs = Object.values(state.npcs);
  for (let i = 0; i < npcs.length; i++) {
    const npc = npcs[i];
    if (npc.status !== 'active') continue;

    // 1. Funded daily finances, rent, living costs & employment continuity (all active NPCs)
    processNpcDailyFinancesAndEmployment(state, npc, rng);

    // 2. Update needs & evaluate goal progress/deadlines
    updateNpcNeeds(state, npc);
    evaluateAndManageNpcGoals(state, npc);

    // 3. Population detail-tier scheduling:
    // Major NPCs decide every day; Secondary NPCs decide every day if stressed/unemployed, else staggered every 2 days
    const urgentState =
      npc.employment?.employerType === 'unemployed' ||
      npc.housingStatus === 'precarious' ||
      (npc.needs?.financialSecurity ?? 60) < 35;
    const shouldDecideToday =
      npc.detailTier === 'major' || urgentState || (state.day + i) % 2 === 0;

    if (shouldDecideToday) {
      const res = runSingleNpcAutonomousDecision(state, npc, rng);
      if (res.familyDevelopment) familyDevelopments += 1;
    } else {
      // Refresh daily routine schedule cleanly on light days
      npc.schedule = buildDailyNpcSchedule(
        state,
        npc,
        npc.employment?.employerType === 'unemployed' ? 'seek_employment' : 'rest_and_socialize'
      );
    }
  }

  // 4. Update abstract neighborhood population tier
  updateAbstractDistrictPopulations(state);

  return familyDevelopments;
}

/**
 * Grounded observable cues for PeopleScreen dossier — reveals ONLY visible facts
 * (employment status, current daily activity, rough observable financial footing)
 * without exposing raw hidden personality scores or private mental state!
 */
export function getObservableNpcSummary(
  state: WorldState,
  npc: NPC
): {
  employmentCue: string;
  activityCue: string;
  footingCue: string;
} {
  const emp = npc.employment;
  let employmentCue = npc.occupation;
  if (npc.status === 'imprisoned') {
    employmentCue = 'Incarcerated — Cook County Penitentiary';
  } else if (emp) {
    if (emp.employerType === 'unemployed') {
      employmentCue = 'Currently between jobs (seeking work)';
    } else if (emp.employerType === 'self_employed' && emp.employerId) {
      const biz = state.businesses[emp.employerId];
      employmentCue = biz && biz.isOpen ? `Proprietor — ${biz.name}` : npc.occupation;
    } else if (emp.employerType === 'business' && emp.employerId) {
      const biz = state.businesses[emp.employerId];
      employmentCue = biz ? `${emp.title}` : npc.occupation;
    }
  }

  const activityCue =
    npc.status === 'imprisoned'
      ? 'Serving daily penitentiary routine'
      : npc.schedule?.currentLabel ??
        `Active around ${state.neighborhoods[npc.neighborhoodId]?.name ?? 'Chicago'}`;

  const footingCue =
    npc.status === 'imprisoned'
      ? 'Restricted inmate commissary'
      : npc.housingStatus === 'precarious'
        ? 'Visibly strained by rent and bills'
        : npc.housingStatus === 'struggling'
          ? 'Watching household expenses closely'
          : 'Appears on steady financial footing';

  return { employmentCue, activityCue, footingCue };
}
