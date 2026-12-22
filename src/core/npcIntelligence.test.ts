/**
 * MADE — Chicago 1986
 * Alpha 0.2.0 Autonomous NPC Intelligence Automated Verification Suite
 *
 * Tests all 11 core autonomous NPC behavioral requirements plus deterministic
 * 1/7/30/90/365-day multi-seed world evolution & strict $0.00 economic reconciliation.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileWorldEconomy } from './money';
import {
  ensureAllNpcIntelligence,
  evaluateAndManageNpcGoals,
  getObservableNpcSummary,
  MAX_NPC_DECISION_HISTORY,
  MAX_NPC_GOALS_STORED,
  runDailyNpcIntelligence,
  runSingleNpcAutonomousDecision,
  updateNpcNeeds,
} from './npcIntelligence';
import { SeededRNG } from './rng';
import { advanceSimulationTime } from './simulation';
import { createNewWorld } from './worldGen';

function makeWorld(seed = 860201) {
  return createNewWorld({
    firstName: 'Vincent',
    lastName: 'Bellucci',
    nickname: 'Vinny',
    gender: 'Male',
    age: 26,
    backgroundId: 'dockworker',
    homeNeighborhoodId: 'west_loop',
    strengthTrait: 'Steady under pressure',
    weaknessTrait: 'Stubborn pride',
    portraitId: 'portrait_player_1',
    seed,
  });
}

test('N1: NPCs initialize with needs, activated goals, schedules, employment & detail tiers', () => {
  const w = makeWorld(860201);
  const activeNpcs = Object.values(w.npcs).filter((n) => n.status === 'active');
  assert.ok(activeNpcs.length >= 25, 'Expected full Chicago named NPC cast');

  let majorCount = 0;
  let secondaryCount = 0;
  for (const npc of activeNpcs) {
    assert.ok(npc.needs, `Missing needs on ${npc.id}`);
    assert.ok(npc.schedule && npc.schedule.hoursAllocated === 24, `Expected 24h daily schedule on ${npc.id}`);
    assert.ok(npc.employment, `Missing employment record on ${npc.id}`);
    assert.ok(npc.adaptivePrefs, `Missing adaptivePrefs on ${npc.id}`);
    assert.ok(
      npc.goals.filter((g) => g.status === 'active').length >= 2,
      `Expected >=2 active goals on ${npc.id}`
    );
    if (npc.detailTier === 'major') majorCount += 1;
    if (npc.detailTier === 'secondary') secondaryCount += 1;
  }
  assert.ok(majorCount > 0 && secondaryCount > 0, 'Expected both major and secondary NPC detail tiers');
  assert.ok(
    w.abstractDistrictPopulations && Object.keys(w.abstractDistrictPopulations).length === 12,
    'Expected 12 abstract neighborhood population tiers'
  );
});

test('N2: NPC pursues active goal, completes it from real state, and replaces it', () => {
  const w = makeWorld(860202);
  const npc = Object.values(w.npcs).find((n) => n.status === 'active' && n.roleCategory !== 'inmate' && n.roleCategory !== 'guard')!;
  npc.skillLevel = 40;
  npc.goals = [
    {
      id: 'goal_test_skill',
      type: 'improve_skill',
      label: 'Sharpen craft to 44',
      priority: 95,
      progress: 0,
      status: 'active',
      targetValue: 44,
      deadlineDay: w.day + 15,
      createdDay: w.day,
      completedDay: null,
    },
  ];
  const rng = new SeededRNG(9911);
  // Simulate several days of skill improvement
  for (let d = 0; d < 4; d++) {
    npc.skillLevel = (npc.skillLevel ?? 40) + 2;
    evaluateAndManageNpcGoals(w, npc);
  }
  const completed = npc.goals.find((g) => g.id === 'goal_test_skill');
  assert.equal(completed?.status, 'completed', 'Skill goal must transition to completed');
  assert.ok((npc.goalsCompletedCount ?? 0) >= 1, 'Completed goal counter must increment');
  assert.ok(
    npc.goals.filter((g) => g.status === 'active').length >= 2,
    'Completed goal must be replaced with new active goals'
  );
  // Also verify failed goal deadline triggers replacement & adaptive adjustment
  npc.goals.push({
    id: 'goal_test_expired',
    type: 'build_savings',
    label: 'Unreachable target',
    priority: 70,
    progress: 10,
    status: 'active',
    targetValue: 999999999,
    deadlineDay: w.day - 1,
    createdDay: w.day - 20,
    completedDay: null,
  });
  evaluateAndManageNpcGoals(w, npc);
  const failed = npc.goals.find((g) => g.id === 'goal_test_expired');
  assert.equal(failed?.status, 'failed', 'Expired goal must transition to failed');
  assert.ok((npc.goalsFailedCount ?? 0) >= 1, 'Failed goal counter must increment');
  assert.ok(rng.next() >= 0);
});

test('N3: NPC adapts when opportunity disappears (employer business permanently closes)', () => {
  const w = makeWorld(860203);
  const biz = Object.values(w.businesses).find((b) => b.isOpen && b.ownerId !== 'player')!;
  const worker = Object.values(w.npcs).find((n) => n.status === 'active' && n.roleCategory !== 'inmate' && n.roleCategory !== 'guard' && n.id !== biz.ownerId)!;
  worker.employment = {
    employerType: 'business',
    employerId: biz.id,
    propertyId: biz.propertyId,
    title: 'Clerk',
    dailyWageCents: 6000,
    daysEmployed: 15,
    missedPaydays: 0,
    unemployedDays: 0,
  };
  worker.goals = [
    {
      id: 'goal_biz_tied',
      type: 'develop_business',
      label: 'Support employer',
      priority: 80,
      progress: 30,
      status: 'active',
      targetValue: 300000,
      deadlineDay: w.day + 20,
      createdDay: w.day,
      relatedEntityId: biz.id,
    },
  ];

  // Employer closes permanently
  biz.isOpen = false;
  biz.closureStatus = 'insolvent_closed';

  const rng = new SeededRNG(4455);
  runDailyNpcIntelligence(w, rng);

  // Worker's tied goal must be abandoned and worker must react by seeking & taking new employment
  const tiedGoal = worker.goals.find((g) => g.id === 'goal_biz_tied');
  assert.equal(tiedGoal?.status, 'abandoned', 'Goal tied to closed business must be abandoned');
  assert.notEqual(worker.employment?.employerId, biz.id, 'Worker must leave closed employer');
  assert.ok((w.npcSimulationMetrics?.totalEmploymentChanges ?? 0) >= 1, 'Employment change must be recorded');
  assert.equal(reconcileWorldEconomy(w).reconciliationDifferenceCents, 0);
});

test('N4: Financial hardship drives recovery response, obligation shortfalls & debt tracking', () => {
  const w = makeWorld(860204);
  const npc = Object.values(w.npcs).find((n) => n.status === 'active' && n.roleCategory === 'broker')!;
  // Put NPC into acute hardship with tiny cash and real obligations
  const drained = npc.cashCents - 1000;
  npc.cashCents = 1000;
  // Adjust opening supply so test fixture starts reconciled cleanly
  w.economicFlowStats!.openingTrackedSupplyCents -= drained;
  npc.assetValueCents = 40000;
  npc.employment!.employerType = 'unemployed';
  npc.employment!.employerId = null;
  npc.employment!.dailyWageCents = 0;

  updateNpcNeeds(w, npc);
  assert.equal(npc.housingStatus, 'precarious', 'Low cash vs daily burden must flag precarious housing');
  assert.ok((npc.needs?.financialSecurity ?? 100) < 35, 'Financial security need must drop in crisis');

  const rng = new SeededRNG(7788);
  runDailyNpcIntelligence(w, rng);
  assert.ok(
    (npc.decisionHistory?.[0]?.action === 'seek_employment' ||
      npc.decisionHistory?.[0]?.action === 'recover_hardship'),
    `Hardship NPC should prioritize survival/employment, got ${npc.decisionHistory?.[0]?.action}`
  );
  assert.equal(reconcileWorldEconomy(w).reconciliationDifferenceCents, 0);
});

test('N5: Autonomous commerce obeys finite market stock, NPC storage capacity & market buyer budgets', () => {
  const w = makeWorld(860205);
  const broker = Object.values(w.npcs).find((n) => n.roleCategory === 'broker' && n.status === 'active')!;
  broker.detailTier = 'major';
  broker.storageCapacity = 6;
  broker.inventory = [];
  const rng = new SeededRNG(332211);

  for (let d = 0; d < 45; d++) {
    advanceSimulationTime(w, 24 * 60);
    const heldUnits = (broker.inventory ?? []).reduce((s, l) => s + l.quantity, 0);
    assert.ok(
      heldUnits <= (broker.storageCapacity ?? 6),
      `NPC exceeded storage capacity: ${heldUnits} > ${broker.storageCapacity}`
    );
    for (const comm of Object.values(w.market)) {
      assert.ok(comm.availableSupply >= 0, `Negative market supply on ${comm.id}`);
      assert.ok((comm.purchasingBudgetCents ?? 0) >= 0, `Negative market budget on ${comm.id}`);
    }
  }

  assert.ok(
    (w.npcSimulationMetrics?.totalAutonomousTrades ?? 0) > 0,
    'NPCs must execute real autonomous commodity trades over 45 days'
  );
  assert.equal(reconcileWorldEconomy(w).reconciliationDifferenceCents, 0);
  assert.ok(rng.next() >= 0);
});

test('N6: Adaptive preferences learn from outcomes and stay strictly bounded & reversible', () => {
  const w = makeWorld(860206);
  for (let d = 0; d < 90; d++) {
    advanceSimulationTime(w, 24 * 60);
  }
  let anyLearned = false;
  for (const npc of Object.values(w.npcs)) {
    const p = npc.adaptivePrefs;
    if (!p) continue;
    assert.ok(p.commerceConfidence >= -30 && p.commerceConfidence <= 30);
    assert.ok(p.careerConfidence >= -30 && p.careerConfidence <= 30);
    assert.ok(p.riskAppetiteBias >= -25 && p.riskAppetiteBias <= 25);
    assert.ok(p.creditCaution >= -25 && p.creditCaution <= 25);
    assert.ok(p.stabilityPriorityBias >= -25 && p.stabilityPriorityBias <= 25);
    if (
      p.commerceConfidence !== 0 ||
      p.careerConfidence !== 0 ||
      p.riskAppetiteBias !== 0 ||
      p.creditCaution !== 0 ||
      p.stabilityPriorityBias !== 0
    ) {
      anyLearned = true;
    }
    assert.ok((npc.decisionHistory?.length ?? 0) <= MAX_NPC_DECISION_HISTORY);
    assert.ok(npc.goals.length <= MAX_NPC_GOALS_STORED);
  }
  assert.ok(anyLearned, 'At least some NPCs must adapt preferences from real outcomes over 90 days');
  assert.equal(reconcileWorldEconomy(w).reconciliationDifferenceCents, 0);
});

test('N7: Observable UI cues expose only visible demeanor/activity, never raw personality scores', () => {
  const w = makeWorld(860207);
  ensureAllNpcIntelligence(w);
  const npc = Object.values(w.npcs)[0];
  const obs = getObservableNpcSummary(w, npc);
  const combined = `${obs.employmentCue} ${obs.activityCue} ${obs.footingCue}`;
  assert.ok(obs.employmentCue.length > 0 && obs.activityCue.length > 0 && obs.footingCue.length > 0);
  assert.ok(!/ambition|greed|vindictiveness|riskTolerance/i.test(combined));
});

test('N8: Multi-seed 365-day autonomous world evolution preserves $0.00 reconciliation & action diversity', () => {
  for (const seed of [198601, 198602, 198603]) {
    const w = makeWorld(seed);
    for (let day = 1; day <= 365; day++) {
      advanceSimulationTime(w, 24 * 60);
      if (day === 1 || day === 7 || day === 30 || day === 90 || day === 365) {
        const rec = reconcileWorldEconomy(w);
        assert.equal(
          rec.reconciliationDifferenceCents,
          0,
          `Seed ${seed} Day ${day}: expected $0.00 drift, got ${rec.reconciliationDifferenceCents}`
        );
      }
    }
    const m = w.npcSimulationMetrics!;
    assert.ok(m.totalWagesPaidCents > 0, `Seed ${seed}: expected funded NPC wages`);
    assert.ok(m.totalLivingPaidCents > 0, `Seed ${seed}: expected funded NPC living expenses`);
    assert.ok(m.totalRentPaidCents > 0, `Seed ${seed}: expected funded NPC rent payments`);
    assert.ok(m.totalAutonomousTrades > 0, `Seed ${seed}: expected autonomous NPC commodity trades`);
    assert.ok(m.totalGoalsCompleted > 0, `Seed ${seed}: expected NPC goals completed over 365 days`);
    const distinctActions = Object.keys(m.actionCounts).filter((k) => m.actionCounts[k] > 0);
    assert.ok(
      distinctActions.length >= 6,
      `Seed ${seed}: expected >=6 distinct autonomous action types, got ${distinctActions.join(', ')}`
    );
  }
});

test('N9: Single NPC decision helper works deterministically without arbitrary money generation', () => {
  const w = makeWorld(860209);
  const npc = Object.values(w.npcs).find((n) => n.status === 'active')!;
  const rng = new SeededRNG(12345);
  const beforeRec = reconcileWorldEconomy(w);
  assert.equal(beforeRec.reconciliationDifferenceCents, 0);
  const res = runSingleNpcAutonomousDecision(w, npc, rng);
  assert.ok(res.action.length > 0);
  const afterRec = reconcileWorldEconomy(w);
  assert.equal(afterRec.reconciliationDifferenceCents, 0);
});

test('N10 fully upgraded traders stop purchasing storage and continue trading in year two', () => {
  const w = makeWorld(19861014);
  for (const npc of Object.values(w.npcs)) npc.storageCapacity = 28;
  advanceSimulationTime(w,365*1440);
  const trades = w.npcSimulationMetrics!.totalAutonomousTrades;
  advanceSimulationTime(w,365*1440);
  assert.ok(w.npcSimulationMetrics!.totalAutonomousTrades > trades);
  assert.equal(w.npcSimulationMetrics!.actionCounts.purchase_asset ?? 0,0);
  assert.equal(reconcileWorldEconomy(w).reconciliationDifferenceCents,0);
});
