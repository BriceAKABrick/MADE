import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptContractFromNpc, getAvailableContractForNpc } from './contracts';
import { payFamilyKickUp, workCurrentShift } from './economy';
import { recordTransaction } from './money';
import { converseWithNPC, getPromotionProgress, requestFamilyAdvancement } from './npcEngine';
import { migrateWorldState } from './persistence';
import { advanceSimulationTime, processOfflineCatchUp } from './simulation';
import { TUTORIAL_COMPLETE_STEP, noteTutorialAction, setTutorialVisible } from './tutorial';
import type { WorldState } from './types';
import { createNewWorld } from './worldGen';

function makeWorld(): WorldState {
  return createNewWorld(
    {
      firstName: 'Vincent',
      lastName: 'Bellucci',
      nickname: 'Vinny',
      gender: 'Male',
      age: 28,
      backgroundId: 'bookkeeper',
      homeNeighborhoodId: 'west_loop',
      strengthTrait: 'Cool Under Pressure',
      weaknessTrait: 'Slow to Trust',
      portraitId: 'broker',
      worldSeed: 198625,
    } as Parameters<typeof createNewWorld>[0],
    1700000000000
  );
}

function trusted(world: WorldState) {
  const sal = world.npcs['npc_romano_broker'];
  sal.relationshipToPlayer.trust = 80;
  sal.relationshipToPlayer.respect = 60;
  world.player.streetReputation = 90;
  return sal;
}

test('Associate rank needs two family deals', () => {
  const world = makeWorld();
  const sal = trusted(world);
  sal.learnedDealsCount = 1;
  const refused = requestFamilyAdvancement(world, sal.id);
  assert.equal(refused.ok, false);
  assert.match(refused.message, /deals and assignments 1 of 2/);
  assert.equal(world.player.rank, 'Civilian');
  sal.learnedDealsCount = 2;
  assert.equal(requestFamilyAdvancement(world, sal.id).ok, true);
  assert.equal(world.player.rank, 'Associate');
});

test('Soldier and Caporegime need their deals and paid weeks', () => {
  const world = makeWorld();
  const sal = trusted(world);
  sal.learnedDealsCount = 2;
  requestFamilyAdvancement(world, sal.id);
  sal.learnedDealsCount = 6;
  world.player.weeksPaidKickUp = 1;
  assert.equal(requestFamilyAdvancement(world, sal.id).ok, false);
  world.player.weeksPaidKickUp = 2;
  sal.learnedDealsCount = 5;
  assert.equal(requestFamilyAdvancement(world, sal.id).ok, false);
  sal.learnedDealsCount = 6;
  assert.equal(requestFamilyAdvancement(world, sal.id).ok, true);
  assert.equal(world.player.rank, 'Soldier');

  world.player.weeksPaidKickUp = 4;
  sal.learnedDealsCount = 11;
  assert.equal(requestFamilyAdvancement(world, sal.id).ok, false);
  sal.learnedDealsCount = 12;
  assert.equal(requestFamilyAdvancement(world, sal.id).ok, true);
  assert.equal(world.player.rank, 'Caporegime');
  assert.equal(getPromotionProgress(world, sal.id), null);
});

test('A short week can be made good by later full envelopes', () => {
  const world = makeWorld();
  const sal = trusted(world);
  sal.learnedDealsCount = 6;
  requestFamilyAdvancement(world, sal.id);
  recordTransaction(world, {
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_cash',
    amountCents: 5000000,
    category: 'employment',
    associatedEntityId: 'test',
    associatedEntityName: 'Reserve',
    description: 'Reserve',
  });
  world.player.missedKickUpWeeks = 1;
  assert.equal(requestFamilyAdvancement(world, sal.id).ok, false);
  assert.equal(payFamilyKickUp(world, world.player.weeklyKickUpCents).ok, true);
  advanceSimulationTime(world, 7 * 24 * 60);
  assert.equal(world.player.missedKickUpWeeks, 0);
  assert.equal(world.player.weeksPaidKickUp, 1);
});

test('Tutorial actions count in any order', () => {
  const world = makeWorld();
  assert.equal(converseWithNPC(world, 'npc_romano_broker').ok, true);
  assert.equal(world.tutorialStep, 0);
  assert.equal(workCurrentShift(world).ok, true);
  assert.equal(world.tutorialStep, 1);
  noteTutorialAction(world, 'buy_goods');
  assert.equal(world.tutorialStep, 3);
  const issuer = Object.keys(world.npcs).find((id) => getAvailableContractForNpc(world, id)) ?? '';
  assert.equal(acceptContractFromNpc(world, issuer).ok, true);
  assert.equal(world.tutorialStep, TUTORIAL_COMPLETE_STEP);
  setTutorialVisible(world, false);
  setTutorialVisible(world, true);
  assert.equal(world.tutorialStep, 0);
});

test('Older saves keep tutorial progress, and established players are not shown it', () => {
  const early = makeWorld();
  delete early.tutorialDone;
  early.tutorialStep = 1;
  const a = migrateWorldState(early);
  assert.deepEqual(a.tutorialDone, ['work_shift']);
  assert.equal(a.settings.showTutorialHints, true);

  const late = makeWorld();
  delete late.tutorialDone;
  late.day = 40;
  const b = migrateWorldState(late);
  assert.equal(b.tutorialStep, TUTORIAL_COMPLETE_STEP);
  assert.equal(b.settings.showTutorialHints, false);
});

test('Only an absence of a full game day leaves a return summary to show', () => {
  const world = makeWorld();
  assert.ok(processOfflineCatchUp(world, world.lastRealTickEpochMs + 10 * 60_000));
  assert.equal(world.pendingReturnSummary, null);
  processOfflineCatchUp(world, world.lastRealTickEpochMs + 70 * 60_000);
  assert.equal(world.pendingReturnSummary?.elapsedDays, 1);
});
