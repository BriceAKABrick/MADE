import test from 'node:test';
import assert from 'node:assert/strict';
import { createNewWorld } from './worldGen';
import { advanceSimulationTime, enterPrison, triggerTestPoliceCaseAndWarrant } from './simulation';
import { buyCommodity, transferBankFunds } from './economy';
import { getMarketSellQuoteCents, reconcileWorldEconomy } from './money';
import { SaveCoordinator } from './saveCoordinator';
import {
  computeWorldChecksum,
  LEGACY_LOCALSTORAGE_PRIMARY_KEY,
  MemoryStorageAdapter,
  type LegacyStorageSource,
} from './storageAdapter';
import {
  cloneWorldState,
  runPassiveSimulationTick,
  runSafeOfflineCatchUp,
  SimulationClockController,
} from './simulationClock';
import type { WorldState } from './types';

function makeWorld(seed = 198615, startEpoch = 1700000000000): WorldState {
  return createNewWorld(
    {
      firstName: 'Carmine',
      lastName: 'Falcone',
      nickname: 'Mac',
      gender: 'Male',
      age: 31,
      backgroundId: 'bookkeeper',
      homeNeighborhoodId: 'west_loop',
      strengthTrait: 'Sharp Memory for Figures',
      weaknessTrait: 'Slow to Trust',
      portraitId: 'broker',
      seed,
    },
    startEpoch
  );
}

function makeFakeLegacyStorage(initial: Record<string, string> = {}): LegacyStorageSource & {
  data: Map<string, string>;
} {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
  };
}

test('P1. legacy v2 localStorage save migrates safely into async storage and never overwrites newer IndexedDB data', async () => {
  const legacyWorld = makeWorld(198601);
  legacyWorld.saveVersion = 2;
  legacyWorld.day = 4;
  legacyWorld.accounts.player_cash = 91200;
  const legacySource = makeFakeLegacyStorage({
    [LEGACY_LOCALSTORAGE_PRIMARY_KEY]: JSON.stringify(legacyWorld),
  });

  const adapter = new MemoryStorageAdapter();
  const coord = new SaveCoordinator({
    adapter,
    legacySource,
    enableBroadcastChannel: false,
    autosaveDebounceMs: 10,
  });

  const loaded = await coord.loadWorld();
  assert.equal(loaded.ok, true);
  assert.equal(loaded.migratedFromLegacy, true);
  assert.ok(loaded.state);
  assert.equal(loaded.state!.saveVersion, 3);
  assert.equal(loaded.state!.day, 4);
  assert.equal(loaded.state!.accounts.player_cash, 91200);
  // Original legacy key is preserved untouched (non-destructive)
  assert.ok(legacySource.data.has(LEGACY_LOCALSTORAGE_PRIMARY_KEY));

  // Advance world in IndexedDB to Day 12 and save
  advanceSimulationTime(loaded.state!, 8 * 24 * 60);
  const saveRes = await coord.saveNow(loaded.state!);
  assert.equal(saveRes.ok, true);
  assert.equal(saveRes.revision, 2);

  // Reloading in a fresh coordinator with the SAME outdated localStorage must load Day 12 from async storage!
  const coord2 = new SaveCoordinator({
    adapter,
    legacySource,
    enableBroadcastChannel: false,
  });
  const reloaded = await coord2.loadWorld();
  assert.equal(reloaded.ok, true);
  assert.equal(reloaded.migratedFromLegacy, false);
  assert.equal(reloaded.state!.day, 12, 'Outdated localStorage must NEVER overwrite newer IndexedDB data');
  assert.equal(reconcileWorldEconomy(reloaded.state!).reconciliationDifferenceCents, 0);
});

test('P2. failed legacy migration preserves original localStorage and reports error honestly', async () => {
  const legacyWorld = makeWorld(198602);
  const legacySource = makeFakeLegacyStorage({
    [LEGACY_LOCALSTORAGE_PRIMARY_KEY]: JSON.stringify(legacyWorld),
  });
  const adapter = new MemoryStorageAdapter({
    failNextWrites: 5,
    writeErrorCode: 'quota_exceeded',
    writeErrorMessage: 'Quota exceeded during migration.',
  });
  const coord = new SaveCoordinator({
    adapter,
    legacySource,
    enableBroadcastChannel: false,
  });

  const loaded = await coord.loadWorld();
  assert.equal(loaded.ok, false);
  assert.equal(loaded.migratedFromLegacy, false);
  assert.equal(coord.getStatus().phase, 'error');
  assert.ok(legacySource.data.has(LEGACY_LOCALSTORAGE_PRIMARY_KEY));
});

test('P3. storage failure and quota_exceeded never report false success and preserve previous known-good snapshot', async () => {
  const adapter = new MemoryStorageAdapter();
  const coord = new SaveCoordinator({
    adapter,
    legacySource: null,
    enableBroadcastChannel: false,
    maxRetries: 1,
    retryDelayMs: 5,
  });

  const w1 = makeWorld(198603);
  const first = await coord.commitNewWorld(w1);
  assert.equal(first.ok, true);
  assert.equal(first.revision, 1);

  const w2 = cloneWorldState(w1);
  advanceSimulationTime(w2, 24 * 60);
  const second = await coord.saveNow(w2);
  assert.equal(second.ok, true);
  assert.equal(second.revision, 2);

  // Inject QuotaExceededError on next write
  adapter.faults.failNextWrites = 3;
  adapter.faults.writeErrorCode = 'quota_exceeded';
  adapter.faults.writeErrorMessage = 'Storage quota exceeded';

  const w3 = cloneWorldState(w2);
  advanceSimulationTime(w3, 24 * 60);
  const third = await coord.saveNow(w3);
  assert.equal(third.ok, false);
  assert.equal(third.errorCode, 'quota_exceeded');
  assert.equal(coord.getStatus().phase, 'error');
  assert.equal(coord.getStatus().revision, 2, 'Committed revision must NOT advance on failed write');

  // Previous known-good Day 2 snapshot must still be intact and loadable
  adapter.faults.failNextWrites = 0;
  const reloadCoord = new SaveCoordinator({ adapter, legacySource: null, enableBroadcastChannel: false });
  const reloaded = await reloadCoord.loadWorld();
  assert.equal(reloaded.ok, true);
  assert.equal(reloaded.state!.day, 2);
});

test('P4. corrupt primary recovers from backup; corrupt primary + backup reports recovery state without wiping; future schema version is preserved', async () => {
  const adapter = new MemoryStorageAdapter();
  const coord = new SaveCoordinator({ adapter, legacySource: null, enableBroadcastChannel: false });

  const w1 = makeWorld(198604);
  await coord.commitNewWorld(w1);
  const w2 = cloneWorldState(w1);
  advanceSimulationTime(w2, 24 * 60);
  await coord.saveNow(w2); // backup now holds Day 1, primary holds Day 2

  // Corrupt primary slot
  adapter.faults.corruptSlots = new Set(['primary']);
  const recoveryCoord = new SaveCoordinator({ adapter, legacySource: null, enableBroadcastChannel: false });
  const recovered = await recoveryCoord.loadWorld();
  assert.equal(recovered.ok, true);
  assert.equal(recovered.recoveredFromBackup, true);
  assert.equal(recovered.state!.day, 1);

  // Corrupt BOTH primary and backup
  adapter.faults.corruptSlots = new Set(['primary', 'backup']);
  const bothCoord = new SaveCoordinator({ adapter, legacySource: null, enableBroadcastChannel: false });
  const bothRes = await bothCoord.loadWorld();
  assert.equal(bothRes.ok, false);
  assert.equal(bothRes.corruptedBoth, true);
  assert.equal(bothRes.state, null);
  assert.equal(bothCoord.getStatus().phase, 'corrupted');

  // Unsupported future schema version (v99)
  adapter.faults.corruptSlots.clear();
  const futureWorld = makeWorld(198699);
  futureWorld.saveVersion = 99;
  const rawRec = adapter.peekRaw('primary')!;
  adapter.injectExternalRecord('primary', {
    meta: {
      ...rawRec.meta,
      saveVersion: 99,
      checksum: computeWorldChecksum(futureWorld, rawRec.meta.revision, rawRec.meta.worldId),
    },
    payload: futureWorld,
  });
  const futureCoord = new SaveCoordinator({ adapter, legacySource: null, enableBroadcastChannel: false });
  const futureRes = await futureCoord.loadWorld();
  assert.equal(futureRes.ok, false);
  assert.equal(futureRes.unsupportedFutureVersion, 99);
  assert.equal(futureCoord.getStatus().phase, 'unsupported_version');
  assert.equal(adapter.peekRaw('primary')?.meta.saveVersion, 99, 'Future save must remain untouched');
});

test('P5. invalid JSON imports never corrupt or overwrite existing active/stored world', async () => {
  const adapter = new MemoryStorageAdapter();
  const coord = new SaveCoordinator({ adapter, legacySource: null, enableBroadcastChannel: false });

  const w = makeWorld(198605);
  await coord.commitNewWorld(w);

  const badJson = await coord.importJson('{not valid json');
  assert.equal(badJson.ok, false);

  const incomplete = await coord.importJson(JSON.stringify({ day: 5 }));
  assert.equal(incomplete.ok, false);

  const future = cloneWorldState(w);
  future.saveVersion = 42;
  const futureImport = await coord.importJson(JSON.stringify(future));
  assert.equal(futureImport.ok, false);
  assert.match(futureImport.error ?? '', /v42/);

  // Existing save remains intact at revision 1
  const raw = adapter.peekRaw('primary');
  assert.ok(raw);
  assert.equal(raw!.meta.revision, 1);
  assert.equal(raw!.payload.worldSeed, 198605);
});

test('P6. asynchronous write ordering and coalescing commit final state cleanly under rapid consecutive actions', async () => {
  const adapter = new MemoryStorageAdapter({ writeDelayMs: 15 });
  const coord = new SaveCoordinator({
    adapter,
    legacySource: null,
    enableBroadcastChannel: false,
    autosaveDebounceMs: 25,
  });

  const w = makeWorld(198606);
  await coord.commitNewWorld(w);
  const writesBeforeBurst = adapter.writeCount;

  // Rapid burst of 15 consecutive player bank transfers + concurrent saveNow calls
  const promises = [];
  for (let i = 0; i < 15; i++) {
    const res = transferBankFunds(w, 'deposit', 1000);
    assert.equal(res.ok, true);
    promises.push(coord.saveNow(w));
  }
  const results = await Promise.all(promises);
  assert.equal(results.every((r) => r.ok), true);

  // Coalescing must significantly reduce total raw adapter writes compared to 15 uncoalesced writes
  const writesDuringBurst = adapter.writeCount - writesBeforeBurst;
  assert.equal(
    writesDuringBurst < 15,
    true,
    `Expected coalesced writes (<15), got ${writesDuringBurst}`
  );

  // Final persisted snapshot must match exact final state after all 15 transfers!
  const committed = adapter.peekRaw('primary')!;
  assert.equal(committed.payload.accounts.player_bank, 15000);
  assert.equal(committed.payload.accounts.player_cash, 50000);
  assert.equal(reconcileWorldEconomy(committed.payload).reconciliationDifferenceCents, 0);
});

test('P7. multiple-tab revision conflict blocks stale overwrite and supports explicit reload or force-save resolution', async () => {
  const adapter = new MemoryStorageAdapter();
  const tabA = new SaveCoordinator({
    adapter,
    legacySource: null,
    tabId: 'tab_a',
    enableBroadcastChannel: false,
  });
  const tabB = new SaveCoordinator({
    adapter,
    legacySource: null,
    tabId: 'tab_b',
    enableBroadcastChannel: false,
  });

  const w = makeWorld(198607);
  await tabA.commitNewWorld(w);
  const loadedB = await tabB.loadWorld();
  assert.equal(loadedB.ok, true);

  // Tab B advances 2 days and saves revision #2
  advanceSimulationTime(loadedB.state!, 2 * 24 * 60);
  const saveB = await tabB.saveNow(loadedB.state!);
  assert.equal(saveB.ok, true);
  assert.equal(saveB.revision, 2);

  // Tab A (still on revision #1) attempts to save stale Day 1 state -> MUST be blocked as conflict!
  const staleSaveA = await tabA.saveNow(w);
  assert.equal(staleSaveA.ok, false);
  assert.equal(staleSaveA.conflict, true);
  assert.equal(staleSaveA.errorCode, 'conflict');
  assert.equal(tabA.getStatus().phase, 'conflict');
  assert.equal(adapter.peekRaw('primary')!.payload.day, 3, 'Tab B Day 3 save must not be clobbered');

  // Resolving via reload restores Tab A to Tab B's Day 3 revision #2
  const syncedA = await tabA.loadWorld();
  assert.equal(syncedA.ok, true);
  assert.equal(syncedA.state!.day, 3);
  assert.equal(tabA.getStatus().revision, 2);
});

test('P8. deleteAllSaves cancels pending debounced and in-flight writes so deleted worlds NEVER resurrect', async () => {
  let deleteTriggered = false;
  let coordRef: SaveCoordinator | null = null;
  let deletePromise: Promise<unknown> | null = null;

  const adapter = new MemoryStorageAdapter({
    writeDelayMs: 25,
    onWriteStart: (slot) => {
      if (slot === 'primary' && !deleteTriggered && coordRef) {
        deleteTriggered = true;
        // User deletes save WHILE an async primary write is in flight!
        deletePromise = coordRef.deleteAllSaves();
      }
    },
  });
  const coord = new SaveCoordinator({
    adapter,
    legacySource: null,
    enableBroadcastChannel: false,
    autosaveDebounceMs: 20,
  });
  coordRef = coord;

  const w = makeWorld(198608);
  const savePromise = coord.commitNewWorld(w);
  // Also schedule a debounced autosave right behind it
  coord.scheduleAutosave(w);

  await savePromise;
  if (deletePromise) await deletePromise;
  await new Promise((r) => setTimeout(r, 60));

  assert.equal(adapter.peekRaw('primary'), null, 'Primary slot must stay empty after delete');
  assert.equal(adapter.peekRaw('backup'), null, 'Backup slot must stay empty after delete');
  assert.equal(coord.getStatus().hasSave, false);
});

test('P9. offline catch-up is idempotent, guards backward system clocks, caps at 14 days, and never skips prison sentences', () => {
  const startEpoch = 1_700_000_000_000;
  const w = makeWorld(198609, startEpoch);

  // 1. Backward system clock jump must NOT produce negative time or advance days
  const backward = runSafeOfflineCatchUp(w, startEpoch - 3600_000);
  assert.equal(backward.applied, false);
  assert.equal(backward.clockMovedBackward, true);
  assert.equal(w.day, 1);
  assert.equal(w.totalMinutesElapsed, 0);

  // 2. Advance 3 real hours (= 3 game days), then invoke again at exact same timestamp (idempotency!)
  const tPlus3h = w.lastRealTickEpochMs + 3 * 3600_000;
  const firstCatchUp = runSafeOfflineCatchUp(w, tPlus3h);
  assert.equal(firstCatchUp.applied, true);
  assert.equal(w.day, 4);
  const ledgerAfterFirst = w.ledger.length;
  const cashAfterFirst = w.accounts.player_cash;

  const secondCatchUpSameTime = runSafeOfflineCatchUp(w, tPlus3h);
  assert.equal(secondCatchUpSameTime.applied, false);
  assert.equal(w.day, 4);
  assert.equal(w.ledger.length, ledgerAfterFirst, 'Repeated catch-up must never duplicate bills/payroll');
  assert.equal(w.accounts.player_cash, cashAfterFirst);
  assert.equal(reconcileWorldEconomy(w).reconciliationDifferenceCents, 0);

  // 3. 30 real hours offline caps strictly at 14 game days
  const capped = runSafeOfflineCatchUp(w, tPlus3h + 30 * 3600_000);
  assert.equal(capped.applied, true);
  assert.equal(capped.summary?.elapsedDays, 14);
  assert.equal(w.day, 18);
  assert.equal(reconcileWorldEconomy(w).reconciliationDifferenceCents, 0);

  // 4. Imprisoned player: offline time MUST NOT advance prison daysServed or release player
  const pc = triggerTestPoliceCaseAndWarrant(w);
  enterPrison(w, pc);
  const servedBefore = w.prison.daysServed;
  const dayBeforePrisonOffline = w.day;
  const prisonCatchUp = runSafeOfflineCatchUp(w, w.lastRealTickEpochMs + 5 * 3600_000);
  assert.equal(prisonCatchUp.applied, false);
  assert.equal(prisonCatchUp.blockedByPrison, true);
  assert.equal(w.prison.isImprisoned, true);
  assert.equal(w.prison.daysServed, servedBefore);
  assert.equal(w.day, dayBeforePrisonOffline);
});

test('P10. SimulationClockController enforces single interval and rapid consecutive trades + ticks reconcile to $0.00', () => {
  const clock = new SimulationClockController(50);
  let ticks = 0;
  clock.start(() => {
    ticks += 1;
  });
  assert.equal(clock.isRunning(), true);
  // Calling start again replaces previous timer cleanly rather than doubling intervals
  clock.start(() => {
    ticks += 1;
  });
  clock.stop();
  assert.equal(clock.isRunning(), false);
  assert.equal(ticks, 0);

  const w = makeWorld(198610, 1_700_000_000_000);
  let now = w.lastRealTickEpochMs;
  for (let i = 0; i < 6; i++) {
    const ask = getMarketSellQuoteCents(w, 'produce');
    buyCommodity(w, {
      commodityId: 'produce',
      quantity: 1,
      unitPriceCents: ask,
      sellerId: 'chicago_exchange',
      sellerName: 'Chicago Spot Market',
      counterpartyAccountId: 'market:produce',
      propertyId: 'spot_market',
      txId: `rapid_trade_${i}`,
    });
    now += 15_000;
    runPassiveSimulationTick(w, now, 15_000);
  }
  assert.equal(reconcileWorldEconomy(w).reconciliationDifferenceCents, 0);
});

async function sharedWorld() {
  const adapter = new MemoryStorageAdapter();
  const open = () => new SaveCoordinator({ adapter, legacySource:null, enableBroadcastChannel:false });
  const first = open();
  const world = makeWorld();
  await first.commitNewWorld(world);
  const second = open();
  const copy = (await second.loadWorld()).state!;
  return { adapter, open, first, second, world, copy };
}

test('P11 simultaneous writers cannot both commit the same revision', async () => {
  const {first,second,world,copy,adapter} = await sharedWorld();
  adapter.faults.writeDelayMs = 5;
  copy.day = 9;
  const results = await Promise.all([first.saveNow(world),second.saveNow(copy)]);
  assert.equal(results.filter(r => r.ok).length, 1);
  assert.equal(results.filter(r => r.conflict).length, 1);
  assert.equal(adapter.peekRaw('primary')!.meta.revision, 2);
});

test('P12 a stale second tab cannot resurrect a deleted world', async () => {
  const {first,second,copy,adapter} = await sharedWorld();
  await first.deleteAllSaves();
  assert.equal((await second.saveNow(copy)).conflict, true);
  assert.equal(adapter.peekRaw('primary'), null);
});

test('P13 missing primary restores a verified backup', async () => {
  const {first,open,adapter,world} = await sharedWorld();
  await first.saveNow(world);
  await adapter.deleteRecord('primary');
  assert.equal((await open().loadWorld()).recoveredFromBackup,true);
  assert.ok(adapter.peekRaw('primary'));
});

test('P14 failed recovery preserves the backup and reports a write failure', async () => {
  const {first,open,adapter,world} = await sharedWorld();
  await first.saveNow(world);
  adapter.faults.corruptSlots = new Set(['primary']);
  adapter.faults.failNextWrites = 1;
  const result = await open().loadWorld();
  assert.equal(result.ok,false);
  assert.equal(result.status.phase,'error');
  assert.ok(adapter.peekRaw('backup'));
});

test('P15 incomplete v3 import cannot replace the active world', async () => {
  const {first,adapter,world} = await sharedWorld();
  assert.equal((await first.importJson(JSON.stringify({...world,prison:undefined}))).ok,false);
  assert.equal(adapter.peekRaw('primary')!.meta.revision,1);
  assert.equal((await first.saveNow(world)).ok,true);
});

test('P16 nested NPC balance corruption triggers recovery', async () => {
  const {first,open,adapter,world} = await sharedWorld();
  await first.saveNow(world);
  Object.values(adapter.peekRaw('primary')!.payload.npcs)[0].cashCents += 1;
  assert.equal((await open().loadWorld()).recoveredFromBackup,true);
});

test('P17 existing v3 records gain missing NPC features immediately on load', async () => {
  const {first,world,open} = await sharedWorld();
  for (const n of Object.values(world.npcs)) {
    delete n.needs;
    delete n.employment;
    delete n.schedule;
    delete n.adaptivePrefs;
  }
  await first.saveNow(world);
  const loaded = (await open().loadWorld()).state!;
  for (const n of Object.values(loaded.npcs)) assert.ok(n.needs && n.employment && n.schedule && n.adaptivePrefs);
});
