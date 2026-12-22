/**
 * MADE — Chicago 1986 (Alpha 0.1.5)
 * Modular Asynchronous Storage Adapters (IndexedDB primary, localStorage fallback,
 * deterministic Memory adapter for automated testing, and platform-agnostic interface
 * designed for future native Android persistence without changing simulation logic).
 */

import type { WorldState } from './types';

export type SaveSlot = 'primary' | 'backup';

export type StorageErrorCode =
  | 'unavailable'
  | 'quota_exceeded'
  | 'permission_denied'
  | 'corrupted_record'
  | 'io_error'
  | 'conflict'
  | 'aborted';

export interface SaveSnapshotSummary {
  playerName: string;
  day: number;
  hour: number;
  minute: number;
  rank: string;
  cashCents: number;
  worldSeed: number;
  isImprisoned: boolean;
}

export interface SaveRecordMetadata {
  slot: SaveSlot;
  worldId: string;
  revision: number;
  saveVersion: number;
  savedAtEpochMs: number;
  checksum: string;
  byteSizeEstimate: number;
  tabId: string;
  migratedFromLegacy?: boolean;
  summary: SaveSnapshotSummary;
}

export interface StoredSnapshotRecord {
  meta: SaveRecordMetadata;
  payload: WorldState;
}

export interface StorageReadResult {
  ok: boolean;
  record: StoredSnapshotRecord | null;
  corrupted?: boolean;
  errorCode?: StorageErrorCode;
  error?: string;
}

export interface StorageWriteResult {
  ok: boolean;
  errorCode?: StorageErrorCode;
  error?: string;
}

export interface StorageDiagnostics {
  adapterId: 'indexeddb' | 'localstorage_fallback' | 'memory';
  adapterLabel: string;
  available: boolean;
  persistentBackend: boolean;
  detail: string;
}

/**
 * Platform-agnostic async persistence interface.
 * Future Capacitor / Android SQLite or FileSystem storage can implement this exact interface
 * without modifying SaveCoordinator, simulation.ts, economy.ts, or React components.
 */
export interface StorageAdapter {
  readonly id: 'indexeddb' | 'localstorage_fallback' | 'memory';
  readonly label: string;
  isAvailable(): Promise<boolean>;
  readRecord(slot: SaveSlot): Promise<StorageReadResult>;
  readMetadata(slot: SaveSlot): Promise<{
    ok: boolean;
    meta: SaveRecordMetadata | null;
    corrupted?: boolean;
    errorCode?: StorageErrorCode;
    error?: string;
  }>;
  writeRecord(slot: SaveSlot, record: StoredSnapshotRecord, backup?: StoredSnapshotRecord, expected?: SaveRecordMetadata | null): Promise<StorageWriteResult>;
  deleteRecord(slot: SaveSlot): Promise<StorageWriteResult>;
  deleteAll(): Promise<StorageWriteResult>;
  listMetadata(): Promise<{
    primary: SaveRecordMetadata | null;
    backup: SaveRecordMetadata | null;
  }>;
  getDiagnostics(): Promise<StorageDiagnostics>;
}

export const LEGACY_LOCALSTORAGE_PRIMARY_KEY = 'made_chicago_1986_save_v1';
export const LEGACY_LOCALSTORAGE_BACKUP_KEY = 'made_chicago_1986_backup_v1';
const FALLBACK_PRIMARY_KEY = 'made_chicago_1986_async_primary_v1';
const FALLBACK_BACKUP_KEY = 'made_chicago_1986_async_backup_v1';
const IDB_NAME = 'made_chicago_1986_db';
const IDB_VERSION = 1;
const IDB_STORE = 'snapshots';

/**
 * Fast, deterministic integrity fingerprint over authoritative simulation invariants.
 * Runs in <0.05ms without full JSON serialization on routine autosaves.
 */
// Retain the original fingerprint only for reading existing snapshots.
export function legacyWorldChecksum(state: WorldState, revision: number, worldId: string): string {
  const parts = [
    worldId,
    String(revision),
    String(state.saveVersion),
    String(state.worldSeed),
    String(state.day),
    String(state.totalMinutesElapsed),
    String(state.rngState),
    state.player?.id ?? '',
    state.player?.firstName ?? '',
    state.player?.lastName ?? '',
    String(state.accounts?.player_cash ?? 0),
    String(state.accounts?.player_bank ?? 0),
    String(state.accounts?.player_debts ?? 0),
    String(state.debts?.length ?? 0),
    String(state.ledger?.length ?? 0),
    String(state.inventory?.length ?? 0),
    String(state.economicFlowStats?.totalTransactionsCount ?? 0),
    String(state.economicFlowStats?.externalInflowsCents ?? 0),
    String(state.economicFlowStats?.externalOutflowsCents ?? 0),
    String(state.prison?.isImprisoned ? 1 : 0),
    String(state.prison?.daysServed ?? 0),
  ];

  // FNV-1a 32-bit hash (fast, deterministic across Node and browsers)
  let hash = 0x811c9dc5;
  const joined = parts.join('|');
  for (let i = 0; i < joined.length; i++) {
    hash ^= joined.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a_${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

// Include nested data and collection contents, using the same JSON representation
// for both structured-clone storage and the localStorage fallback.
export function computeWorldChecksum(state: WorldState, revision: number, worldId: string): string {
  const data = JSON.stringify([worldId, revision, state]);
  let value = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) value = Math.imul(value ^ data.charCodeAt(i), 0x01000193);
  return 'full1_' + (value >>> 0).toString(16).padStart(8, '0');
}

export function buildSnapshotSummary(state: WorldState): SaveSnapshotSummary {
  return {
    playerName: `${state.player.firstName} ${state.player.lastName}`.trim(),
    day: state.day,
    hour: state.hour,
    minute: state.minute,
    rank: state.player.rank,
    cashCents: state.accounts.player_cash,
    worldSeed: state.worldSeed,
    isImprisoned: Boolean(state.prison?.isImprisoned),
  };
}

/**
 * Fast heuristic byte-size estimate avoiding JSON.stringify on every passive tick.
 */
export function estimateWorldByteSize(state: WorldState): number {
  const npcCount = state.npcs ? Object.keys(state.npcs).length : 0;
  const propCount = state.properties ? Object.keys(state.properties).length : 0;
  const ledgerCount = state.ledger?.length ?? 0;
  const newsCount = state.newspapers?.length ?? 0;
  const notifCount = state.notifications?.length ?? 0;
  const simLogCount = state.simulationLog?.length ?? 0;
  const processedTxCount = state.economicFlowStats?.processedTxIds?.length ?? 0;
  return (
    42_000 +
    npcCount * 1_650 +
    propCount * 950 +
    ledgerCount * 360 +
    newsCount * 1_100 +
    notifCount * 340 +
    simLogCount * 220 +
    processedTxCount * 40
  );
}

function classifyStorageError(err: unknown): { code: StorageErrorCode; message: string } {
  if (err && typeof err === 'object') {
    const name = 'name' in err ? String((err as { name?: unknown }).name) : '';
    const message = 'message' in err ? String((err as { message?: unknown }).message) : 'Storage error';
    if (name === 'QuotaExceededError' || message.toLowerCase().includes('quota')) {
      return {
        code: 'quota_exceeded',
        message: 'Browser storage quota exceeded. Export a JSON backup or clear old browser data.',
      };
    }
    if (name === 'SecurityError' || name === 'InvalidStateError') {
      return {
        code: 'permission_denied',
        message: 'Browser blocked persistent storage access (private mode or restricted iframe).',
      };
    }
    if (name === 'AbortError') {
      return {
        code: 'aborted',
        message: 'Storage transaction was interrupted before completion.',
      };
    }
    return { code: 'io_error', message };
  }
  return { code: 'io_error', message: 'Unexpected storage failure.' };
}

function isValidStoredRecordShape(value: unknown): value is StoredSnapshotRecord {
  if (!value || typeof value !== 'object') return false;
  const rec = value as Partial<StoredSnapshotRecord>;
  if (!rec.meta || typeof rec.meta !== 'object') return false;
  if (!rec.payload || typeof rec.payload !== 'object') return false;
  return (
    (rec.meta.slot === 'primary' || rec.meta.slot === 'backup') &&
    typeof rec.meta.worldId === 'string' &&
    typeof rec.meta.revision === 'number' &&
    typeof rec.meta.saveVersion === 'number' &&
    typeof rec.meta.savedAtEpochMs === 'number' &&
    typeof rec.meta.checksum === 'string'
  );
}

/* ============================================================================
 * 1. INDEXEDDB PRIMARY BROWSER ADAPTER
 * ========================================================================== */
export class IndexedDBStorageAdapter implements StorageAdapter {
  readonly id = 'indexeddb' as const;
  readonly label = 'IndexedDB (Local Browser Database)';
  private dbPromise: Promise<IDBDatabase> | null = null;
  private dbName: string;

  constructor(dbName = IDB_NAME) {
    this.dbName = dbName;
  }

  private hasIndexedDB(): boolean {
    return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined';
  }

  private openDB(): Promise<IDBDatabase> {
    if (!this.hasIndexedDB()) {
      return Promise.reject(new Error('IndexedDB is unavailable in this environment.'));
    }
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      try {
        const req = globalThis.indexedDB.open(this.dbName, IDB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: 'slot' });
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            db.close();
            this.dbPromise = null;
          };
          db.onclose = () => {
            this.dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          this.dbPromise = null;
          reject(req.error ?? new Error('Failed to open IndexedDB database.'));
        };
        req.onblocked = () => {
          this.dbPromise = null;
          reject(new Error('IndexedDB open blocked by another tab.'));
        };
      } catch (err) {
        this.dbPromise = null;
        reject(err);
      }
    });

    return this.dbPromise;
  }

  async isAvailable(): Promise<boolean> {
    if (!this.hasIndexedDB()) return false;
    try {
      await this.openDB();
      return true;
    } catch {
      return false;
    }
  }

  async readRecord(slot: SaveSlot): Promise<StorageReadResult> {
    try {
      const db = await this.openDB();
      return await new Promise<StorageReadResult>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(slot);

        req.onsuccess = () => {
          const raw = req.result;
          if (raw === undefined || raw === null) {
            resolve({ ok: true, record: null });
            return;
          }
          const candidate = { meta: raw.meta, payload: raw.payload };
          if (!isValidStoredRecordShape(candidate)) {
            resolve({
              ok: false,
              record: null,
              corrupted: true,
              errorCode: 'corrupted_record',
              error: `Stored ${slot} record in IndexedDB has invalid structure.`,
            });
            return;
          }
          resolve({ ok: true, record: candidate });
        };

        req.onerror = () => {
          const classified = classifyStorageError(req.error);
          resolve({
            ok: false,
            record: null,
            errorCode: classified.code,
            error: classified.message,
          });
        };
      });
    } catch (err) {
      const classified = classifyStorageError(err);
      return {
        ok: false,
        record: null,
        errorCode: this.hasIndexedDB() ? classified.code : 'unavailable',
        error: classified.message,
      };
    }
  }

  async readMetadata(slot: SaveSlot): Promise<{
    ok: boolean;
    meta: SaveRecordMetadata | null;
    corrupted?: boolean;
    errorCode?: StorageErrorCode;
    error?: string;
  }> {
    const res = await this.readRecord(slot);
    return {
      ok: res.ok,
      meta: res.record?.meta ?? null,
      corrupted: res.corrupted,
      errorCode: res.errorCode,
      error: res.error,
    };
  }

  async writeRecord(slot: SaveSlot, record: StoredSnapshotRecord, backup?: StoredSnapshotRecord, expected?: SaveRecordMetadata | null): Promise<StorageWriteResult> {
    try {
      const db = await this.openDB();
      return await new Promise<StorageWriteResult>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        const toStore = {
          slot,
          meta: { ...record.meta, slot },
          payload: record.payload,
        };
        let conflict = false;
        const commit = () => {
          try {
            if (backup) store.put({ ...backup, slot: 'backup', meta: { ...backup.meta, slot: 'backup' } });
            store.put(toStore);
          } catch {
            tx.abort();
          }
        };
        // Compare inside the same read/write transaction, even without Web Locks.
        if (expected === undefined) commit();
        else {
          const current = store.get(slot);
          current.onsuccess = () => {
            const actual = current.result?.meta;
            if (expected === null ? current.result !== undefined :
                actual?.worldId !== expected.worldId || actual?.revision !== expected.revision) {
              conflict = true;
              return;
            }
            commit();
          };
        }
        tx.oncomplete = () => resolve(conflict
          ? {ok:false, errorCode:'conflict', error:'Save changed in another tab. Reload before saving.'}
          : {ok:true});
        tx.onerror = () => {
          const classified = classifyStorageError(tx.error);
          resolve({ ok: false, errorCode: classified.code, error: classified.message });
        };
        tx.onabort = () => {
          const classified = classifyStorageError(tx.error ?? { name: 'AbortError' });
          resolve({ ok: false, errorCode: classified.code, error: classified.message });
        };
      });
    } catch (err) {
      const classified = classifyStorageError(err);
      return { ok: false, errorCode: classified.code, error: classified.message };
    }
  }

  async deleteRecord(slot: SaveSlot): Promise<StorageWriteResult> {
    try {
      const db = await this.openDB();
      return await new Promise<StorageWriteResult>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(slot);
        tx.oncomplete = () => resolve({ ok: true });
        tx.onerror = () => {
          const classified = classifyStorageError(tx.error);
          resolve({ ok: false, errorCode: classified.code, error: classified.message });
        };
      });
    } catch (err) {
      const classified = classifyStorageError(err);
      return { ok: false, errorCode: classified.code, error: classified.message };
    }
  }

  async deleteAll(): Promise<StorageWriteResult> {
    try {
      const db = await this.openDB();
      return await new Promise<StorageWriteResult>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).clear();
        tx.oncomplete = () => resolve({ ok: true });
        tx.onerror = () => {
          const classified = classifyStorageError(tx.error);
          resolve({ ok: false, errorCode: classified.code, error: classified.message });
        };
      });
    } catch (err) {
      const classified = classifyStorageError(err);
      return { ok: false, errorCode: classified.code, error: classified.message };
    }
  }

  async listMetadata(): Promise<{
    primary: SaveRecordMetadata | null;
    backup: SaveRecordMetadata | null;
  }> {
    const [p, b] = await Promise.all([this.readMetadata('primary'), this.readMetadata('backup')]);
    return { primary: p.meta, backup: b.meta };
  }

  async getDiagnostics(): Promise<StorageDiagnostics> {
    const available = await this.isAvailable();
    return {
      adapterId: this.id,
      adapterLabel: this.label,
      available,
      persistentBackend: true,
      detail: available
        ? 'IndexedDB asynchronous storage active (local device only).'
        : 'IndexedDB unavailable in this browser context.',
    };
  }
}

/* ============================================================================
 * 2. LOCALSTORAGE FALLBACK ADAPTER (USED ONLY IF INDEXEDDB IS UNAVAILABLE)
 * ========================================================================== */
export class LocalStorageFallbackAdapter implements StorageAdapter {
  readonly id = 'localstorage_fallback' as const;
  readonly label = 'LocalStorage Fallback (IndexedDB Unavailable)';

  private keyFor(slot: SaveSlot): string {
    return slot === 'primary' ? FALLBACK_PRIMARY_KEY : FALLBACK_BACKUP_KEY;
  }

  async isAvailable(): Promise<boolean> {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return false;
      const probe = '__made_storage_probe__';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return true;
    } catch {
      return false;
    }
  }

  async readRecord(slot: SaveSlot): Promise<StorageReadResult> {
    try {
      if (typeof window === 'undefined' || !window.localStorage) {
        return { ok: false, record: null, errorCode: 'unavailable', error: 'localStorage unavailable.' };
      }
      const raw = window.localStorage.getItem(this.keyFor(slot));
      if (!raw) return { ok: true, record: null };
      const parsed: unknown = JSON.parse(raw);
      if (!isValidStoredRecordShape(parsed)) {
        return {
          ok: false,
          record: null,
          corrupted: true,
          errorCode: 'corrupted_record',
          error: `Fallback ${slot} snapshot is corrupted.`,
        };
      }
      return { ok: true, record: parsed };
    } catch (err) {
      if (err instanceof SyntaxError) {
        return {
          ok: false,
          record: null,
          corrupted: true,
          errorCode: 'corrupted_record',
          error: `Fallback ${slot} JSON could not be parsed.`,
        };
      }
      const classified = classifyStorageError(err);
      return { ok: false, record: null, errorCode: classified.code, error: classified.message };
    }
  }

  async readMetadata(slot: SaveSlot) {
    const res = await this.readRecord(slot);
    return {
      ok: res.ok,
      meta: res.record?.meta ?? null,
      corrupted: res.corrupted,
      errorCode: res.errorCode,
      error: res.error,
    };
  }

  async writeRecord(slot: SaveSlot, record: StoredSnapshotRecord, backup?: StoredSnapshotRecord): Promise<StorageWriteResult> {
    try {
      if (typeof window === 'undefined' || !window.localStorage) {
        return { ok: false, errorCode: 'unavailable', error: 'localStorage unavailable.' };
      }
      const normalized: StoredSnapshotRecord = {
        meta: { ...record.meta, slot },
        payload: record.payload,
      };
      window.localStorage.setItem(this.keyFor(slot), JSON.stringify(normalized));
      return { ok: true };
    } catch (err) {
      const classified = classifyStorageError(err);
      return { ok: false, errorCode: classified.code, error: classified.message };
    }
  }

  async deleteRecord(slot: SaveSlot): Promise<StorageWriteResult> {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(this.keyFor(slot));
      }
      return { ok: true };
    } catch (err) {
      const classified = classifyStorageError(err);
      return { ok: false, errorCode: classified.code, error: classified.message };
    }
  }

  async deleteAll(): Promise<StorageWriteResult> {
    const r1 = await this.deleteRecord('primary');
    const r2 = await this.deleteRecord('backup');
    return r1.ok && r2.ok ? { ok: true } : r1.ok ? r2 : r1;
  }

  async listMetadata() {
    const [p, b] = await Promise.all([this.readMetadata('primary'), this.readMetadata('backup')]);
    return { primary: p.meta, backup: b.meta };
  }

  async getDiagnostics(): Promise<StorageDiagnostics> {
    const available = await this.isAvailable();
    return {
      adapterId: this.id,
      adapterLabel: this.label,
      available,
      persistentBackend: available,
      detail: available
        ? 'Fallback localStorage persistence active because IndexedDB was unavailable.'
        : 'Browser persistent storage is completely unavailable.',
    };
  }
}

/* ============================================================================
 * 3. MEMORY STORAGE ADAPTER (DETERMINISTIC TESTS + FAULT INJECTION)
 * ========================================================================== */
export interface MemoryStorageFaults {
  available?: boolean;
  failNextWrites?: number;
  writeErrorCode?: StorageErrorCode;
  writeErrorMessage?: string;
  writeDelayMs?: number;
  corruptSlots?: Set<SaveSlot>;
  onWriteStart?: (slot: SaveSlot, record: StoredSnapshotRecord) => void | Promise<void>;
}

export class MemoryStorageAdapter implements StorageAdapter {
  readonly id = 'memory' as const;
  readonly label = 'In-Memory Storage (Session Only / Test Adapter)';
  private store = new Map<SaveSlot, StoredSnapshotRecord>();
  public writeCount = 0;
  public readCount = 0;
  public faults: MemoryStorageFaults;

  constructor(faults: MemoryStorageFaults = {}) {
    this.faults = { available: true, ...faults };
  }

  async isAvailable(): Promise<boolean> {
    return this.faults.available !== false;
  }

  async readRecord(slot: SaveSlot): Promise<StorageReadResult> {
    this.readCount += 1;
    if (this.faults.available === false) {
      return { ok: false, record: null, errorCode: 'unavailable', error: 'Storage unavailable.' };
    }
    if (this.faults.corruptSlots?.has(slot)) {
      return {
        ok: false,
        record: null,
        corrupted: true,
        errorCode: 'corrupted_record',
        error: `Simulated corruption on ${slot} slot.`,
      };
    }
    const existing = this.store.get(slot) ?? null;
    return { ok: true, record: existing ? structuredClone(existing) : null };
  }

  async readMetadata(slot: SaveSlot) {
    const res = await this.readRecord(slot);
    return {
      ok: res.ok,
      meta: res.record?.meta ?? null,
      corrupted: res.corrupted,
      errorCode: res.errorCode,
      error: res.error,
    };
  }

  async writeRecord(slot: SaveSlot, record: StoredSnapshotRecord, backup?: StoredSnapshotRecord): Promise<StorageWriteResult> {
    if (this.faults.onWriteStart) {
      await this.faults.onWriteStart(slot, record);
    }
    if (this.faults.writeDelayMs && this.faults.writeDelayMs > 0) {
      await new Promise((r) => setTimeout(r, this.faults.writeDelayMs));
    }
    if (this.faults.available === false) {
      return { ok: false, errorCode: 'unavailable', error: 'Storage unavailable.' };
    }
    if ((this.faults.failNextWrites ?? 0) > 0) {
      this.faults.failNextWrites = (this.faults.failNextWrites ?? 1) - 1;
      return {
        ok: false,
        errorCode: this.faults.writeErrorCode ?? 'io_error',
        error: this.faults.writeErrorMessage ?? 'Simulated storage write failure.',
      };
    }
    this.writeCount += 1;
    this.faults.corruptSlots?.delete(slot);
    this.store.set(slot, structuredClone({ meta: { ...record.meta, slot }, payload: record.payload }));
    return { ok: true };
  }

  async deleteRecord(slot: SaveSlot): Promise<StorageWriteResult> {
    this.store.delete(slot);
    this.faults.corruptSlots?.delete(slot);
    return { ok: true };
  }

  async deleteAll(): Promise<StorageWriteResult> {
    this.store.clear();
    this.faults.corruptSlots?.clear();
    return { ok: true };
  }

  async listMetadata() {
    const [p, b] = await Promise.all([this.readMetadata('primary'), this.readMetadata('backup')]);
    return { primary: p.meta, backup: b.meta };
  }

  async getDiagnostics(): Promise<StorageDiagnostics> {
    const available = await this.isAvailable();
    return {
      adapterId: this.id,
      adapterLabel: this.label,
      available,
      persistentBackend: false,
      detail: available
        ? 'In-memory session storage active (data will not persist across browser restarts).'
        : 'In-memory adapter marked unavailable.',
    };
  }

  /** Helper for unit tests to inspect raw committed record */
  peekRaw(slot: SaveSlot): StoredSnapshotRecord | null {
    return this.store.get(slot) ?? null;
  }

  /** Helper for unit tests to simulate another tab committing a newer revision */
  injectExternalRecord(slot: SaveSlot, record: StoredSnapshotRecord): void {
    this.store.set(slot, structuredClone({ meta: { ...record.meta, slot }, payload: record.payload }));
  }
}

/* ============================================================================
 * 4. LEGACY LOCALSTORAGE BRIDGE (NON-DESTRUCTIVE MIGRATION SOURCE)
 * ========================================================================== */
export interface LegacyStorageSource {
  getItem(key: string): string | null;
  removeItem(key: string): void;
}

export function getBrowserLegacyStorageSource(): LegacyStorageSource | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export interface LegacyRawSnapshot {
  sourceKey: 'primary' | 'backup';
  rawText: string;
}

export function readLegacyLocalStorageSnapshots(
  source: LegacyStorageSource | null = getBrowserLegacyStorageSource()
): LegacyRawSnapshot[] {
  if (!source) return [];
  const out: LegacyRawSnapshot[] = [];
  try {
    const primary = source.getItem(LEGACY_LOCALSTORAGE_PRIMARY_KEY);
    if (primary) out.push({ sourceKey: 'primary', rawText: primary });
  } catch {
    // ignore read error
  }
  try {
    const backup = source.getItem(LEGACY_LOCALSTORAGE_BACKUP_KEY);
    if (backup) out.push({ sourceKey: 'backup', rawText: backup });
  } catch {
    // ignore read error
  }
  return out;
}

/**
 * Resolves the best available browser storage adapter cleanly:
 * IndexedDB -> LocalStorageFallback -> MemoryStorageAdapter (session-only warning).
 */
export async function createDefaultBrowserStorageAdapter(): Promise<StorageAdapter> {
  const idb = new IndexedDBStorageAdapter();
  if (await idb.isAvailable()) {
    return idb;
  }
  const fallback = new LocalStorageFallbackAdapter();
  if (await fallback.isAvailable()) {
    return fallback;
  }
  return new MemoryStorageAdapter();
}
