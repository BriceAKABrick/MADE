import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createNewWorld } from './worldGen';
import {
  acceptEmployment,
  buyCommodity,
  buyPossession,
  changeHousingTier,
  contributeBusinessCapital,
  payFamilyKickUp,
  purchaseProperty,
  repayDebt,
  restockPlayerBusiness,
  sellCommodity,
  sellPossession,
  transferBankFunds,
  withdrawBusinessFunds,
  workCurrentShift,
} from './economy';
import {
  buildPurchaseForecast,
  buildTradePreview,
  executeTransfer,
  formatCents,
  getMarketBuyQuoteCents,
  getMarketSellQuoteCents,
  getPlayerStorageSummary,
  getUpcomingObligations,
  getUpcomingObligationsBreakdown,
  reconcileWorldEconomy,
  recordTransaction,
} from './money';
import {
  canAccessNPC,
  converseWithNPC,
  evaluateNegotiationMove,
  getRelationshipLabel,
  requestFamilyAdvancement,
  runAutonomousNPCDecisions,
  startNegotiation,
} from './npcEngine';
import {
  advanceSimulationTime,
  continueNewCharacterInExistingWorld,
  enterPrison,
  performPrisonRoutine,
  postBail,
  processOfflineCatchUp,
  triggerTestPoliceCaseAndWarrant,
} from './simulation';
import {
  acceptContractFromNpc,
  completeContract,
  getAvailableContractForNpc,
} from './contracts';
import { migrateWorldState } from './persistence';
import { GAME_CONFIG } from './config';
import { SeededRNG } from './rng';

function makeTestWorld(seed = 198601) {
  return createNewWorld(
    {
      firstName: 'Vincent',
      lastName: 'Bellucci',
      nickname: 'Vinny',
      gender: 'Male',
      age: 28,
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

/* ============================================================================
 * EXISTING ALPHA 0.1 / 0.1.2 REGRESSION SUITE (14 TESTS RETAINED)
 * ========================================================================== */

test('1. world generation is deterministic and initializes integer-cent accounts', () => {
  const w1 = makeTestWorld(424242);
  const w2 = makeTestWorld(424242);
  assert.equal(w1.accounts.player_cash, 65000);
  assert.equal(Number.isInteger(w1.accounts.player_cash), true);
  assert.equal(Object.keys(w1.neighborhoods).length, 12);
  assert.equal(Object.keys(w1.organizations).length, 5);
  assert.equal(Object.keys(w1.market).length, 8);
  assert.equal(w1.npcs['npc_romano_broker'].personality.greed, w2.npcs['npc_romano_broker'].personality.greed);
  assert.equal(formatCents(124000), '$1,240');
  assert.equal(formatCents(-6000), '-$60');
  assert.equal(reconcileWorldEconomy(w1).reconciliationDifferenceCents, 0);
});

test('2. purchases deduct exact integer cents, enforce storage limits, and sales remove inventory', () => {
  const world = makeTestWorld();
  recordTransaction(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_cash',
    amountCents: 200000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Test Bonus',
    description: 'Test capital',
  });

  const beforeCash = world.accounts.player_cash;
  const buyRes = buyCommodity(world, {
    commodityId: 'produce',
    quantity: 4,
    unitPriceCents: 4500,
    sellerId: 'npc_romano_broker',
    sellerName: 'Sal Bellomo',
    propertyId: 'prop_fulton_cold_storage',
  });
  assert.equal(buyRes.ok, true);
  assert.equal(world.accounts.player_cash, beforeCash - 18000);
  assert.equal(getPlayerStorageSummary(world).usedUnits, 4);

  const overRes = buyCommodity(world, {
    commodityId: 'lumber',
    quantity: 5,
    unitPriceCents: 11000,
    sellerId: 'npc_caruso_underboss',
    sellerName: 'Paulie Rizzo',
    propertyId: 'prop_south_branch_docks',
  });
  assert.equal(overRes.ok, false);

  const cashBeforeSell = world.accounts.player_cash;
  const sellRes = sellCommodity(world, {
    commodityId: 'produce',
    quantity: 3,
    unitPriceCents: 5600,
    buyerId: 'npc_grocer_kowalski',
    buyerName: 'Helena Kowalski',
    propertyId: 'prop_halsted_grocer',
  });
  assert.equal(sellRes.ok, true);
  assert.equal(world.accounts.player_cash, cashBeforeSell + 16800);
  assert.equal(getPlayerStorageSummary(world).usedUnits, 1);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('3. purchase forecast warns on negative projected balance after obligations and blocks unfunded purchases', () => {
  const world = makeTestWorld();
  const forecast = buildPurchaseForecast(world, 62000, 6);
  assert.equal(forecast.canAffordCash, true);
  assert.equal(forecast.projectedBalanceCents < 0, true);
  assert.equal(forecast.warnings.length > 0, true);

  const unfunded = buyCommodity(world, {
    commodityId: 'olive_oil',
    quantity: 10,
    unitPriceCents: 9000,
    sellerId: 'npc_moretti_capo',
    sellerName: 'Marco Ferretti',
    propertyId: 'prop_moretti_imports',
  });
  assert.equal(unfunded.ok, false);
});

test('4. employment pays exact wages, bank transfers balance, and business ownership consumes stock', () => {
  const world = makeTestWorld();
  const cashBefore = world.accounts.player_cash;
  const shift = workCurrentShift(world);
  assert.equal(shift.ok, true);
  assert.equal(world.accounts.player_cash, cashBefore + shift.wageCents);

  const dep = transferBankFunds(world, 'deposit', 20000);
  assert.equal(dep.ok, true);
  assert.equal(world.accounts.player_bank, 20000);

  recordTransaction(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_bank',
    amountCents: 1000000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Test Savings',
    description: 'Test bank funds',
  });
  const buyProp = purchaseProperty(world, 'prop_halsted_grocer');
  assert.equal(buyProp.ok, true);
  assert.equal(world.properties['prop_halsted_grocer'].ownerId, 'player');

  const biz = world.businesses['biz_halsted_grocer'];
  const stockBefore = biz.inputStock;
  const restock = restockPlayerBusiness(world, 'biz_halsted_grocer', 2, true);
  assert.equal(restock.ok, true);
  assert.equal(biz.inputStock, stockBefore + 2);

  advanceSimulationTime(world, 24 * 60);
  assert.equal(biz.inputStock, stockBefore + 2 - biz.inputUnitsPerDay);
  assert.equal(biz.lastDailyRevenueCents > 0, true);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('5. NPCs enforce hierarchy access, remember negotiations, and handle family obligations', () => {
  const world = makeTestWorld();

  const bossAccess = canAccessNPC(world, world.npcs['npc_moretti_boss']);
  assert.equal(bossAccess.allowed, false);

  const sal = world.npcs['npc_romano_broker'];
  const conv = converseWithNPC(world, sal.id);
  assert.equal(conv.ok, true);
  assert.notEqual(getRelationshipLabel(sal.relationshipToPlayer), 'Stranger');

  const neg = startNegotiation(world, {
    npcId: sal.id,
    kind: 'trade_buy',
    propertyId: 'prop_west_loop_depot',
    commodityId: 'untaxed_cigarettes',
    quantity: 3,
    basePriceCents: 10000,
    isUnderground: true,
    heatImpact: 6,
  });
  assert.ok(neg);

  const lowball = evaluateNegotiationMove(world, neg!, 'counter', 2000);
  assert.equal(sal.memories.some((m) => m.category === 'deal_failed'), true);
  assert.equal(lowball.completedTrade, false);

  world.player.streetReputation = 25;
  sal.relationshipToPlayer.trust = 40;
  sal.relationshipToPlayer.respect = 35;
  sal.learnedDealsCount = 3;
  const joinRes = requestFamilyAdvancement(world, sal.id);
  assert.equal(joinRes.ok, true);
  assert.equal(world.player.rank, 'Associate');
  assert.equal(world.player.weeklyKickUpCents > 0, true);

  const kickRes = payFamilyKickUp(world, world.player.weeklyKickUpCents);
  assert.equal(kickRes.ok, true);
  assert.equal(world.player.kickUpPaidThisWeekCents, world.player.weeklyKickUpCents);
});

test('6. prison can be entered, played via routines, and exited while outside world continues', () => {
  const world = makeTestWorld();
  const pc = triggerTestPoliceCaseAndWarrant(world);
  pc.sentenceDays = 2;
  enterPrison(world, pc);
  assert.equal(world.prison.isImprisoned, true);

  const startDay = world.day;
  performPrisonRoutine(world, 'workshop');
  const r2 = performPrisonRoutine(world, 'library');
  assert.equal(r2.released, false);
  assert.equal(world.day, startDay + 1);
  assert.equal(world.prison.daysServed, 1);

  performPrisonRoutine(world, 'yard');
  const r4 = performPrisonRoutine(world, 'workshop');
  assert.equal(r4.released, true);
  assert.equal(world.prison.isImprisoned, false);
  assert.equal(world.day, startDay + 2);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('7. 30-day deterministic simulation runs cleanly without runaway inflation or duplicate bills', () => {
  const world = makeTestWorld(777888);
  recordTransaction(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_bank',
    amountCents: 600000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Reserve',
    description: '30-day reserve',
  });

  advanceSimulationTime(world, 30 * 24 * 60);
  assert.equal(world.day, 31);

  for (const comm of Object.values(world.market)) {
    assert.equal(Number.isInteger(comm.currentPriceCents), true);
    assert.equal(comm.currentPriceCents >= Math.floor(comm.basePriceCents * 0.4), true);
    assert.equal(comm.currentPriceCents <= Math.ceil(comm.basePriceCents * 3.0), true);
  }

  const rentEntries = world.ledger.filter((e) => e.category === 'rent');
  assert.equal(rentEntries.length, 30);

  assert.equal(world.newspapers.length >= 15, true);
  assert.equal(world.newspapers[0].day, 31);

  const offline = processOfflineCatchUp(world, world.lastRealTickEpochMs + 3 * 3600 * 1000);
  assert.ok(offline);
  assert.equal(offline!.elapsedDays, 3);
  assert.equal(world.day, 34);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('8. debt repayment reduces outstanding debt ledger accurately and credits real creditor', () => {
  const world = createNewWorld({
    firstName: 'Marco',
    lastName: 'Rinaldi',
    nickname: 'Rico',
    gender: 'Male',
    age: 31,
    backgroundId: 'family_connection',
    homeNeighborhoodId: 'west_loop',
    strengthTrait: 'Word Is Bond',
    weaknessTrait: 'Proud Streak',
    portraitId: 'broker',
    seed: 9911,
  });

  assert.equal(world.debts.length, 1);
  assert.equal(world.accounts.player_debts, 40000);
  const creditor = world.npcs[world.debts[0].creditorId];
  const creditorCashBefore = creditor ? creditor.cashCents : 0;

  const res = repayDebt(world, world.debts[0].id, 15000);
  assert.equal(res.ok, true);
  assert.equal(world.accounts.player_debts, 25000);
  assert.equal(world.debts[0].remainingCents, 25000);
  if (creditor) {
    assert.equal(creditor.cashCents, creditorCashBefore + 15000);
  }
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('9. v1 save migration upgrades cleanly to v3 without losing balances or NPC memory', () => {
  const world = makeTestWorld(5151);
  const legacyRaw = JSON.parse(JSON.stringify(world));
  legacyRaw.saveVersion = 1;
  delete legacyRaw.contracts;
  delete legacyRaw.promises;
  delete legacyRaw.archivedCharacters;
  delete legacyRaw.player.weeksPaidKickUp;
  delete legacyRaw.economicFlowStats;

  const migrated = migrateWorldState(legacyRaw);
  assert.equal(migrated.saveVersion, GAME_CONFIG.saveVersion);
  assert.deepEqual(migrated.contracts, []);
  assert.deepEqual(migrated.promises, []);
  assert.deepEqual(migrated.archivedCharacters, []);
  assert.equal(migrated.player.weeksPaidKickUp, 0);
  assert.equal(migrated.accounts.player_cash, world.accounts.player_cash);
  assert.equal(Object.keys(migrated.npcs).length, Object.keys(world.npcs).length);
  assert.equal(reconcileWorldEconomy(migrated).reconciliationDifferenceCents, 0);
});

test('10. possessions expand physical storage capacity and match midnight obligation forecasts to the cent', () => {
  const world = makeTestWorld(6161);
  recordTransaction(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_bank',
    amountCents: 600000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Test Bank',
    description: 'Test bank reserve',
  });

  const baseCap = getPlayerStorageSummary(world).capacityUnits;
  const buyLockbox = buyPossession(world, 'pos_basement_lockbox');
  assert.equal(buyLockbox.ok, true);
  assert.equal(getPlayerStorageSummary(world).capacityUnits, baseCap + 10);

  const buyVan = buyPossession(world, 'pos_cargo_van_1981');
  assert.equal(buyVan.ok, true);
  assert.equal(getPlayerStorageSummary(world).capacityUnits, baseCap + 28);

  const dup = buyPossession(world, 'pos_cargo_van_1981');
  assert.equal(dup.ok, false);

  const obligations = getUpcomingObligations(world);
  assert.equal(obligations.totalCents > 0, true);
  const ledgerLenBefore = world.ledger.length;

  advanceSimulationTime(world, 24 * 60);
  const newEntries = world.ledger.slice(0, world.ledger.length - ledgerLenBefore);
  const midnightChargesCents = newEntries
    .filter((e) => e.category === 'rent' || e.category === 'bills')
    .reduce((sum, e) => sum + e.amountCents, 0);
  assert.equal(midnightChargesCents, obligations.totalCents);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('11. posting bail deducts exact integer cents, marks warrant bailPaid, and records bail_bond ledger entry', () => {
  const world = makeTestWorld(7171);
  recordTransaction(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_cash',
    amountCents: 300000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Cash Buffer',
    description: 'Bail funds',
  });

  const pc = triggerTestPoliceCaseAndWarrant(world);
  assert.equal(pc.bailPaid, false);
  const beforeCash = world.accounts.player_cash;

  const res = postBail(world, pc.id);
  assert.equal(res.ok, true);
  assert.equal(pc.bailPaid, true);
  assert.equal(world.accounts.player_cash, beforeCash - pc.bailCents);
  assert.equal(world.ledger.some((e) => e.category === 'bail_bond'), true);

  const second = postBail(world, pc.id);
  assert.equal(second.ok, false);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('12. neighborhood contracts deliver real inventory for payout and record broken promises if missed', () => {
  const world = makeTestWorld(8181);
  const sal = world.npcs['npc_romano_broker'];
  const offer = getAvailableContractForNpc(world, sal.id);
  assert.ok(offer);

  const accept = acceptContractFromNpc(world, sal.id);
  assert.equal(accept.ok, true);
  assert.equal(world.contracts.length, 1);
  assert.equal(world.promises.length, 1);
  const contract = world.contracts[0];

  if (contract.commodityId && contract.requiredQty) {
    world.inventory.push({
      commodityId: contract.commodityId,
      quantity: contract.requiredQty,
      unitCostCents: 3000,
      locationPropertyId: world.player.residencePropertyId,
    });
  }
  const cashBefore = world.accounts.player_cash;
  const done = completeContract(world, contract.id);
  assert.equal(done.ok, true);
  assert.equal(world.accounts.player_cash, cashBefore + contract.rewardCents);
  assert.equal(world.promises[0].status, 'kept');
  assert.equal(world.ledger.some((e) => e.category === 'contract_payout'), true);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);

  const w2 = makeTestWorld(8282);
  recordTransaction(w2, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_bank',
    amountCents: 200000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Reserve',
    description: 'Reserve',
  });
  acceptContractFromNpc(w2, 'npc_romano_broker');
  const c2 = w2.contracts[0];
  const daysToExpire = c2.dueDay - w2.day + 1;
  advanceSimulationTime(w2, daysToExpire * 24 * 60);
  assert.equal(c2.status, 'failed');
  assert.equal(w2.promises[0].status, 'broken');
  assert.equal(
    w2.npcs['npc_romano_broker'].memories.some((m) => m.category === 'broken_promise'),
    true
  );
});

test('13. debt extension negotiation extends due day and Caporegime promotion requires sustained kick-up', () => {
  const world = createNewWorld({
    firstName: 'Marco',
    lastName: 'Rinaldi',
    nickname: 'Rico',
    gender: 'Male',
    age: 31,
    backgroundId: 'family_connection',
    homeNeighborhoodId: 'west_loop',
    strengthTrait: 'Word Is Bond',
    weaknessTrait: 'Proud Streak',
    portraitId: 'broker',
    seed: 9191,
  });

  const debt = world.debts[0];
  const oldDue = debt.dueDay;
  const neg = startNegotiation(world, {
    npcId: debt.creditorId,
    kind: 'debt_extension',
    basePriceCents: 2500,
  });
  assert.ok(neg);
  const move = evaluateNegotiationMove(world, neg!, 'accept');
  assert.equal(move.session.status, 'accepted');
  assert.equal(debt.dueDay, oldDue + 7);

  const boss = world.npcs['npc_moretti_boss'];
  world.player.organizationId = boss.organizationId;
  world.player.rank = 'Soldier';
  world.player.streetReputation = 70;
  world.player.weeksPaidKickUp = 2;
  boss.learnedDealsCount = 12;
  boss.relationshipToPlayer.trust = 72;
  boss.relationshipToPlayer.respect = 70;

  const tooEarly = requestFamilyAdvancement(world, boss.id);
  assert.equal(tooEarly.ok, false);

  world.player.weeksPaidKickUp = 4;
  const promoted = requestFamilyAdvancement(world, boss.id);
  assert.equal(promoted.ok, true);
  assert.equal(world.player.rank, 'Caporegime');
});

test('14. persistent world succession archives outgoing character while preserving ongoing Chicago state', () => {
  const world = makeTestWorld(9595);
  recordTransaction(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_bank',
    amountCents: 1200000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Reserve',
    description: 'Reserve',
  });
  purchaseProperty(world, 'prop_halsted_grocer');
  advanceSimulationTime(world, 4 * 24 * 60);
  const dayBeforeSuccession = world.day;
  const papersBefore = world.newspapers.length;

  continueNewCharacterInExistingWorld(world, {
    firstName: 'Elena',
    lastName: 'Marchetti',
    nickname: 'Ellie',
    gender: 'Female',
    age: 26,
    backgroundId: 'newcomer',
    homeNeighborhoodId: 'little_italy',
    strengthTrait: 'Cool Under Pressure',
    weaknessTrait: 'Stubborn Pride',
    portraitId: 'merchant',
  });

  assert.equal(world.day, dayBeforeSuccession);
  assert.equal(world.newspapers.length, papersBefore);
  assert.equal(world.archivedCharacters.length, 1);
  assert.equal(world.archivedCharacters[0].name, 'Vincent Bellucci');
  assert.equal(world.player.firstName, 'Elena');
  assert.equal(world.player.homeNeighborhoodId, 'little_italy');
  assert.equal(world.properties['prop_halsted_grocer'].ownerId, 'city_chicago');
  assert.equal(world.properties['prop_halsted_grocer'].forSale, true);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

/* ============================================================================
 * ALPHA 0.1.3 — ECONOMIC INTEGRITY AUTOMATED TEST SUITE (26 NEW TESTS)
 * ========================================================================== */

test('15. central transaction engine enforces integer cents and rejects zero/negative/fractional amounts', () => {
  const world = makeTestWorld(10015);
  const cashBefore = world.accounts.player_cash;

  const neg = executeTransfer(world, {
    sourceAccount: 'player_cash',
    destinationAccount: 'npc:npc_romano_broker',
    amountCents: -500,
    category: 'trade_purchase',
    associatedEntityId: 'npc_romano_broker',
    associatedEntityName: 'Sal Bellomo',
    description: 'Invalid negative transfer',
  });
  assert.equal(neg.ok, false);

  const zero = executeTransfer(world, {
    sourceAccount: 'player_cash',
    destinationAccount: 'npc:npc_romano_broker',
    amountCents: 0,
    category: 'trade_purchase',
    associatedEntityId: 'npc_romano_broker',
    associatedEntityName: 'Sal Bellomo',
    description: 'Invalid zero transfer',
  });
  assert.equal(zero.ok, false);

  const frac = executeTransfer(world, {
    sourceAccount: 'player_cash',
    destinationAccount: 'npc:npc_romano_broker',
    amountCents: 125.5,
    category: 'trade_purchase',
    associatedEntityId: 'npc_romano_broker',
    associatedEntityName: 'Sal Bellomo',
    description: 'Invalid fractional cent transfer',
  });
  assert.equal(frac.ok, false);

  assert.equal(world.accounts.player_cash, cashBefore);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('16. duplicate txId idempotency guard blocks replay without altering balances or external flows', () => {
  const world = makeTestWorld(10016);
  const salBefore = world.npcs['npc_romano_broker'].cashCents;
  const playerBefore = world.accounts.player_cash;

  const first = executeTransfer(world, {
    txId: 'tx_unique_idempotency_001',
    sourceAccount: 'player_cash',
    destinationAccount: 'npc:npc_romano_broker',
    amountCents: 10000,
    category: 'trade_purchase',
    associatedEntityId: 'npc_romano_broker',
    associatedEntityName: 'Sal Bellomo',
    description: 'Idempotent transfer test',
  });
  assert.equal(first.ok, true);

  const replay = executeTransfer(world, {
    txId: 'tx_unique_idempotency_001',
    sourceAccount: 'player_cash',
    destinationAccount: 'npc:npc_romano_broker',
    amountCents: 10000,
    category: 'trade_purchase',
    associatedEntityId: 'npc_romano_broker',
    associatedEntityName: 'Sal Bellomo',
    description: 'Idempotent transfer replay',
  });
  assert.equal(replay.ok, false);
  assert.equal(world.accounts.player_cash, playerBefore - 10000);
  assert.equal(world.npcs['npc_romano_broker'].cashCents, salBefore + 10000);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('17. unfunded transfer rejection leaves payer and recipient balances completely unchanged', () => {
  const world = makeTestWorld(10017);
  const playerBefore = world.accounts.player_cash;
  const salBefore = world.npcs['npc_romano_broker'].cashCents;

  const res = executeTransfer(world, {
    sourceAccount: 'player_cash',
    destinationAccount: 'npc:npc_romano_broker',
    amountCents: playerBefore + 50000,
    category: 'trade_purchase',
    associatedEntityId: 'npc_romano_broker',
    associatedEntityName: 'Sal Bellomo',
    description: 'Overdraft attempt',
  });
  assert.equal(res.ok, false);
  assert.equal(world.accounts.player_cash, playerBefore);
  assert.equal(world.npcs['npc_romano_broker'].cashCents, salBefore);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('18. multi-day world simulation reconciles to exact $0.00 difference across all tracked entities', () => {
  const world = makeTestWorld(19861014);
  advanceSimulationTime(world, 60 * 24 * 60);
  const rec = reconcileWorldEconomy(world);
  assert.equal(rec.reconciliationDifferenceCents, 0);
  assert.equal(
    rec.currentTrackedSupplyCents,
    rec.openingTrackedSupplyCents + rec.externalInflowsCents - rec.externalOutflowsCents
  );
});

test('19. NPC autonomous saving decisions never create arbitrary cash from nothing', () => {
  const world = makeTestWorld(10019);
  const recBefore = reconcileWorldEconomy(world);
  assert.equal(recBefore.reconciliationDifferenceCents, 0);

  // Force all unaffiliated NPCs to have low cash and run 10 daily autonomous decision passes
  const rng = new SeededRNG(world.rngState);
  for (let i = 0; i < 10; i++) {
    world.day += 1;
    runAutonomousNPCDecisions(world, rng);
    const rec = reconcileWorldEconomy(world);
    assert.equal(rec.reconciliationDifferenceCents, 0);
  }
  // Confirm zero simulation log entries mention creating cash from saving
  assert.equal(
    world.simulationLog.some((l) => l.action.toLowerCase().includes('saved') && l.rationale.includes('+$')),
    false
  );
});

test('20. Moretti and Bellini family treasuries are active and no longer frozen over 30 days', () => {
  const world = makeTestWorld(19861014);
  const morettiStart = world.organizations['org_moretti'].treasuryCents;
  const belliniStart = world.organizations['org_bellini'].treasuryCents;

  advanceSimulationTime(world, 30 * 24 * 60);
  const morettiEnd = world.organizations['org_moretti'].treasuryCents;
  const belliniEnd = world.organizations['org_bellini'].treasuryCents;

  assert.notEqual(morettiEnd, morettiStart, 'Moretti treasury should change dynamically over 30 days');
  assert.notEqual(belliniEnd, belliniStart, 'Bellini treasury should change dynamically over 30 days');
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('21. Spot Market finite inventory depletion blocks buying beyond availableSupply', () => {
  const world = makeTestWorld(10021);
  recordTransaction(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_cash',
    amountCents: 2000000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Test',
    description: 'Capital for finite supply test',
  });
  world.player.baseStorageCapacity = 500;
  const comm = world.market['produce'];
  comm.availableSupply = 3;
  const ask = getMarketSellQuoteCents(world, 'produce');

  // Buying 4 when only 3 exist must fail cleanly
  const failRes = buyCommodity(world, {
    commodityId: 'produce',
    quantity: 4,
    unitPriceCents: ask,
    sellerId: 'chicago_exchange',
    sellerName: 'Chicago Spot Market',
    counterpartyAccountId: 'market:produce',
    propertyId: 'spot_market',
  });
  assert.equal(failRes.ok, false);
  assert.equal(comm.availableSupply, 3);

  // Buying all 3 succeeds and depletes supply to 0
  const okRes = buyCommodity(world, {
    commodityId: 'produce',
    quantity: 3,
    unitPriceCents: ask,
    sellerId: 'chicago_exchange',
    sellerName: 'Chicago Spot Market',
    counterpartyAccountId: 'market:produce',
    propertyId: 'spot_market',
  });
  assert.equal(okRes.ok, true);
  assert.equal(comm.availableSupply, 0);

  // Buying 1 more fails cleanly at 0 stock
  const depletedRes = buyCommodity(world, {
    commodityId: 'produce',
    quantity: 1,
    unitPriceCents: ask,
    sellerId: 'chicago_exchange',
    sellerName: 'Chicago Spot Market',
    counterpartyAccountId: 'market:produce',
    propertyId: 'spot_market',
  });
  assert.equal(depletedRes.ok, false);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('22. Spot Market finite buyer budget blocks selling beyond purchasingBudgetCents without deleting inventory', () => {
  const world = makeTestWorld(10022);
  world.inventory.push({
    commodityId: 'produce',
    quantity: 5,
    unitCostCents: 3000,
    locationPropertyId: world.player.residencePropertyId,
  });
  const comm = world.market['produce'];
  const bid = getMarketBuyQuoteCents(world, 'produce');

  // Drain exchange purchasing budget via legal external clearing so only enough remains for 1 unit
  const drain = (comm.purchasingBudgetCents ?? 0) - (bid + 100);
  if (drain > 0) {
    executeTransfer(world, {
      sourceAccount: 'market:produce',
      destinationAccount: 'external_wholesale_producers',
      amountCents: drain,
      category: 'market_replenishment',
      associatedEntityId: 'produce',
      associatedEntityName: 'Produce',
      description: 'Test budget drain',
      recordInPlayerLedger: false,
    });
  }

  // Attempting to sell 3 units must fail AND leave all 5 units in player inventory
  const failSell = sellCommodity(world, {
    commodityId: 'produce',
    quantity: 3,
    unitPriceCents: bid,
    buyerId: 'chicago_exchange',
    buyerName: 'Chicago Spot Market',
    counterpartyAccountId: 'market:produce',
    propertyId: 'spot_market',
  });
  assert.equal(failSell.ok, false);
  assert.equal(world.inventory[0].quantity, 5);

  // Selling 1 unit within budget succeeds
  const okSell = sellCommodity(world, {
    commodityId: 'produce',
    quantity: 1,
    unitPriceCents: bid,
    buyerId: 'chicago_exchange',
    buyerName: 'Chicago Spot Market',
    counterpartyAccountId: 'market:produce',
    propertyId: 'spot_market',
  });
  assert.equal(okSell.ok, true);
  assert.equal(world.inventory[0].quantity, 4);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('23. Bid/Ask spread prevents instant Spot Market round-trip profit and warns in TradePreview', () => {
  const world = makeTestWorld(10023);
  const ask = getMarketSellQuoteCents(world, 'olive_oil');
  const bid = getMarketBuyQuoteCents(world, 'olive_oil');
  assert.equal(ask > bid, true, 'Ask quote must strictly exceed Bid quote');

  const preview = buildTradePreview(world, {
    side: 'buy',
    commodityId: 'olive_oil',
    quantity: 2,
    unitPriceCents: ask,
    propertyId: 'spot_market',
  });
  assert.equal(preview.estimatedNetProfitCents < 0, true);
  assert.equal(preview.warnings.length > 0, true);

  const cashStart = world.accounts.player_cash;
  const b = buyCommodity(world, {
    commodityId: 'olive_oil',
    quantity: 2,
    unitPriceCents: ask,
    sellerId: 'chicago_exchange',
    sellerName: 'Chicago Spot Market',
    counterpartyAccountId: 'market:olive_oil',
    propertyId: 'spot_market',
  });
  assert.equal(b.ok, true);

  const s = sellCommodity(world, {
    commodityId: 'olive_oil',
    quantity: 2,
    unitPriceCents: bid,
    buyerId: 'chicago_exchange',
    buyerName: 'Chicago Spot Market',
    counterpartyAccountId: 'market:olive_oil',
    propertyId: 'spot_market',
  });
  assert.equal(s.ok, true);
  assert.equal(world.accounts.player_cash < cashStart, true, 'Instant round-trip must lose the spread');
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('24. stale property offer rejection blocks outdated offerVersion, changed price, and expired offers', () => {
  const world = makeTestWorld(10024);
  const prop = world.properties['prop_west_loop_depot'];
  assert.ok(prop.activeOffer);
  const offer = prop.activeOffer!;

  // Wrong offerVersion
  const badVersion = buyCommodity(world, {
    commodityId: offer.commodityId,
    quantity: 1,
    unitPriceCents: offer.unitPriceCents,
    expectedOfferVersion: (offer.offerVersion ?? 1) + 99,
    sellerId: offer.brokerNpcId,
    sellerName: 'Sal Bellomo',
    propertyId: prop.id,
  });
  assert.equal(badVersion.ok, false);

  // Price moved before confirmation
  const badPrice = buyCommodity(world, {
    commodityId: offer.commodityId,
    quantity: 1,
    unitPriceCents: offer.unitPriceCents,
    expectedUnitPriceCents: offer.unitPriceCents - 500,
    sellerId: offer.brokerNpcId,
    sellerName: 'Sal Bellomo',
    propertyId: prop.id,
  });
  assert.equal(badPrice.ok, false);

  // Expired offer
  offer.expiresDay = world.day - 1;
  const expired = buyCommodity(world, {
    commodityId: offer.commodityId,
    quantity: 1,
    unitPriceCents: offer.unitPriceCents,
    expectedOfferVersion: offer.offerVersion ?? 1,
    sellerId: offer.brokerNpcId,
    sellerName: 'Sal Bellomo',
    propertyId: prop.id,
  });
  assert.equal(expired.ok, false);
});

test('25. trade handling time differentiates same-district vs cross-district and trades are blocked in prison', () => {
  const world = makeTestWorld(10025);
  world.player.currentNeighborhoodId = 'west_loop';
  const sameDistrict = buyCommodity(world, {
    commodityId: 'produce',
    quantity: 1,
    unitPriceCents: getMarketSellQuoteCents(world, 'produce'),
    sellerId: 'chicago_exchange',
    sellerName: 'Chicago Spot Market',
    counterpartyAccountId: 'market:produce',
    propertyId: 'spot_market',
  });
  assert.equal(sameDistrict.ok, true);
  assert.equal(sameDistrict.handlingMinutes, GAME_CONFIG.tradeSameDistrictMinutes);

  const crossDistrict = buyCommodity(world, {
    commodityId: 'lumber',
    quantity: 1,
    unitPriceCents: getMarketSellQuoteCents(world, 'lumber'),
    sellerId: 'chicago_exchange',
    sellerName: 'Chicago Spot Market',
    counterpartyAccountId: 'market:lumber',
    propertyId: 'spot_market',
  });
  assert.equal(crossDistrict.ok, true);
  assert.equal(crossDistrict.handlingMinutes, GAME_CONFIG.tradeCrossDistrictMinutes);

  // Block trading when imprisoned
  const pc = triggerTestPoliceCaseAndWarrant(world);
  enterPrison(world, pc);
  const blocked = buyCommodity(world, {
    commodityId: 'produce',
    quantity: 1,
    unitPriceCents: getMarketSellQuoteCents(world, 'produce'),
    sellerId: 'chicago_exchange',
    sellerName: 'Chicago Spot Market',
    counterpartyAccountId: 'market:produce',
    propertyId: 'spot_market',
  });
  assert.equal(blocked.ok, false);
});

test('26. dynamic commodity pricing prevents produce and olive_oil from permanently pinning at 3.0x ceiling', () => {
  const world = makeTestWorld(19861014);
  advanceSimulationTime(world, 90 * 24 * 60);

  const produce = world.market['produce'];
  const oliveOil = world.market['olive_oil'];
  assert.equal(
    produce.currentPriceCents < Math.round(produce.basePriceCents * 2.8),
    true,
    `Expected produce (${produce.currentPriceCents}) below 2.8x ceiling`
  );
  assert.equal(
    oliveOil.currentPriceCents < Math.round(oliveOil.basePriceCents * 2.8),
    true,
    `Expected olive_oil (${oliveOil.currentPriceCents}) below 2.8x ceiling`
  );
  assert.equal(
    (produce.daysAtPriceLimit ?? 0) < 25,
    true,
    `Expected produce daysAtPriceLimit (${produce.daysAtPriceLimit}) < 25 over 90 days`
  );
  assert.equal(
    (oliveOil.daysAtPriceLimit ?? 0) < 25,
    true,
    `Expected olive_oil daysAtPriceLimit (${oliveOil.daysAtPriceLimit}) < 25 over 90 days`
  );
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('27. business dailyRentCents is deducted each day and transferred to the real landlord account', () => {
  const world = makeTestWorld(10027);
  const biz = world.businesses['biz_fulton_warehouse'];
  assert.ok(biz);
  assert.equal(biz.dailyRentCents > 0, true);
  assert.equal(biz.landlordAccountId, 'org:org_romano');

  const romanoBefore = world.organizations['org_romano'].treasuryCents;
  advanceSimulationTime(world, 24 * 60);
  assert.equal(biz.lastDailyRentPaidCents, biz.dailyRentCents);
  assert.notEqual(world.organizations['org_romano'].treasuryCents, romanoBefore);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('28. business funds stay strictly separate from personal cash and shortfalls never auto-spend personal cash', () => {
  const world = makeTestWorld(10028);
  recordTransaction(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_bank',
    amountCents: 1200000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Reserve',
    description: 'Property capital',
  });
  const buy = purchaseProperty(world, 'prop_halsted_grocer');
  assert.equal(buy.ok, true);

  const biz = world.businesses['biz_halsted_grocer'];
  // Empty business stock and zero out business operating funds so it runs a deficit
  biz.inputStock = 0;
  if (biz.operatingFundsCents > 0) {
    withdrawBusinessFunds(world, biz.operatingFundsCents, 'player_bank');
  }
  assert.equal(biz.operatingFundsCents, 0);

  const personalCashBefore = world.accounts.player_cash;
  const personalBankBefore = world.accounts.player_bank;
  const obligationsTonight = getUpcomingObligationsBreakdown(world).totalCents;

  advanceSimulationTime(world, 24 * 60);

  // Personal accounts should ONLY have paid nightly personal bills (+ tiny bank interest), NOT business payroll/rent
  const bankInterestTolerance = 500;
  const totalPersonalBefore = personalCashBefore + personalBankBefore;
  const totalPersonalAfter = world.accounts.player_cash + world.accounts.player_bank;
  const personalDrop = totalPersonalBefore - totalPersonalAfter;
  assert.equal(
    personalDrop <= obligationsTonight + bankInterestTolerance,
    true,
    `Personal accounts dropped ${personalDrop}c vs nightly bills ${obligationsTonight}c — business leaked into personal funds!`
  );
  // Unpaid business costs recorded as business arrears debt
  assert.equal(
    world.debts.some((d) => d.obligationType === 'business_payroll' || d.obligationType === 'business_rent'),
    true
  );
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('29. explicit contributeBusinessCapital and withdrawBusinessFunds balance with zero reconciliation drift', () => {
  const world = makeTestWorld(10029);
  recordTransaction(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_bank',
    amountCents: 1200000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Reserve',
    description: 'Capital',
  });
  purchaseProperty(world, 'prop_halsted_grocer');

  const biz = world.businesses['biz_halsted_grocer'];
  const cashBefore = world.accounts.player_cash;
  const bizBefore = biz.operatingFundsCents;

  const contrib = contributeBusinessCapital(world, biz.id, 30000, 'player_cash');
  assert.equal(contrib.ok, true);
  assert.equal(world.accounts.player_cash, cashBefore - 30000);
  assert.equal(biz.operatingFundsCents, bizBefore + 30000);
  assert.equal(world.accounts.player_business_funds, biz.operatingFundsCents);

  const draw = withdrawBusinessFunds(world, 20000, 'player_bank');
  assert.equal(draw.ok, true);
  assert.equal(biz.operatingFundsCents, bizBefore + 10000);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('30. sustained business insolvency closes business permanently, lays off player, and clears occupancy & offers', () => {
  const world = makeTestWorld(10030);
  // Employ player at Halsted Grocer
  const emp = acceptEmployment(world, 'prop_halsted_grocer');
  assert.equal(emp.ok, true);
  assert.equal(world.player.employment?.propertyId, 'prop_halsted_grocer');

  // Starve Halsted Grocer of stock & cash so it hits insolvency closure
  const biz = world.businesses['biz_halsted_grocer'];
  const prop = world.properties['prop_halsted_grocer'];
  biz.inputStock = 0;
  // Drain its funds cleanly to external sector so reconciliation stays 0
  if (biz.operatingFundsCents > 0) {
    executeTransfer(world, {
      sourceAccount: `biz:${biz.id}`,
      destinationAccount: 'external_consumer_sector',
      amountCents: biz.operatingFundsCents,
      category: 'business_expense',
      associatedEntityId: biz.id,
      associatedEntityName: biz.name,
      description: 'Test insolvency drain',
      recordInPlayerLedger: false,
    });
  }
  // Keep player solvent so test isolates business insolvency
  recordTransaction(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_bank',
    amountCents: 200000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Reserve',
    description: 'Player buffer',
  });

  advanceSimulationTime(world, 6 * 24 * 60);
  assert.equal(biz.isOpen, false);
  assert.equal(biz.closureStatus, 'insolvent_closed');
  assert.equal(prop.occupancyPct, 0);
  assert.equal(prop.jobOpening, null);
  assert.equal(prop.activeOffer, null);
  assert.equal(world.player.employment, null, 'Player employed at closed business must be laid off');
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('31. recurring rent arrears consolidate into a single DebtRecord over 30+ unpaid days', () => {
  const world = makeTestWorld(10031);
  // Drain player cash cleanly to $0 so rent & living bills cannot be paid
  executeTransfer(world, {
    sourceAccount: 'player_cash',
    destinationAccount: 'external_consumer_sector',
    amountCents: world.accounts.player_cash,
    category: 'bills',
    associatedEntityId: 'test',
    associatedEntityName: 'Test Drain',
    description: 'Empty pocket for arrears test',
  });

  advanceSimulationTime(world, 35 * 24 * 60);
  const rentDebts = world.debts.filter((d) => d.obligationType === 'rent_arrears');
  const livingDebts = world.debts.filter((d) => d.obligationType === 'living_arrears');
  assert.equal(rentDebts.length <= 2, true, `Expected consolidated rent arrears, found ${rentDebts.length}`);
  assert.equal(livingDebts.length, 1, `Expected 1 consolidated living arrears row, found ${livingDebts.length}`);
  assert.equal(world.debts.length <= 4, true, `Total debt rows (${world.debts.length}) must stay bounded`);
  assert.equal(world.accounts.player_debts > 0, true);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('32. distinct private loans remain separate debt records and are never merged into rent arrears', () => {
  const world = createNewWorld({
    firstName: 'Marco',
    lastName: 'Rinaldi',
    nickname: 'Rico',
    gender: 'Male',
    age: 31,
    backgroundId: 'family_connection',
    homeNeighborhoodId: 'west_loop',
    strengthTrait: 'Word Is Bond',
    weaknessTrait: 'Proud Streak',
    portraitId: 'broker',
    seed: 10032,
  });
  // Drain cash to trigger rent & living arrears alongside existing initial family loan
  executeTransfer(world, {
    sourceAccount: 'player_cash',
    destinationAccount: 'external_consumer_sector',
    amountCents: world.accounts.player_cash,
    category: 'bills',
    associatedEntityId: 'test',
    associatedEntityName: 'Test Drain',
    description: 'Drain for loan separation test',
  });

  advanceSimulationTime(world, 5 * 24 * 60);
  const personalLoans = world.debts.filter((d) => d.obligationType === 'personal_loan');
  const rentDebts = world.debts.filter((d) => d.obligationType === 'rent_arrears');
  assert.equal(personalLoans.length, 1, 'Starting family loan must remain a distinct DebtRecord');
  assert.equal(rentDebts.length, 1, 'Rent arrears must stay consolidated in its own DebtRecord');
  assert.notEqual(personalLoans[0].id, rentDebts[0].id);
});

test('33. staged eviction moves player to boarding room while preserving arrears and leaving unrelated assets untouched', () => {
  const world = makeTestWorld(10033);
  // Give player an unpledged watch possession first
  world.player.possessions.push({
    id: 'pos_hamilton_watch',
    name: 'Gold-Filled Hamilton Dress Watch',
    category: 'watch',
    purchaseValueCents: 38000,
    dailyUpkeepCents: 0,
    statusBonus: 6,
    storageBonusUnits: 0,
    condition: 100,
    description: 'Unpledged heirloom watch.',
  });

  // Drain cash so rent goes unpaid for 12 days (past 10-day eviction threshold)
  executeTransfer(world, {
    sourceAccount: 'player_cash',
    destinationAccount: 'external_consumer_sector',
    amountCents: world.accounts.player_cash,
    category: 'bills',
    associatedEntityId: 'test',
    associatedEntityName: 'Test Drain',
    description: 'Drain for eviction test',
  });

  advanceSimulationTime(world, 12 * 24 * 60);
  assert.equal(world.player.housingTier, 'boarding_room');
  assert.equal(world.player.dailyRentCents, GAME_CONFIG.boardingRoomDailyRentCents);
  assert.equal((world.player.evictedCount ?? 0) >= 1, true);
  // Unpaid arrears must be preserved (not forgiven)
  assert.equal(world.accounts.player_debts > 0, true);
  // Unpledged personal possession must NOT be seized on eviction
  assert.equal(
    world.player.possessions.some((p) => p.id === 'pos_hamilton_watch'),
    true,
    'Unrelated possession must remain untouched by landlord eviction'
  );
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('34. secured loan default repossesses only the explicitly pledged collateral asset', () => {
  const world = makeTestWorld(10034);
  world.player.possessions.push(
    {
      id: 'pos_cargo_van_1981',
      name: '1981 Ford Econoline Cargo Van',
      category: 'vehicle',
      purchaseValueCents: 240000,
      dailyUpkeepCents: 600,
      statusBonus: 4,
      storageBonusUnits: 18,
      condition: 100,
      description: 'Pledged van',
    },
    {
      id: 'pos_hamilton_watch',
      name: 'Gold-Filled Hamilton Dress Watch',
      category: 'watch',
      purchaseValueCents: 38000,
      dailyUpkeepCents: 0,
      statusBonus: 6,
      storageBonusUnits: 0,
      condition: 100,
      description: 'Unpledged watch',
    }
  );

  // Add a secured loan explicitly pledging ONLY the cargo van, already past due
  world.debts.push({
    id: 'debt_secured_van_test',
    creditorId: 'npc_romano_broker',
    creditorName: 'Sal Bellomo',
    debtorId: 'player',
    debtorName: 'Vincent Bellucci',
    obligationType: 'secured_loan',
    principalCents: 150000,
    remainingCents: 150000,
    interestBpsWeekly: 500,
    dueDay: 1,
    originalDueDay: 1,
    mostRecentDueDay: 1,
    reason: 'Secured Van Title Loan',
    termsSummary: 'Secured by 1981 Ford Econoline Cargo Van',
    collateralAssetId: 'pos_cargo_van_1981',
    missedPayments: 1,
    enforcementStage: 'payment_demand',
    status: 'active',
  });

  // Advance 15 days (2 weekly cycles) so missedPayments reaches 3 and default triggers repossession
  advanceSimulationTime(world, 15 * 24 * 60);

  assert.equal(
    world.player.possessions.some((p) => p.id === 'pos_cargo_van_1981'),
    false,
    'Pledged cargo van must be repossessed upon secured loan default'
  );
  assert.equal(
    world.player.possessions.some((p) => p.id === 'pos_hamilton_watch'),
    true,
    'Unpledged Hamilton watch must NOT be seized'
  );
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('35. sellPossession and changeHousingTier enable legitimate financial recovery', () => {
  const world = makeTestWorld(10035);
  recordTransaction(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_bank',
    amountCents: 100000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Test',
    description: 'Funds for watch',
  });
  const bought = buyPossession(world, 'pos_gold_chronograph');
  assert.equal(bought.ok, true);

  const cashBeforeSell = world.accounts.player_cash;
  const sold = sellPossession(world, 'pos_gold_chronograph');
  assert.equal(sold.ok, true);
  assert.equal(world.accounts.player_cash > cashBeforeSell, true);
  assert.equal(world.player.possessions.some((p) => p.id === 'pos_gold_chronograph'), false);

  const down = changeHousingTier(world, 'boarding_room');
  assert.equal(down.ok, true);
  assert.equal(world.player.housingTier, 'boarding_room');
  assert.equal(world.player.dailyRentCents, GAME_CONFIG.boardingRoomDailyRentCents);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('36. unified obligations parity across breakdown, forecast, and midnight settlement', () => {
  const world = makeTestWorld(10036);
  const breakdown = getUpcomingObligationsBreakdown(world);
  const summary = getUpcomingObligations(world);
  const forecast = buildPurchaseForecast(world, 10000, 1);

  assert.equal(summary.totalCents, breakdown.totalCents);
  assert.equal(forecast.upcomingObligationsCents, breakdown.totalCents);
  assert.equal(breakdown.rentCents, world.player.dailyRentCents);
  assert.equal(breakdown.livingCents, GAME_CONFIG.dailyLivingExpenseCents);
  assert.equal(breakdown.nightlyTotalCents, breakdown.rentCents + breakdown.livingCents + breakdown.upkeepCents);
});

test('37. offline catch-up single-bills each day, reconciles to $0.00, and pauses automatic eviction termination', () => {
  const world = makeTestWorld(10037);
  executeTransfer(world, {
    sourceAccount: 'player_cash',
    destinationAccount: 'external_consumer_sector',
    amountCents: world.accounts.player_cash,
    category: 'bills',
    associatedEntityId: 'test',
    associatedEntityName: 'Test Drain',
    description: 'Empty cash before offline absence',
  });

  // 14 real hours = 14 simulated Chicago days (past 10-day eviction threshold!)
  const summary = processOfflineCatchUp(world, world.lastRealTickEpochMs + 14 * 3600 * 1000);
  assert.ok(summary);
  assert.equal(summary!.elapsedDays, 14);
  assert.equal(world.day, 15);
  // Automatic eviction termination MUST be paused during offline catch-up
  assert.equal(world.player.housingTier, 'walkup_apartment');
  assert.equal(
    (world.pendingDecisions ?? []).some((d) => d.category === 'housing_eviction' && !d.resolved),
    true,
    'Offline eviction must be held as an actionable PendingDecision'
  );
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('38. v2 -> v3 save migration consolidates 35 legacy rent rows with exact cent preservation', () => {
  const world = makeTestWorld(10038);
  const legacy = JSON.parse(JSON.stringify(world));
  legacy.saveVersion = 2;
  delete legacy.economicFlowStats;

  // Inject 35 duplicate legacy Alpha 0.1.2 rent debts + 1 separate private loan
  legacy.debts = [];
  let expectedRentTotal = 0;
  for (let d = 1; d <= 35; d++) {
    const amt = 6400;
    expectedRentTotal += amt;
    legacy.debts.push({
      id: `debt_rent_${d}_legacy`,
      creditorId: 'system_landlord',
      creditorName: 'Landlord & Utilities',
      debtorId: 'player',
      debtorName: 'Vincent Bellucci',
      principalCents: amt,
      remainingCents: amt,
      interestBpsWeekly: 0,
      dueDay: d + 3,
      reason: `Unpaid Rent & Daily Bills (Day ${d})`,
      missedPayments: 1,
      status: 'active',
    });
  }
  legacy.debts.push({
    id: 'debt_initial_family',
    creditorId: 'npc_moretti_capo',
    creditorName: 'Marco Ferretti',
    debtorId: 'player',
    debtorName: 'Vincent Bellucci',
    principalCents: 40000,
    remainingCents: 40000,
    interestBpsWeekly: 500,
    dueDay: 14,
    reason: 'Private Loan',
    missedPayments: 0,
    status: 'active',
  });

  const migrated = migrateWorldState(legacy);
  assert.equal(migrated.saveVersion, 3);
  assert.equal(migrated.debts.length, 2, '35 rent rows + 1 private loan must consolidate to exactly 2 rows');
  const totalAfter = migrated.debts.reduce((s, d) => s + d.remainingCents, 0);
  assert.equal(totalAfter, expectedRentTotal + 40000, 'Exact total debt cents must be preserved');
  assert.equal(migrated.accounts.player_debts, expectedRentTotal + 40000);
  assert.equal(reconcileWorldEconomy(migrated).reconciliationDifferenceCents, 0);
});

test('39. property purchase credits real seller account and settles prior operating funds cleanly', () => {
  const world = makeTestWorld(10039);
  recordTransaction(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_bank',
    amountCents: 1500000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Reserve',
    description: 'Deed purchase capital',
  });

  const prop = world.properties['prop_halsted_grocer'];
  const sellerNpc = world.npcs[prop.ownerId];
  assert.ok(sellerNpc);
  const sellerBefore = sellerNpc.cashCents;
  const bizBefore = world.businesses['biz_halsted_grocer'].operatingFundsCents;

  const res = purchaseProperty(world, 'prop_halsted_grocer');
  assert.equal(res.ok, true);
  assert.equal(sellerNpc.cashCents, sellerBefore + prop.valueCents + Math.max(0, bizBefore));
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('40. production UI contains zero public developer cheats in Modals.tsx and App.tsx', () => {
  const modalsSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Modals.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const forbidden = [
    '+$5,000 Test Capital',
    'Open Alpha Simulation Audit Tools',
    'Test Warrant & Prison',
    'onDebugAddCash',
    'onDebugAdvanceDays',
    'onDebugTriggerPrison',
  ];
  for (const token of forbidden) {
    assert.equal(modalsSrc.includes(token), false, `Modals.tsx must not contain ${token}`);
    assert.equal(appSrc.includes(token), false, `App.tsx must not contain ${token}`);
  }
});

// ============================================================================
// ALPHA 0.1.3a — ECONOMIC RELIABILITY PATCH REGRESSION TESTS (41–61)
// ============================================================================

test('41. exhausted property offer cannot settle through an existing active negotiation (Moretti Imports olive oil)', () => {
  const world = makeTestWorld(10041);
  // Give player enough cash to buy all 6 units of olive oil from Moretti Imports
  executeTransfer(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_cash',
    amountCents: 100000,
    category: 'employment',
    associatedEntityId: 'test_seed',
    associatedEntityName: 'Test Seed',
    description: 'Working capital for olive oil test',
  });
  const prop = world.properties['prop_moretti_imports'];
  assert.ok(prop?.activeOffer, 'Moretti Imports must have initial olive oil offer');
  const offer = prop.activeOffer!;
  assert.equal(offer.commodityId, 'olive_oil');
  assert.equal(offer.quantityAvailable, 6);

  // 1. Start negotiation on Moretti Imports olive oil offer
  const session = startNegotiation(world, {
    npcId: offer.brokerNpcId,
    kind: 'trade_buy',
    propertyId: prop.id,
    commodityId: offer.commodityId,
    quantity: 1,
    basePriceCents: offer.unitPriceCents,
  });
  assert.ok(session, 'Negotiation session should start on live offer');
  assert.equal(session!.offerId, offer.id);
  assert.equal(session!.offerVersion, offer.offerVersion ?? 1);

  // 2. Exhaust the offer via direct purchase of all 6 units
  const directRes = buyCommodity(world, {
    commodityId: offer.commodityId,
    quantity: 6,
    unitPriceCents: offer.unitPriceCents,
    expectedOfferId: offer.id,
    expectedOfferVersion: offer.offerVersion ?? 1,
    expectedUnitPriceCents: offer.unitPriceCents,
    sellerId: offer.brokerNpcId,
    sellerName: prop.ownerName,
    counterpartyAccountId: offer.counterpartyAccountId,
    propertyId: prop.id,
  });
  assert.equal(directRes.ok, true);
  assert.equal(prop.activeOffer, null, 'Offer must be cleared once exhausted');

  const cashBefore = world.accounts.player_cash;
  const invBefore = world.inventory.find((i) => i.commodityId === 'olive_oil')?.quantity ?? 0;
  const minsBefore = world.totalMinutesElapsed;

  // 3. Attempt to accept the original negotiation — MUST BE REJECTED
  const negRes = evaluateNegotiationMove(world, session!, 'accept');
  assert.equal(negRes.completedTrade, false, 'Exhausted offer must never settle via negotiation');
  assert.equal(negRes.session.status, 'rejected', 'Stale negotiation must close as rejected');
  assert.equal(world.accounts.player_cash, cashBefore, 'Player cash must remain unchanged');
  assert.equal(
    world.inventory.find((i) => i.commodityId === 'olive_oil')?.quantity ?? 0,
    invBefore,
    'No extra olive oil units may be created'
  );
  assert.equal(world.totalMinutesElapsed, minsBefore, 'Rejected negotiation must not consume handling time');
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('42. replaced property offer (new offerId or offerVersion) invalidates an active negotiation', () => {
  const world = makeTestWorld(10042);
  executeTransfer(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_cash',
    amountCents: 100000,
    category: 'employment',
    associatedEntityId: 'test_seed',
    associatedEntityName: 'Test Seed',
    description: 'Capital for replaced offer test',
  });
  const prop = world.properties['prop_moretti_imports'];
  const origOffer = prop.activeOffer!;
  const session = startNegotiation(world, {
    npcId: origOffer.brokerNpcId,
    kind: 'trade_buy',
    propertyId: prop.id,
    commodityId: origOffer.commodityId,
    quantity: 2,
    basePriceCents: origOffer.unitPriceCents,
  });
  assert.ok(session);

  // Replace the property offer with a new offerVersion and offerId
  prop.activeOffer = {
    ...origOffer,
    id: `${origOffer.id}_replaced`,
    offerVersion: (origOffer.offerVersion ?? 1) + 1,
    unitPriceCents: origOffer.unitPriceCents + 1200,
  };

  const cashBefore = world.accounts.player_cash;
  const res = evaluateNegotiationMove(world, session!, 'accept');
  assert.equal(res.completedTrade, false, 'Replaced offer must invalidate prior negotiation');
  assert.equal(res.session.status, 'rejected');
  assert.equal(world.accounts.player_cash, cashBefore);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('43. valid negotiated counteroffer price settles cleanly at the agreed negotiated unit price', () => {
  const world = makeTestWorld(10043);
  executeTransfer(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_cash',
    amountCents: 100000,
    category: 'employment',
    associatedEntityId: 'test_seed',
    associatedEntityName: 'Test Seed',
    description: 'Capital for counteroffer test',
  });
  const prop = world.properties['prop_moretti_imports'];
  const offer = prop.activeOffer!;
  // Boost negotiation skill & trust slightly so a reasonable counteroffer is accepted
  world.player.skills.negotiation.value = 45;
  const broker = world.npcs[offer.brokerNpcId];
  broker.relationshipToPlayer.trust = 25;

  const session = startNegotiation(world, {
    npcId: offer.brokerNpcId,
    kind: 'trade_buy',
    propertyId: prop.id,
    commodityId: offer.commodityId,
    quantity: 2,
    basePriceCents: offer.unitPriceCents,
  });
  assert.ok(session);

  // Counter slightly below ask (within acceptable concession), then accept to shake hands
  const proposedUnit = offer.unitPriceCents - 300;
  const counterRes = evaluateNegotiationMove(world, session!, 'counter', proposedUnit);
  assert.equal(counterRes.completedTrade, false, 'Counteroffer awaits player confirmation to close');
  assert.equal(counterRes.session.currentOfferCents, proposedUnit, 'NPC should agree to the counteroffer price');

  const cashBefore = world.accounts.player_cash;
  const res = evaluateNegotiationMove(world, counterRes.session, 'accept');
  assert.equal(res.completedTrade, true, 'Accepting agreed counteroffer should settle cleanly');
  assert.equal(res.session.settled, true);
  assert.equal(world.accounts.player_cash, cashBefore - proposedUnit * 2);
  assert.equal(world.inventory.find((i) => i.commodityId === 'olive_oil')?.quantity, 2);
  assert.equal(prop.activeOffer?.quantityAvailable, 4, 'Live property offer stock must decrement by 2');
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('44. negotiated purchase consumes handling time exactly once', () => {
  const world = makeTestWorld(10044);
  executeTransfer(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_cash',
    amountCents: 100000,
    category: 'employment',
    associatedEntityId: 'test_seed',
    associatedEntityName: 'Test Seed',
    description: 'Capital for buy handling time test',
  });
  const prop = world.properties['prop_moretti_imports'];
  const offer = prop.activeOffer!;
  const session = startNegotiation(world, {
    npcId: offer.brokerNpcId,
    kind: 'trade_buy',
    propertyId: prop.id,
    commodityId: offer.commodityId,
    quantity: 2,
    basePriceCents: offer.unitPriceCents,
  });
  assert.ok(session);

  const expectedMins =
    prop.neighborhoodId === world.player.currentNeighborhoodId
      ? GAME_CONFIG.tradeSameDistrictMinutes
      : GAME_CONFIG.tradeCrossDistrictMinutes;
  const minsBefore = world.totalMinutesElapsed;

  const res = evaluateNegotiationMove(world, session!, 'accept');
  assert.equal(res.completedTrade, true);
  assert.equal(res.session.handlingMinutes, expectedMins);
  assert.equal(
    world.totalMinutesElapsed - minsBefore,
    expectedMins,
    'Negotiated purchase must advance clock by exact single handling duration'
  );
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('45. negotiated sale consumes handling time exactly once', () => {
  const world = makeTestWorld(10045);
  // Seed player with 2 units of produce and free storage room at Halsted Corner Grocer
  const grocerBiz = world.businesses['biz_halsted_grocer'];
  grocerBiz.inputStock = 18; // capacity 24 -> 6 free units
  world.inventory.push({
    commodityId: 'produce',
    quantity: 2,
    unitCostCents: 3500,
    locationPropertyId: world.player.residencePropertyId,
  });

  const prop = world.properties['prop_halsted_grocer'];
  const offer = prop.activeOffer!;
  assert.equal(offer.side, 'buy_from_player');

  const session = startNegotiation(world, {
    npcId: offer.brokerNpcId,
    kind: 'trade_sell',
    propertyId: prop.id,
    commodityId: offer.commodityId,
    quantity: 2,
    basePriceCents: offer.unitPriceCents,
  });
  assert.ok(session);

  const expectedMins =
    prop.neighborhoodId === world.player.currentNeighborhoodId
      ? GAME_CONFIG.tradeSameDistrictMinutes
      : GAME_CONFIG.tradeCrossDistrictMinutes;
  const minsBefore = world.totalMinutesElapsed;

  const res = evaluateNegotiationMove(world, session!, 'accept');
  assert.equal(res.completedTrade, true);
  assert.equal(
    world.totalMinutesElapsed - minsBefore,
    expectedMins,
    'Negotiated sale must advance clock by exact single handling duration'
  );
  assert.equal(grocerBiz.inputStock, 20, 'Business inputStock must increase by exact delivered quantity');
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('46. completed negotiation cannot settle twice even if stale session object is replayed', () => {
  const world = makeTestWorld(10046);
  executeTransfer(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_cash',
    amountCents: 100000,
    category: 'employment',
    associatedEntityId: 'test_seed',
    associatedEntityName: 'Test Seed',
    description: 'Capital for duplicate replay test',
  });
  const prop = world.properties['prop_moretti_imports'];
  const offer = prop.activeOffer!;
  const originalSession = startNegotiation(world, {
    npcId: offer.brokerNpcId,
    kind: 'trade_buy',
    propertyId: prop.id,
    commodityId: offer.commodityId,
    quantity: 1,
    basePriceCents: offer.unitPriceCents,
  })!;
  // Clone pre-settlement session to simulate a UI double-click / replay attack
  const staleCopy = JSON.parse(JSON.stringify(originalSession));

  const first = evaluateNegotiationMove(world, originalSession, 'accept');
  assert.equal(first.completedTrade, true);
  const cashAfterFirst = world.accounts.player_cash;
  const qtyAfterFirst = world.inventory.find((i) => i.commodityId === 'olive_oil')?.quantity ?? 0;
  const minsAfterFirst = world.totalMinutesElapsed;

  // Replay using updated session
  const second = evaluateNegotiationMove(world, first.session, 'accept');
  assert.equal(second.completedTrade, false);
  // Replay using stale pre-settlement clone (same settlementTxId)
  const third = evaluateNegotiationMove(world, staleCopy, 'accept');
  assert.equal(third.completedTrade, false);

  assert.equal(world.accounts.player_cash, cashAfterFirst);
  assert.equal(world.inventory.find((i) => i.commodityId === 'olive_oil')?.quantity ?? 0, qtyAfterFirst);
  assert.equal(world.totalMinutesElapsed, minsAfterFirst);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('47. selling to a business with full storage (Halsted Corner Grocer 24/24) rejects before payment or stock loss', () => {
  const world = makeTestWorld(10047);
  const prop = world.properties['prop_halsted_grocer'];
  const biz = world.businesses['biz_halsted_grocer'];
  // Fill business storage to exact capacity (24/24)
  biz.inputStock = biz.storageCapacity;
  assert.equal(biz.inputStock, 24);
  assert.equal(biz.storageCapacity, 24);

  world.inventory.push({
    commodityId: 'produce',
    quantity: 4,
    unitCostCents: 3500,
    locationPropertyId: world.player.residencePropertyId,
  });

  const offer = prop.activeOffer!;
  const preview = buildTradePreview(world, {
    side: 'sell',
    commodityId: 'produce',
    quantity: 4,
    unitPriceCents: offer.unitPriceCents,
    propertyId: prop.id,
  });
  assert.equal(preview.canExecute, false, 'TradePreview must block delivery when buyer storage is full');

  const playerCashBefore = world.accounts.player_cash;
  const bizFundsBefore = biz.operatingFundsCents;
  const offerQtyBefore = offer.quantityAvailable;

  const res = sellCommodity(world, {
    commodityId: 'produce',
    quantity: 4,
    unitPriceCents: offer.unitPriceCents,
    expectedOfferId: offer.id,
    expectedOfferVersion: offer.offerVersion ?? 1,
    expectedUnitPriceCents: offer.unitPriceCents,
    buyerId: offer.brokerNpcId,
    buyerName: prop.ownerName,
    counterpartyAccountId: offer.counterpartyAccountId,
    propertyId: prop.id,
  });

  assert.equal(res.ok, false, 'Delivery to full business storage must be rejected');
  assert.equal(world.accounts.player_cash, playerCashBefore, 'Player must not be paid');
  assert.equal(biz.operatingFundsCents, bizFundsBefore, 'Business funds must not be deducted');
  assert.equal(biz.inputStock, 24, 'Business inputStock must remain 24');
  assert.equal(
    world.inventory.find((i) => i.commodityId === 'produce')?.quantity,
    4,
    'Player inventory must remain completely intact (zero destroyed goods)'
  );
  assert.equal(offer.quantityAvailable, offerQtyBefore, 'Offer quantity must not be mutated');
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('48. delivery fitting available business storage capacity (20/24 + 4) transfers exact quantity with zero loss', () => {
  const world = makeTestWorld(10048);
  const prop = world.properties['prop_halsted_grocer'];
  const biz = world.businesses['biz_halsted_grocer'];
  biz.inputStock = 20; // exactly 4 units of room left
  const offer = prop.activeOffer!;

  world.inventory.push({
    commodityId: 'produce',
    quantity: 4,
    unitCostCents: 3500,
    locationPropertyId: world.player.residencePropertyId,
  });

  const playerCashBefore = world.accounts.player_cash;
  const bizFundsBefore = biz.operatingFundsCents;

  const res = sellCommodity(world, {
    commodityId: 'produce',
    quantity: 4,
    unitPriceCents: offer.unitPriceCents,
    expectedOfferId: offer.id,
    expectedOfferVersion: offer.offerVersion ?? 1,
    expectedUnitPriceCents: offer.unitPriceCents,
    buyerId: offer.brokerNpcId,
    buyerName: prop.ownerName,
    counterpartyAccountId: offer.counterpartyAccountId,
    propertyId: prop.id,
  });

  assert.equal(res.ok, true);
  assert.equal(biz.inputStock, 24, 'Exact 4 units must arrive in business storage');
  assert.equal(world.inventory.find((i) => i.commodityId === 'produce'), undefined);
  assert.equal(world.accounts.player_cash, playerCashBefore + offer.unitPriceCents * 4);
  assert.equal(biz.operatingFundsCents, bizFundsBefore - offer.unitPriceCents * 4);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('49. property wholesale sell_to_player offers deplete real physical merchandiseStock and never fabricate phantom units', () => {
  const world = makeTestWorld(10049);
  executeTransfer(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_cash',
    amountCents: 200000,
    category: 'employment',
    associatedEntityId: 'test_seed',
    associatedEntityName: 'Test Seed',
    description: 'Capital for wholesale stock conservation test',
  });

  const prop = world.properties['prop_fulton_cold_storage'];
  const offer = prop.activeOffer!;
  assert.equal(offer.side, 'sell_to_player');
  const initialMerch = prop.merchandiseStock?.[offer.commodityId] ?? 0;
  assert.equal(initialMerch, offer.quantityAvailable, 'Initial property merchandiseStock must back offer quantity');

  const buy3 = buyCommodity(world, {
    commodityId: offer.commodityId,
    quantity: 3,
    unitPriceCents: offer.unitPriceCents,
    expectedOfferId: offer.id,
    expectedOfferVersion: offer.offerVersion ?? 1,
    expectedUnitPriceCents: offer.unitPriceCents,
    sellerId: offer.brokerNpcId,
    sellerName: prop.ownerName,
    counterpartyAccountId: offer.counterpartyAccountId,
    propertyId: prop.id,
  });
  assert.equal(buy3.ok, true);
  assert.equal(
    prop.merchandiseStock?.[offer.commodityId] ?? 0,
    initialMerch - 3,
    'Physical property merchandiseStock must decrement by exact units sold'
  );
  assert.equal(prop.activeOffer?.quantityAvailable, initialMerch - 3);

  // Attempting to buy more than remaining physical stock must fail
  const overbuy = buyCommodity(world, {
    commodityId: offer.commodityId,
    quantity: initialMerch, // exceeds remaining
    unitPriceCents: offer.unitPriceCents,
    expectedOfferId: offer.id,
    expectedOfferVersion: offer.offerVersion ?? 1,
    expectedUnitPriceCents: offer.unitPriceCents,
    sellerId: offer.brokerNpcId,
    sellerName: prop.ownerName,
    counterpartyAccountId: offer.counterpartyAccountId,
    propertyId: prop.id,
  });
  assert.equal(overbuy.ok, false, 'Cannot purchase more units than backed physical stock');
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('50. trade-credit repayments reach the business that supplied the goods (Fulton Cold Storage, NOT Sal Bellomo)', () => {
  const world = makeTestWorld(10050);
  const fultonProp = world.properties['prop_fulton_cold_storage'];
  const fultonBiz = world.businesses['biz_fulton_warehouse'];
  const sal = world.npcs['npc_romano_broker'];
  const offer = fultonProp.activeOffer!;
  assert.equal(offer.brokerNpcId, 'npc_romano_broker');
  assert.equal(offer.counterpartyAccountId, 'biz:biz_fulton_warehouse');

  const salCashBefore = sal.cashCents;
  const fultonFundsBefore = fultonBiz.operatingFundsCents;

  // Buy 2 units of produce on credit from Fulton Cold Storage via broker Sal Bellomo
  const creditBuy = buyCommodity(world, {
    commodityId: offer.commodityId,
    quantity: 2,
    unitPriceCents: offer.unitPriceCents,
    expectedOfferId: offer.id,
    expectedOfferVersion: offer.offerVersion ?? 1,
    expectedUnitPriceCents: offer.unitPriceCents,
    sellerId: offer.brokerNpcId,
    sellerName: 'Sal Bellomo',
    counterpartyAccountId: offer.counterpartyAccountId,
    propertyId: fultonProp.id,
    onCredit: true,
  });
  assert.equal(creditBuy.ok, true);

  const tradeDebt = world.debts.find((d) => d.obligationType === 'trade_credit');
  assert.ok(tradeDebt, 'Trade credit debt record must be created');
  assert.equal(tradeDebt!.creditorId, 'biz_fulton_warehouse', 'Debt creditorId must be Fulton Cold Storage');
  assert.equal(tradeDebt!.creditorAccountId, 'biz:biz_fulton_warehouse', 'Debt creditorAccountId must be biz account');
  assert.equal(tradeDebt!.representativeNpcId, 'npc_romano_broker', 'Representative broker must remain Sal Bellomo');

  // Repay the trade credit debt in full
  const repayRes = repayDebt(world, tradeDebt!.id, tradeDebt!.remainingCents);
  assert.equal(repayRes.ok, true);
  assert.equal(
    fultonBiz.operatingFundsCents,
    fultonFundsBefore + tradeDebt!.principalCents,
    'Trade-credit repayment must credit Fulton Cold Storage operating funds'
  );
  assert.equal(
    sal.cashCents,
    salCashBefore,
    'Broker Sal Bellomo personal cash must NOT receive business trade-credit repayment'
  );
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('51. organization-backed loan repayments reach the exact organization treasury, not broker personal cash', () => {
  const world = makeTestWorld(10051);
  // Make player trusted with Moretti capo Marco Ferretti so credit_request is approved
  const capo = world.npcs['npc_moretti_capo'];
  capo.relationshipToPlayer.trust = 65;
  capo.relationshipToPlayer.respect = 45;
  world.player.publicReputation = 40;
  world.player.streetReputation = 30;
  const morettiOrg = world.organizations['org_moretti'];
  assert.ok(morettiOrg);

  const orgBefore = morettiOrg.treasuryCents;
  // Drain Marco's personal cash below the loan amount so Moretti Syndicate treasury funds the loan
  if (capo.cashCents > 5000) {
    executeTransfer(world, {
      sourceAccount: `npc:${capo.id}`,
      destinationAccount: 'external_consumer_sector',
      amountCents: capo.cashCents - 5000,
      category: 'bills',
      associatedEntityId: capo.id,
      associatedEntityName: capo.firstName,
      description: 'Leave personal pocket cash below syndicate loan size',
    });
  }
  const capoCashBefore = capo.cashCents;

  const session = startNegotiation(world, {
    npcId: capo.id,
    kind: 'credit_request',
    basePriceCents: 30000,
    quantity: 1,
  })!;
  const res = evaluateNegotiationMove(world, session, 'accept');
  assert.equal(res.completedTrade, true, 'Organization-backed credit request should succeed');
  assert.equal(morettiOrg.treasuryCents, orgBefore - 30000, 'Loan principal must come from Moretti treasury');
  assert.equal(capo.cashCents, capoCashBefore, 'Capo personal cash must not fund org loan');

  const loanDebt = world.debts.find((d) => d.creditorAccountId === 'org:org_moretti');
  assert.ok(loanDebt, 'Debt must record creditorAccountId = org:org_moretti');
  assert.equal(loanDebt!.creditorId, 'org_moretti');
  assert.equal(loanDebt!.representativeNpcId, capo.id);

  // Repay the loan in full
  const repayRes = repayDebt(world, loanDebt!.id, loanDebt!.remainingCents);
  assert.equal(repayRes.ok, true);
  assert.equal(morettiOrg.treasuryCents, orgBefore, 'Repayment must restore Moretti family treasury');
  assert.equal(capo.cashCents, capoCashBefore, 'Capo personal cash must remain untouched');
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('52. explicit external creditor accounts (landlords, consumer sector, labor market) receive their own repayments', () => {
  const world = makeTestWorld(10052);
  executeTransfer(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_cash',
    amountCents: 50000,
    category: 'employment',
    associatedEntityId: 'test_seed',
    associatedEntityName: 'Test Seed',
    description: 'Funds for external debt repayment test',
  });

  const externalTargets = [
    { id: 'external_landlords' as const, name: 'Kowalczyk Realty', type: 'rent_arrears' as const },
    { id: 'external_consumer_sector' as const, name: 'Neighborhood Utilities & Tab', type: 'living_arrears' as const },
    { id: 'external_labor_market' as const, name: 'Union Hiring Hall Advance', type: 'personal_loan' as const },
  ];

  for (const target of externalTargets) {
    const debtId = `debt_ext_${target.id}`;
    world.debts.push({
      id: debtId,
      creditorId: target.id,
      creditorName: target.name,
      creditorAccountId: target.id,
      representativeNpcId: null,
      debtorId: 'player',
      debtorName: 'Vincent Bellucci',
      obligationType: target.type,
      contractOrLeaseId: `ref_${target.id}`,
      principalCents: 5000,
      accruedChargesCents: 0,
      paymentsReceivedCents: 0,
      remainingCents: 5000,
      interestBpsWeekly: 0,
      originalDueDay: world.day + 5,
      mostRecentDueDay: world.day + 5,
      dueDay: world.day + 5,
      nextReviewDay: world.day + 5,
      reason: `Test obligation to ${target.name}`,
      missedPayments: 0,
      status: 'active',
    });

    const outBefore = world.economicFlowStats?.outflowsBySector[target.id] ?? 0;
    const repay = repayDebt(world, debtId, 5000);
    assert.equal(repay.ok, true);
    assert.equal(
      world.economicFlowStats?.outflowsBySector[target.id],
      outBefore + 5000,
      `Repayment to ${target.id} must route directly to ${target.id} outflow sector`
    );
  }
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('53. unfunded named employers cannot trigger unexplained external_labor_market wage subsidies', () => {
  const world = makeTestWorld(10053);
  const hire = acceptEmployment(world, 'prop_halsted_grocer');
  assert.equal(hire.ok, true);

  // Drain Halsted Corner Grocer operating funds AND Helena Kowalski's personal cash to $0
  const biz = world.businesses['biz_halsted_grocer'];
  const owner = world.npcs[biz.ownerId];
  executeTransfer(world, {
    sourceAccount: `biz:${biz.id}`,
    destinationAccount: 'external_consumer_sector',
    amountCents: biz.operatingFundsCents,
    category: 'bills',
    associatedEntityId: biz.id,
    associatedEntityName: biz.name,
    description: 'Drain business cash to test insolvency',
  });
  executeTransfer(world, {
    sourceAccount: `npc:${owner.id}`,
    destinationAccount: 'external_consumer_sector',
    amountCents: owner.cashCents,
    category: 'bills',
    associatedEntityId: owner.id,
    associatedEntityName: owner.firstName,
    description: 'Drain owner cash to test insolvency',
  });

  const laborInflowBefore = world.economicFlowStats?.inflowsBySector['external_labor_market'] ?? 0;
  const playerCashBefore = world.accounts.player_cash;
  const fatigueBefore = world.player.fatigue;
  const shiftsBefore = world.player.employment!.shiftsCompleted;

  const shift = workCurrentShift(world);
  assert.equal(shift.ok, false, 'Insolvent named employer must reject shift instead of using external subsidy');
  assert.equal(shift.wageCents, 0);
  assert.equal(
    world.economicFlowStats?.inflowsBySector['external_labor_market'] ?? 0,
    laborInflowBefore,
    'external_labor_market must NOT subsidize an insolvent named employer'
  );
  assert.equal(world.accounts.player_cash, playerCashBefore);
  assert.equal(world.player.fatigue, fatigueBefore);
  assert.equal(world.player.employment!.shiftsCompleted, shiftsBefore);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('54. unfunded named contract issuers cannot trigger unrelated external_consumer_sector payouts', () => {
  const world = makeTestWorld(10054);
  // Accept Helena Kowalski's produce delivery contract
  const acc = acceptContractFromNpc(world, 'npc_grocer_kowalski');
  assert.equal(acc.ok, true);
  const contract = acc.contract!;
  assert.ok(contract.commodityId && contract.requiredQty, 'Grocer contract must require commodity delivery');

  // Give player the required produce inventory
  world.inventory.push({
    commodityId: contract.commodityId,
    quantity: contract.requiredQty,
    unitCostCents: 3500,
    locationPropertyId: world.player.residencePropertyId,
  });

  // Drain BOTH Helena's business (biz_halsted_grocer) AND Helena's personal cash to $0
  const biz = world.businesses['biz_halsted_grocer'];
  const helena = world.npcs['npc_grocer_kowalski'];
  executeTransfer(world, {
    sourceAccount: `biz:${biz.id}`,
    destinationAccount: 'external_landlords',
    amountCents: biz.operatingFundsCents,
    category: 'rent',
    associatedEntityId: biz.id,
    associatedEntityName: biz.name,
    description: 'Drain Halsted Corner Grocer funds',
  });
  executeTransfer(world, {
    sourceAccount: `npc:${helena.id}`,
    destinationAccount: 'external_landlords',
    amountCents: helena.cashCents,
    category: 'rent',
    associatedEntityId: helena.id,
    associatedEntityName: helena.firstName,
    description: 'Drain Helena personal cash',
  });

  const extConsumerBefore = world.economicFlowStats?.inflowsBySector['external_consumer_sector'] ?? 0;
  const playerCashBefore = world.accounts.player_cash;

  const comp = completeContract(world, contract.id);
  assert.equal(comp.ok, false, 'Unfunded contract issuer must be rejected');
  assert.equal(
    world.economicFlowStats?.inflowsBySector['external_consumer_sector'] ?? 0,
    extConsumerBefore,
    'external_consumer_sector must NEVER silently pay for a named contract issuer'
  );
  assert.equal(world.accounts.player_cash, playerCashBefore);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('55. failed contract settlement preserves player inventory, fatigue, stress, skills, reputation, contract, and promise state', () => {
  const world = makeTestWorld(10055);
  const acc = acceptContractFromNpc(world, 'npc_grocer_kowalski');
  assert.equal(acc.ok, true);
  const contract = acc.contract!;
  assert.ok(contract.commodityId && contract.requiredQty);
  const promise = world.promises.find((p) => p.id === contract.promiseId)!;
  assert.ok(promise);

  world.inventory.push({
    commodityId: contract.commodityId,
    quantity: contract.requiredQty,
    unitCostCents: 3500,
    locationPropertyId: world.player.residencePropertyId,
  });

  // Drain issuer accounts so settlement fails
  const biz = world.businesses['biz_halsted_grocer'];
  const helena = world.npcs['npc_grocer_kowalski'];
  executeTransfer(world, {
    sourceAccount: `biz:${biz.id}`,
    destinationAccount: 'external_landlords',
    amountCents: biz.operatingFundsCents,
    category: 'rent',
    associatedEntityId: biz.id,
    associatedEntityName: biz.name,
    description: 'Drain biz funds',
  });
  executeTransfer(world, {
    sourceAccount: `npc:${helena.id}`,
    destinationAccount: 'external_landlords',
    amountCents: helena.cashCents,
    category: 'rent',
    associatedEntityId: helena.id,
    associatedEntityName: helena.firstName,
    description: 'Drain Helena funds',
  });

  const snapshot = {
    qty: world.inventory.find((i) => i.commodityId === contract.commodityId)?.quantity ?? 0,
    fatigue: world.player.fatigue,
    stress: world.player.stress,
    skills: JSON.parse(JSON.stringify(world.player.skills)),
    publicRep: world.player.publicReputation,
    streetRep: world.player.streetReputation,
    contractStatus: contract.status,
    promiseStatus: promise.status,
    trust: helena.relationshipToPlayer.trust,
    memoriesCount: helena.memories.length,
  };

  const res = completeContract(world, contract.id);
  assert.equal(res.ok, false);
  assert.equal(res.hoursSpent, 0);
  assert.equal(
    world.inventory.find((i) => i.commodityId === contract.commodityId)?.quantity ?? 0,
    snapshot.qty,
    'Inventory must not be consumed on failed settlement'
  );
  assert.equal(world.player.fatigue, snapshot.fatigue);
  assert.equal(world.player.stress, snapshot.stress);
  assert.deepEqual(world.player.skills, snapshot.skills);
  assert.equal(world.player.publicReputation, snapshot.publicRep);
  assert.equal(world.player.streetReputation, snapshot.streetRep);
  assert.equal(contract.status, snapshot.contractStatus);
  assert.equal(promise.status, snapshot.promiseStatus);
  assert.equal(helena.relationshipToPlayer.trust, snapshot.trust);
  assert.equal(helena.memories.length, snapshot.memoriesCount);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('56. $40 cash + $40 bank successfully pays $64 nightly obligations leaving $16 liquid and $0 arrears', () => {
  const world = makeTestWorld(10056);
  // Set up exact $40 cash + $40 bank ($80 total liquid) with $64 nightly obligation ($46 rent + $18 living)
  const drain = world.accounts.player_cash - 8000;
  if (drain > 0) {
    executeTransfer(world, {
      sourceAccount: 'player_cash',
      destinationAccount: 'external_consumer_sector',
      amountCents: drain,
      category: 'bills',
      associatedEntityId: 'setup',
      associatedEntityName: 'Setup',
      description: 'Adjust starting cash to $80',
    });
  }
  const dep = transferBankFunds(world, 'deposit', 4000);
  assert.equal(dep.ok, true);
  assert.equal(world.accounts.player_cash, 4000);
  assert.equal(world.accounts.player_bank, 4000);
  assert.equal(getUpcomingObligations(world).totalCents, 6400);

  // Advance across midnight (1 day)
  advanceSimulationTime(world, 24 * 60);

  const liquidAfter = world.accounts.player_cash + world.accounts.player_bank;
  assert.equal(liquidAfter, 1600, '$80 liquid minus $64 nightly obligations must leave exact $16.00');
  assert.equal(world.accounts.player_debts, 0, 'Zero arrears should be created when combined liquid covers bills');
  assert.equal(world.debts.filter((d) => d.status !== 'paid').length, 0);
  assert.equal(world.player.missedRentDays, 0);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('57. $20 cash + $20 bank pays $40 and records ONLY the unpaid $24 of nightly obligations', () => {
  const world = makeTestWorld(10057);
  const drain = world.accounts.player_cash - 4000;
  if (drain > 0) {
    executeTransfer(world, {
      sourceAccount: 'player_cash',
      destinationAccount: 'external_consumer_sector',
      amountCents: drain,
      category: 'bills',
      associatedEntityId: 'setup',
      associatedEntityName: 'Setup',
      description: 'Adjust starting cash to $40',
    });
  }
  transferBankFunds(world, 'deposit', 2000);
  assert.equal(world.accounts.player_cash, 2000);
  assert.equal(world.accounts.player_bank, 2000);
  assert.equal(getUpcomingObligations(world).totalCents, 6400); // $46 rent + $18 living

  advanceSimulationTime(world, 24 * 60);

  assert.equal(world.accounts.player_cash + world.accounts.player_bank, 0, 'All $40 liquid must be applied');
  assert.equal(world.accounts.player_debts, 2400, 'ONLY the unpaid $24.00 shortfall may become arrears');
  const rentDebt = world.debts.find((d) => d.obligationType === 'rent_arrears');
  const livingDebt = world.debts.find((d) => d.obligationType === 'living_arrears');
  assert.equal(rentDebt?.remainingCents, 600, 'Rent arrears should be exact $6.00 ($46 - $40 paid)');
  assert.equal(livingDebt?.remainingCents, 1800, 'Living arrears should be exact $18.00');
  assert.equal(world.player.missedRentDays, 1);
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('58. partial rent payments record only the unpaid rent arrears and increment missed-rent progression', () => {
  const world = makeTestWorld(10058);
  // Leave player with exactly $30 cash and $0 bank against $46 daily rent + $18 living
  executeTransfer(world, {
    sourceAccount: 'player_cash',
    destinationAccount: 'external_consumer_sector',
    amountCents: world.accounts.player_cash - 3000,
    category: 'bills',
    associatedEntityId: 'setup',
    associatedEntityName: 'Setup',
    description: 'Leave $30 cash for partial rent test',
  });

  advanceSimulationTime(world, 24 * 60);

  // Player's residential landlord received the exact $30.00 partial rent payment
  const playerRentEntry = world.ledger.find(
    (e) =>
      e.category === 'rent' &&
      e.sourceAccount === 'player_cash' &&
      e.destinationAccount === 'external_landlords'
  );
  assert.ok(playerRentEntry, 'Partial residential rent ledger entry must exist');
  assert.equal(
    playerRentEntry!.amountCents,
    3000,
    'Residential landlord must receive the exact $30.00 partial rent payment'
  );
  const rentDebt = world.debts.find((d) => d.obligationType === 'rent_arrears');
  assert.ok(rentDebt);
  assert.equal(rentDebt!.remainingCents, 1600, 'Only the $16.00 unpaid rent remainder should become rent arrears');
  assert.equal(world.player.missedRentDays, 1, 'Partial unpaid rent must still advance missedRentDays');
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('59. debt extension fee negotiated via representative broker routes to the actual business creditor account', () => {
  const world = makeTestWorld(10059);
  const fultonProp = world.properties['prop_fulton_cold_storage'];
  const fultonBiz = world.businesses['biz_fulton_warehouse'];
  const sal = world.npcs['npc_romano_broker'];
  const offer = fultonProp.activeOffer!;

  // Create trade credit owed to Fulton Cold Storage via representative Sal Bellomo
  const buyRes = buyCommodity(world, {
    commodityId: offer.commodityId,
    quantity: 2,
    unitPriceCents: offer.unitPriceCents,
    expectedOfferId: offer.id,
    expectedOfferVersion: offer.offerVersion ?? 1,
    expectedUnitPriceCents: offer.unitPriceCents,
    sellerId: offer.brokerNpcId,
    sellerName: 'Sal Bellomo',
    counterpartyAccountId: offer.counterpartyAccountId,
    propertyId: fultonProp.id,
    onCredit: true,
  });
  assert.equal(buyRes.ok, true);

  const fultonBefore = fultonBiz.operatingFundsCents;
  const salBefore = sal.cashCents;
  const debt = world.debts.find((d) => d.creditorId === 'biz_fulton_warehouse')!;
  const origDue = debt.dueDay;

  const session = startNegotiation(world, {
    npcId: sal.id,
    kind: 'debt_extension',
    basePriceCents: 2500,
    quantity: 1,
  })!;
  const extRes = evaluateNegotiationMove(world, session, 'accept');
  assert.equal(extRes.completedTrade, true);
  assert.equal(debt.dueDay, origDue + 7);
  assert.equal(fultonBiz.operatingFundsCents, fultonBefore + 2500, 'Extension fee must go to Fulton Cold Storage');
  assert.equal(sal.cashCents, salBefore, 'Representative broker personal cash must remain unchanged');
  assert.equal(reconcileWorldEconomy(world).reconciliationDifferenceCents, 0);
});

test('60. updated debt records and v1/v2/v3 saves survive migrateWorldState round-trip with exact creditor ownership', () => {
  const world = makeTestWorld(10060);
  // Add business trade credit, org loan, and external arrears
  world.debts.push(
    {
      id: 'debt_biz_roundtrip',
      creditorId: 'biz_fulton_warehouse',
      creditorName: 'Fulton Cold Storage',
      creditorAccountId: 'biz:biz_fulton_warehouse',
      representativeNpcId: 'npc_romano_broker',
      debtorId: 'player',
      debtorName: 'Vincent Bellucci',
      obligationType: 'trade_credit',
      contractOrLeaseId: 'trade_rt_1',
      principalCents: 7000,
      accruedChargesCents: 0,
      paymentsReceivedCents: 0,
      remainingCents: 7000,
      interestBpsWeekly: 600,
      originalDueDay: 5,
      mostRecentDueDay: 5,
      dueDay: 5,
      nextReviewDay: 5,
      reason: 'Trade credit test',
      missedPayments: 0,
      status: 'active',
    },
    {
      id: 'debt_org_roundtrip',
      creditorId: 'org_moretti',
      creditorName: 'Moretti Syndicate',
      creditorAccountId: 'org:org_moretti',
      representativeNpcId: 'npc_moretti_capo',
      debtorId: 'player',
      debtorName: 'Vincent Bellucci',
      obligationType: 'personal_loan',
      contractOrLeaseId: 'loan_rt_1',
      principalCents: 20000,
      accruedChargesCents: 0,
      paymentsReceivedCents: 0,
      remainingCents: 20000,
      interestBpsWeekly: 800,
      originalDueDay: 8,
      mostRecentDueDay: 8,
      dueDay: 8,
      nextReviewDay: 8,
      reason: 'Family note test',
      missedPayments: 0,
      status: 'active',
    },
    {
      id: 'debt_legacy_no_account',
      creditorId: 'npc_romano_broker',
      creditorName: 'Sal Bellomo',
      debtorId: 'player',
      debtorName: 'Vincent Bellucci',
      obligationType: 'personal_loan',
      principalCents: 5000,
      remainingCents: 5000,
      interestBpsWeekly: 500,
      dueDay: 10,
      reason: 'Legacy v2 personal debt without creditorAccountId',
      missedPayments: 0,
      status: 'active',
    }
  );

  const serialized = JSON.parse(JSON.stringify(world));
  // Simulate a pre-0.1.3a save missing merchandiseStock on properties
  delete serialized.properties['prop_moretti_imports'].merchandiseStock;

  const migrated = migrateWorldState(serialized);
  const bizDebt = migrated.debts.find((d) => d.id === 'debt_biz_roundtrip')!;
  const orgDebt = migrated.debts.find((d) => d.id === 'debt_org_roundtrip')!;
  const legacyDebt = migrated.debts.find((d) => d.id === 'debt_legacy_no_account')!;

  assert.equal(bizDebt.creditorAccountId, 'biz:biz_fulton_warehouse');
  assert.equal(bizDebt.representativeNpcId, 'npc_romano_broker');
  assert.equal(orgDebt.creditorAccountId, 'org:org_moretti');
  assert.equal(orgDebt.representativeNpcId, 'npc_moretti_capo');
  assert.equal(legacyDebt.creditorAccountId, 'npc:npc_romano_broker', 'Legacy NPC debt backfills npc:* without altering ownership');
  assert.equal(
    migrated.properties['prop_moretti_imports'].merchandiseStock?.['olive_oil'],
    migrated.properties['prop_moretti_imports'].activeOffer?.quantityAvailable,
    'Migration backfills physical merchandiseStock from active sell_to_player offer'
  );
  assert.equal(reconcileWorldEconomy(migrated).reconciliationDifferenceCents, 0);
});

test('61. end-to-end reliability suite across trades, credit, contracts, employment, repayment, and combined bills reconciles to exact $0.00', () => {
  const world = makeTestWorld(10061);

  // 1. Work a funded shift
  assert.equal(acceptEmployment(world, 'prop_halsted_grocer').ok, true);
  assert.equal(workCurrentShift(world).ok, true);

  // 2. Buy wholesale on credit from Fulton Cold Storage, then repay business directly
  const fultonProp = world.properties['prop_fulton_cold_storage'];
  const fultonOffer = fultonProp.activeOffer!;
  assert.equal(
    buyCommodity(world, {
      commodityId: fultonOffer.commodityId,
      quantity: 2,
      unitPriceCents: fultonOffer.unitPriceCents,
      expectedOfferId: fultonOffer.id,
      expectedOfferVersion: fultonOffer.offerVersion ?? 1,
      expectedUnitPriceCents: fultonOffer.unitPriceCents,
      sellerId: fultonOffer.brokerNpcId,
      sellerName: 'Sal Bellomo',
      counterpartyAccountId: fultonOffer.counterpartyAccountId,
      propertyId: fultonProp.id,
      onCredit: true,
    }).ok,
    true
  );

  // 3. Negotiate a sale of the 2 produce units to Halsted Corner Grocer (make room first)
  world.businesses['biz_halsted_grocer'].inputStock = 18;
  const grocerProp = world.properties['prop_halsted_grocer'];
  const grocerOffer = grocerProp.activeOffer!;
  const sellSession = startNegotiation(world, {
    npcId: grocerOffer.brokerNpcId,
    kind: 'trade_sell',
    propertyId: grocerProp.id,
    commodityId: grocerOffer.commodityId,
    quantity: 2,
    basePriceCents: grocerOffer.unitPriceCents,
  })!;
  assert.equal(evaluateNegotiationMove(world, sellSession, 'accept').completedTrade, true);

  // 4. Repay Fulton Cold Storage trade credit
  const tcDebt = world.debts.find((d) => d.obligationType === 'trade_credit')!;
  assert.equal(repayDebt(world, tcDebt.id, tcDebt.remainingCents).ok, true);

  // 5. Split cash & bank, then cross 3 days of combined nightly bill settlement
  assert.equal(transferBankFunds(world, 'deposit', Math.floor(world.accounts.player_cash / 2)).ok, true);
  advanceSimulationTime(world, 3 * 24 * 60);

  // 6. Verify exact $0.00 reconciliation across all tracked entities
  const rec = reconcileWorldEconomy(world);
  assert.equal(rec.reconciliationDifferenceCents, 0, 'Every financial flow must reconcile to exact $0.00');
});

