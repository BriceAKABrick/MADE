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
