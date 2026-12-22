/**
 * MADE Alpha 0.1.2 — Isolated Living World Stress Test & Diagnostic Harness
 * Creates temporary in-memory worlds only (never touches localStorage or existing saves).
 * Run via: npx --yes tsx src/core/auditStressTest.ts
 */

import { performance } from 'node:perf_hooks';
import { createNewWorld } from './worldGen';
import { advanceSimulationTime } from './simulation';
import { evaluateNegotiationMove, startNegotiation } from './npcEngine';
import { formatCents } from './money';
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

function makeFreshTempWorld(seed = 19861014): WorldState {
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

interface SnapshotMetrics {
  intervalDays: number;
  day: number;
  execMs: number;
  heapMB: number;
  jsonBytes: number;
  totalMoneySupplyCents: number;
  playerLiquidCents: number;
  playerDebtsCents: number;
  npcCashTotalCents: number;
  avgNpcWealthCents: number;
  npcWealthMinCents: number;
  npcWealthMedianCents: number;
  npcWealthMaxCents: number;
  npcWealthGini: number;
  familyTreasuryTotalCents: number;
  familyTreasuries: Record<string, number>;
  bizFundsTotalCents: number;
  bizDailyProfitTotalCents: number;
  bizLifetimeProfitTotalCents: number;
  bizFailedCount: number;
  bizTotalCount: number;
  propertyOwnerChanges: number;
  employmentChanges: number;
  familyMemberChanges: number;
  leadershipChanges: number;
  familyRelationChanges: number;
  npcRelToPlayerChanges: number;
  neighborhoodDemandChanges: number;
  neighborhoodInfluenceChanges: number;
  marketPrices: Record<string, number>;
  policeCasesCount: number;
  arrestsCount: number;
  prisonPopCount: number;
  deathsCount: number;
  newspapersStored: number;
  ledgerStored: number;
  debtsCount: number;
  simLogSamples: string[];
}

function runStressTest() {
  const world = makeFreshTempWorld(19861014);

  // Record exact Day 1 baselines for diffing
  const basePropOwners = Object.fromEntries(
    Object.values(world.properties).map((p) => [p.id, p.ownerId])
  );
  const baseNpcJobs = Object.fromEntries(
    Object.values(world.npcs).map((n) => [n.id, n.occupation])
  );
  const baseNpcOrgs = Object.fromEntries(
    Object.values(world.npcs).map((n) => [n.id, `${n.organizationId}:${n.rank}`])
  );
  const baseLeaders = Object.fromEntries(
    Object.values(world.organizations).map((o) => [
      o.id,
      `${o.bossNpcId}|${o.underbossNpcId}|${o.consigliereNpcId}`,
    ])
  );
  const baseOrgRelations = Object.fromEntries(
    Object.values(world.organizations).map((o) => [o.id, JSON.stringify(o.relations)])
  );
  const baseNpcRelToPlayer = Object.fromEntries(
    Object.values(world.npcs).map((n) => [n.id, JSON.stringify(n.relationshipToPlayer)])
  );
  const baseHoodDemand = Object.fromEntries(
    Object.values(world.neighborhoods).map((h) => [
      h.id,
      `${h.commercialDemand}|${h.rentLevelCents}|${h.crimeRate}|${h.unemploymentPct}|${h.population}|${h.controllingOrgId}`,
    ])
  );
  const baseHoodInfluence = Object.fromEntries(
    Object.values(world.neighborhoods).map((h) => [h.id, JSON.stringify(h.familyInfluence)])
  );
  const baseBizCount = Object.keys(world.businesses).length;

  console.log('=== ENTITY COUNTS (DAY 1) ===');
  const npcs = Object.values(world.npcs);
  const roleCounts: Record<string, number> = {};
  const orgCounts: Record<string, number> = {};
  for (const n of npcs) {
    roleCounts[n.roleCategory] = (roleCounts[n.roleCategory] ?? 0) + 1;
    const k = n.organizationId ?? 'unaffiliated';
    orgCounts[k] = (orgCounts[k] ?? 0) + 1;
  }
  console.log(
    JSON.stringify(
      {
        neighborhoods: Object.keys(world.neighborhoods).length,
        organizations: Object.keys(world.organizations).length,
        persistentNpcs: npcs.length,
        roleCounts,
        orgCounts,
        properties: Object.keys(world.properties).length,
        forSaleProperties: Object.values(world.properties).filter((p) => p.forSale).length,
        businesses: baseBizCount,
        commodities: Object.keys(world.market).length,
        totalAbstractHoodPop: Object.values(world.neighborhoods).reduce((s, h) => s + h.population, 0),
      },
      null,
      2
    )
  );

  const checkpoints = [0, 1, 7, 30, 90, 365];
  let simulatedDays = 0;
  const results: SnapshotMetrics[] = [];

  for (const targetDays of checkpoints) {
    const deltaDays = targetDays - simulatedDays;
    const t0 = performance.now();
    if (deltaDays > 0) {
      advanceSimulationTime(world, deltaDays * 24 * 60);
      simulatedDays = targetDays;
    }
    const execMs = Number((performance.now() - t0).toFixed(2));
    const heapMB = Number((process.memoryUsage().heapUsed / (1024 * 1024)).toFixed(2));
    const jsonBytes = Buffer.byteLength(JSON.stringify(world), 'utf8');

    const npcList = Object.values(world.npcs);
    const npcCashArr = npcList.map((n) => n.cashCents).sort((a, b) => a - b);
    const npcCashTotal = npcCashArr.reduce((a, b) => a + b, 0);
    const familyTreasuryTotal = Object.values(world.organizations).reduce((s, o) => s + o.treasuryCents, 0);
    const bizList = Object.values(world.businesses);
    const bizFundsTotal = bizList.reduce((s, b) => s + b.operatingFundsCents, 0);
    const playerLiquid =
      world.accounts.player_cash + world.accounts.player_bank + world.accounts.player_business_funds;

    const propertyOwnerChanges = Object.values(world.properties).filter(
      (p) => p.ownerId !== basePropOwners[p.id]
    ).length;
    const employmentChanges = npcList.filter((n) => n.occupation !== baseNpcJobs[n.id]).length;
    const familyMemberChanges = npcList.filter(
      (n) => `${n.organizationId}:${n.rank}` !== baseNpcOrgs[n.id]
    ).length;
    const leadershipChanges = Object.values(world.organizations).filter(
      (o) => `${o.bossNpcId}|${o.underbossNpcId}|${o.consigliereNpcId}` !== baseLeaders[o.id]
    ).length;
    const familyRelationChanges = Object.values(world.organizations).filter(
      (o) => JSON.stringify(o.relations) !== baseOrgRelations[o.id]
    ).length;
    const npcRelToPlayerChanges = npcList.filter(
      (n) => JSON.stringify(n.relationshipToPlayer) !== baseNpcRelToPlayer[n.id]
    ).length;
    const neighborhoodDemandChanges = Object.values(world.neighborhoods).filter(
      (h) =>
        `${h.commercialDemand}|${h.rentLevelCents}|${h.crimeRate}|${h.unemploymentPct}|${h.population}|${h.controllingOrgId}` !==
        baseHoodDemand[h.id]
    ).length;
    const neighborhoodInfluenceChanges = Object.values(world.neighborhoods).filter(
      (h) => JSON.stringify(h.familyInfluence) !== baseHoodInfluence[h.id]
    ).length;

    const snap: SnapshotMetrics = {
      intervalDays: targetDays,
      day: world.day,
      execMs,
      heapMB,
      jsonBytes,
      totalMoneySupplyCents: playerLiquid + npcCashTotal + familyTreasuryTotal + bizFundsTotal,
      playerLiquidCents: playerLiquid,
      playerDebtsCents: world.accounts.player_debts,
      npcCashTotalCents: npcCashTotal,
      avgNpcWealthCents: Math.round(npcCashTotal / npcList.length),
      npcWealthMinCents: npcCashArr[0],
      npcWealthMedianCents: npcCashArr[Math.floor(npcCashArr.length / 2)],
      npcWealthMaxCents: npcCashArr[npcCashArr.length - 1],
      npcWealthGini: gini(npcCashArr),
      familyTreasuryTotalCents: familyTreasuryTotal,
      familyTreasuries: Object.fromEntries(
        Object.values(world.organizations).map((o) => [o.shortName, o.treasuryCents])
      ),
      bizFundsTotalCents: bizFundsTotal,
      bizDailyProfitTotalCents: bizList.reduce((s, b) => s + b.lastDailyProfitCents, 0),
      bizLifetimeProfitTotalCents: bizList.reduce((s, b) => s + b.totalLifetimeProfitCents, 0),
      bizFailedCount: bizList.filter((b) => !b.isOpen).length,
      bizTotalCount: bizList.length,
      propertyOwnerChanges,
      employmentChanges,
      familyMemberChanges,
      leadershipChanges,
      familyRelationChanges,
      npcRelToPlayerChanges,
      neighborhoodDemandChanges,
      neighborhoodInfluenceChanges,
      marketPrices: Object.fromEntries(
        Object.values(world.market).map((m) => [m.id, m.currentPriceCents])
      ),
      policeCasesCount: world.policeCases.length,
      arrestsCount: world.policeCases.filter(
        (c) => c.status === 'arrested_awaiting_trial' || c.status === 'convicted'
      ).length,
      prisonPopCount: npcList.filter((n) => n.status === 'imprisoned').length + (world.prison.isImprisoned ? 1 : 0),
      deathsCount: npcList.filter((n) => n.status === 'deceased').length,
      newspapersStored: world.newspapers.length,
      ledgerStored: world.ledger.length,
      debtsCount: world.debts.length,
      simLogSamples: world.simulationLog
        .slice(0, 4)
        .map((l) => `[D${l.day}] ${l.actor}: ${l.action} (${l.rationale})`),
    };
    results.push(snap);
  }

  console.log('\n=== LIVING WORLD STRESS TEST RESULTS ===');
  console.log(JSON.stringify(results, null, 2));

  // Verify NPC age / goal / influence saturation at Day 366
  console.log('\n=== DAY 366 SATURATION & STATIC CHECKS ===');
  const sal = world.npcs['npc_romano_broker'];
  console.log(
    JSON.stringify(
      {
        playerAgeStart: 30,
        playerAgeDay366: world.player.age,
        salAgeStart: 39,
        salAgeDay366: sal.age,
        salGoalsDay366: sal.goals,
        salMemoriesDay366: sal.memories.length,
        hoodInfluencesDay366: Object.fromEntries(
          Object.values(world.neighborhoods).map((h) => [h.name, h.familyInfluence])
        ),
        bizStatusesDay366: Object.values(world.businesses).map((b) => ({
          name: b.name,
          isOpen: b.isOpen,
          funds: formatCents(b.operatingFundsCents),
          stock: b.inputStock,
          lifetimeProfit: formatCents(b.totalLifetimeProfitCents),
        })),
      },
      null,
      2
    )
  );

  // Example of NPC changing behavior due to previous experience
  console.log('\n=== NPC EXPERIENCE-BASED BEHAVIOR CHANGE DEMO ===');
  const wDemo = makeFreshTempWorld(2026);
  const demoSal = wDemo.npcs['npc_romano_broker'];
  const negBefore = startNegotiation(wDemo, {
    npcId: demoSal.id,
    kind: 'trade_buy',
    propertyId: 'prop_west_loop_depot',
    commodityId: 'untaxed_cigarettes',
    quantity: 3,
    basePriceCents: 10000,
    isUnderground: true,
    heatImpact: 6,
  })!;
  const openingBefore = negBefore.npcDialogue;
  // Push insulting lowball ($30 on $100 ask)
  const lowballRes = evaluateNegotiationMove(wDemo, negBefore, 'counter', 3000);
  const negAfter = startNegotiation(wDemo, {
    npcId: demoSal.id,
    kind: 'trade_buy',
    propertyId: 'prop_west_loop_depot',
    commodityId: 'untaxed_cigarettes',
    quantity: 3,
    basePriceCents: 10000,
    isUnderground: true,
    heatImpact: 6,
  })!;
  console.log(
    JSON.stringify(
      {
        npc: `${demoSal.firstName} ${demoSal.lastName}`,
        openingLineBeforeBadDeal: openingBefore,
        lowballOutcome: lowballRes.outcomeMessage,
        statusAfterLowball: lowballRes.session.status,
        failedDealsCountAfter: demoSal.failedDealsCount,
        resentmentAfter: demoSal.relationshipToPlayer.resentment,
        respectAfter: demoSal.relationshipToPlayer.respect,
        recordedMemory: demoSal.memories[0],
        openingLineOnNextMeet: negAfter.npcDialogue,
      },
      null,
      2
    )
  );
}

runStressTest();
