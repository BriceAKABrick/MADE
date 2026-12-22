import test from 'node:test';
import assert from 'node:assert/strict';
import { createNewWorld } from './worldGen';
import {
  buyCommodity,
  buyPossession,
  sellCommodity,
  transferBankFunds,
  workCurrentShift,
  purchaseProperty,
  restockPlayerBusiness,
  payFamilyKickUp,
  repayDebt,
} from './economy';
import {
  buildPurchaseForecast,
  formatCents,
  getPlayerStorageSummary,
  getUpcomingObligations,
  recordTransaction,
} from './money';
import {
  canAccessNPC,
  converseWithNPC,
  evaluateNegotiationMove,
  getRelationshipLabel,
  requestFamilyAdvancement,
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

test('world generation is deterministic and initializes integer-cent accounts', () => {
  const w1 = makeTestWorld(424242);
  const w2 = makeTestWorld(424242);
  assert.equal(w1.accounts.player_cash, 65000); // Bookkeeper starts with $650.00 = 65000 cents
  assert.equal(Number.isInteger(w1.accounts.player_cash), true);
  assert.equal(Object.keys(w1.neighborhoods).length, 12);
  assert.equal(Object.keys(w1.organizations).length, 5);
  assert.equal(Object.keys(w1.market).length, 8);
  assert.equal(w1.npcs['npc_romano_broker'].personality.greed, w2.npcs['npc_romano_broker'].personality.greed);
  assert.equal(formatCents(124000), '$1,240');
  assert.equal(formatCents(-6000), '-$60');
});

test('purchases deduct exact integer cents, enforce storage limits, and sales remove inventory', () => {
  const world = makeTestWorld();
  // Give enough cash to test storage limit
  recordTransaction(world, {
    sourceAccount: 'system_economy',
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

  // Exceeding remaining storage (capacity 12, used 4 -> only 8 left) must fail!
  const overRes = buyCommodity(world, {
    commodityId: 'lumber', // 2 storage units each -> 5 * 2 = 10 > 8
    quantity: 5,
    unitPriceCents: 11000,
    sellerId: 'npc_caruso_underboss',
    sellerName: 'Paulie Rizzo',
    propertyId: 'prop_south_branch_docks',
  });
  assert.equal(overRes.ok, false);

  // Sale removes inventory and credits exact integer cents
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
});

test('purchase forecast warns on negative projected balance after rent and blocks unfunded purchases', () => {
  const world = makeTestWorld();
  // Cash = $650, Rent tonight = $46 (West Loop), Cost = $620 -> projected = -$16
  const forecast = buildPurchaseForecast(world, 62000, 6);
  assert.equal(forecast.canAffordCash, true);
  assert.equal(forecast.projectedBalanceCents < 0, true);
  assert.equal(forecast.warnings.length > 0, true);

  // Unfunded purchase ($900 > $650) must be rejected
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

test('employment pays exact wages, bank transfers balance, and business ownership consumes stock', () => {
  const world = makeTestWorld();
  const cashBefore = world.accounts.player_cash;
  const shift = workCurrentShift(world);
  assert.equal(shift.ok, true);
  assert.equal(world.accounts.player_cash, cashBefore + shift.wageCents);

  // Bank deposit & withdrawal balance
  const dep = transferBankFunds(world, 'deposit', 20000);
  assert.equal(dep.ok, true);
  assert.equal(world.accounts.player_bank, 20000);

  // Fund & purchase Halsted Corner Grocer ($9,500)
  recordTransaction(world, {
    sourceAccount: 'system_economy',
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

  // Advance 1 day: business must consume inputUnitsPerDay and produce revenue/expenses
  advanceSimulationTime(world, 24 * 60);
  assert.equal(biz.inputStock, stockBefore + 2 - biz.inputUnitsPerDay);
  assert.equal(biz.lastDailyRevenueCents > 0, true);
});

test('NPCs enforce hierarchy access, remember negotiations, and handle family obligations', () => {
  const world = makeTestWorld();

  // Ordinary civilian cannot directly sit down with Vincenzo Moretti (Boss)
  const bossAccess = canAccessNPC(world, world.npcs['npc_moretti_boss']);
  assert.equal(bossAccess.allowed, false);

  // Converse & negotiate with Sal Bellomo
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

  // Insulting lowball creates negative memory & resentment
  const lowball = evaluateNegotiationMove(world, neg!, 'counter', 2000);
  assert.equal(sal.memories.some((m) => m.category === 'deal_failed'), true);
  assert.equal(lowball.completedTrade, false);

  // Sponsor advancement & kick-up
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

test('prison can be entered, played via routines, and exited while outside world continues', () => {
  const world = makeTestWorld();
  const pc = triggerTestPoliceCaseAndWarrant(world);
  pc.sentenceDays = 2;
  enterPrison(world, pc);
  assert.equal(world.prison.isImprisoned, true);

  const startDay = world.day;
  // Day 1 routines (2 required per day)
  performPrisonRoutine(world, 'workshop');
  const r2 = performPrisonRoutine(world, 'library');
  assert.equal(r2.released, false);
  assert.equal(world.day, startDay + 1);
  assert.equal(world.prison.daysServed, 1);

  // Day 2 routines complete sentence & release player
  performPrisonRoutine(world, 'yard');
  const r4 = performPrisonRoutine(world, 'workshop');
  assert.equal(r4.released, true);
  assert.equal(world.prison.isImprisoned, false);
  assert.equal(world.day, startDay + 2);
});

test('30-day deterministic simulation runs cleanly without runaway inflation or duplicate bills', () => {
  const world = makeTestWorld(777888);
  // Give healthy buffer so player stays solvent for full 30-day test
  recordTransaction(world, {
    sourceAccount: 'system_economy',
    destinationAccount: 'player_bank',
    amountCents: 600000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Reserve',
    description: '30-day reserve',
  });

  advanceSimulationTime(world, 30 * 24 * 60);
  assert.equal(world.day, 31);

  // Verify no runaway inflation: all prices stayed strictly within [0.4x, 3.0x] base price
  for (const comm of Object.values(world.market)) {
    assert.equal(Number.isInteger(comm.currentPriceCents), true);
    assert.equal(comm.currentPriceCents >= Math.floor(comm.basePriceCents * 0.4), true);
    assert.equal(comm.currentPriceCents <= Math.ceil(comm.basePriceCents * 3.0), true);
  }

  // Verify exactly one rent charge per day (30 days elapsed -> 30 rent entries)
  const rentEntries = world.ledger.filter((e) => e.category === 'rent');
  assert.equal(rentEntries.length, 30);

  // Verify daily newspapers generated cleanly
  assert.equal(world.newspapers.length >= 15, true);
  assert.equal(world.newspapers[0].day, 31);

  // Verify offline catch-up works without duplicating existing days
  const offline = processOfflineCatchUp(world, world.lastRealTickEpochMs + 3 * 3600 * 1000); // 3 real hrs = 3 game days
  assert.ok(offline);
  assert.equal(offline!.elapsedDays, 3);
  assert.equal(world.day, 34);
});

test('debt repayment reduces outstanding debt ledger accurately', () => {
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
  const res = repayDebt(world, world.debts[0].id, 15000);
  assert.equal(res.ok, true);
  assert.equal(world.accounts.player_debts, 25000);
  assert.equal(world.debts[0].remainingCents, 25000);
});

test('v1 save migration upgrades cleanly to v2 without losing balances or NPC memory', () => {
  const world = makeTestWorld(5151);
  // Simulate a legacy v1 save missing v2 fields
  const legacyRaw = JSON.parse(JSON.stringify(world));
  legacyRaw.saveVersion = 1;
  delete legacyRaw.contracts;
  delete legacyRaw.promises;
  delete legacyRaw.archivedCharacters;
  delete legacyRaw.player.weeksPaidKickUp;

  const migrated = migrateWorldState(legacyRaw);
  assert.equal(migrated.saveVersion, 2);
  assert.deepEqual(migrated.contracts, []);
  assert.deepEqual(migrated.promises, []);
  assert.deepEqual(migrated.archivedCharacters, []);
  assert.equal(migrated.player.weeksPaidKickUp, 0);
  assert.equal(migrated.accounts.player_cash, world.accounts.player_cash);
  assert.equal(Object.keys(migrated.npcs).length, Object.keys(world.npcs).length);
});

test('possessions expand physical storage capacity and match midnight obligation forecasts to the cent', () => {
  const world = makeTestWorld(6161);
  // Fund bank so we can purchase storage lockers & cargo van
  recordTransaction(world, {
    sourceAccount: 'system_economy',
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

  // Verify duplicate purchase is blocked
  const dup = buyPossession(world, 'pos_cargo_van_1981');
  assert.equal(dup.ok, false);

  // Check exact parity between getUpcomingObligations and midnight rent + bills deductions
  const obligations = getUpcomingObligations(world);
  assert.equal(obligations.totalCents > 0, true);
  const ledgerLenBefore = world.ledger.length;

  advanceSimulationTime(world, 24 * 60);
  const newEntries = world.ledger.slice(0, world.ledger.length - ledgerLenBefore);
  const midnightChargesCents = newEntries
    .filter((e) => e.category === 'rent' && e.destinationAccount === 'system_landlord')
    .reduce((sum, e) => sum + e.amountCents, 0);
  // Exact penny match: nightly rent + living + possession upkeep equals forecast totalCents
  assert.equal(midnightChargesCents, obligations.totalCents);
});

test('posting bail deducts exact integer cents, marks warrant bailPaid, and records bail_bond ledger entry', () => {
  const world = makeTestWorld(7171);
  recordTransaction(world, {
    sourceAccount: 'system_economy',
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

  // Cannot post bail twice
  const second = postBail(world, pc.id);
  assert.equal(second.ok, false);
});

test('neighborhood contracts deliver real inventory for payout and record broken promises if missed', () => {
  const world = makeTestWorld(8181);
  const sal = world.npcs['npc_romano_broker'];
  const offer = getAvailableContractForNpc(world, sal.id);
  assert.ok(offer);

  const accept = acceptContractFromNpc(world, sal.id);
  assert.equal(accept.ok, true);
  assert.equal(world.contracts.length, 1);
  assert.equal(world.promises.length, 1);
  const contract = world.contracts[0];

  // Put required cargo into player inventory and complete contract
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

  // Test expired contract failure -> broken promise & negative memory
  const w2 = makeTestWorld(8282);
  recordTransaction(w2, {
    sourceAccount: 'system_economy',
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

test('debt extension negotiation extends due day and Caporegime promotion requires sustained kick-up', () => {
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

  // Caporegime progression check
  const boss = world.npcs['npc_moretti_boss'];
  world.player.organizationId = boss.organizationId;
  world.player.rank = 'Soldier';
  world.player.streetReputation = 70;
  world.player.weeksPaidKickUp = 2; // Not enough yet (needs 4)
  boss.relationshipToPlayer.trust = 72;
  boss.relationshipToPlayer.respect = 70;

  const tooEarly = requestFamilyAdvancement(world, boss.id);
  assert.equal(tooEarly.ok, false);

  world.player.weeksPaidKickUp = 4;
  const promoted = requestFamilyAdvancement(world, boss.id);
  assert.equal(promoted.ok, true);
  assert.equal(world.player.rank, 'Caporegime');
});

test('persistent world succession archives outgoing character while preserving ongoing Chicago state', () => {
  const world = makeTestWorld(9595);
  recordTransaction(world, {
    sourceAccount: 'system_economy',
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

  // World calendar, history, and papers are preserved (Principle #20)
  assert.equal(world.day, dayBeforeSuccession);
  assert.equal(world.newspapers.length, papersBefore);
  assert.equal(world.archivedCharacters.length, 1);
  assert.equal(world.archivedCharacters[0].name, 'Vincent Bellucci');
  assert.equal(world.player.firstName, 'Elena');
  assert.equal(world.player.homeNeighborhoodId, 'little_italy');
  // Outgoing property released back to Chicago estate market
  assert.equal(world.properties['prop_halsted_grocer'].ownerId, 'city_chicago');
  assert.equal(world.properties['prop_halsted_grocer'].forSale, true);
});

