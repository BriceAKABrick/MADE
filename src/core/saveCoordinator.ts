/**
 * MADE — Chicago 1986 (Alpha 0.1.5)
 * Centralized Asynchronous Save Coordinator:
 * - Monotonically increasing revisions & per-world identity (worldId)
 * - Serialized & coalesced async write pipeline (never overlaps writes)
 * - Debounced routine autosaves vs immediate critical-action saves
 * - Bounded retry with backoff on transient I/O errors
 * - Honest save status (never reports saved until storage confirms)
 * - Previous known-good backup preservation & corruption recovery
 * - Protection against stale writes, multi-tab revision conflicts, and deleted-world resurrection
 * - Safe non-destructive migration from legacy localStorage v1/v2/v3 saves to IndexedDB
 */

import { GAME_CONFIG } from './config';
import {
  exportWorldJson,
  migrateWorldState,
  validateWorldState,
  type WorldValidationResult,
} from './persistence';
import { cloneWorldState } from './simulationClock';
import {
  buildSnapshotSummary,
  computeWorldChecksum,
  legacyWorldChecksum,
  createDefaultBrowserStorageAdapter,
  estimateWorldByteSize,
  getBrowserLegacyStorageSource,
  readLegacyLocalStorageSnapshots,
  type LegacyStorageSource,
  type SaveRecordMetadata,
  type SaveSnapshotSummary,
  type StorageAdapter,
  type StorageDiagnostics,
  type StorageErrorCode,
  type StorageWriteResult,
  type StoredSnapshotRecord,
} from './storageAdapter';
import type { WorldState } from './types';

export type SaveStatusPhase =
  | 'idle'
  | 'loading'
  | 'pending'
  | 'saving'
  | 'saved'
  | 'error'
  | 'conflict'
  | 'corrupted'
  | 'unsupported_version'
  | 'unavailable';

export interface SaveCoordinatorStatus {
  phase: SaveStatusPhase;
  hasSave: boolean;
  hasBackup: boolean;
  worldId: string | null;
  revision: number;
  lastSavedEpochMs: number | null;
  byteSizeEstimate: number;
  summary: SaveSnapshotSummary | null;
  backupSummary: SaveSnapshotSummary | null;
  storageBackendId: StorageDiagnostics['adapterId'];
  storageBackendLabel: string;
  storageAvailable: boolean;
  persistentBackend: boolean;
  cloudSyncConfigured: false;
  profileLabel: string;
  recoveredFromBackup: boolean;
  migratedFromLegacy: boolean;
  conflictRemoteMeta: SaveRecordMetadata | null;
  errorCode: StorageErrorCode | 'unsupported_future_version' | 'invalid_import' | 'conflict' | null;
  errorMessage: string | null;
}

export interface LoadWorldResult {
  ok: boolean;
  state: WorldState | null;
  status: SaveCoordinatorStatus;
  recoveredFromBackup: boolean;
  migratedFromLegacy: boolean;
  corruptedBoth: boolean;
  unsupportedFutureVersion?: number;
  error?: string;
}

export interface SaveOperationResult {
  ok: boolean;
  revision: number;
  savedAtEpochMs: number | null;
  skipped?: boolean;
  conflict?: boolean;
  errorCode?: StorageErrorCode | 'conflict' | 'stale_generation';
  error?: string;
}

interface PendingWriteRequest {
  generation: number;
  worldId: string;
  state: WorldState;
  urgent: boolean;
  forceOverwriteConflict: boolean;
  resolvers: Array<(res: SaveOperationResult) => void>;
}

interface SyncBroadcastMessage {
  type: 'committed' | 'deleted';
  tabId: string;
  worldId: string | null;
  revision: number;
  savedAtEpochMs: number;
}

const SYNC_CHANNEL_NAME = 'made_chicago_1986_save_sync_v1';

function generateId(prefix: string): string {
  const rand = Math.floor(Math.random() * 1_000_000_000).toString(36);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export interface SaveCoordinatorOptions {
  adapter?: StorageAdapter;
  legacySource?: LegacyStorageSource | null;
  autosaveDebounceMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  tabId?: string;
  enableBroadcastChannel?: boolean;
}

// Hold a single origin-wide writer lock across read, revision check and commit.
// In-memory adapters and non-browser test runners share a process queue.
let localQueue = Promise.resolve();
function serial<T>(operation: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) {
    return navigator.locks.request('made-world-storage-v1', operation);
  }
  const next = localQueue.then(operation);
  localQueue = next.then(() => undefined, () => undefined);
  return next;
}

export class SaveCoordinator {
  private adapter: StorageAdapter | null;
  private adapterInitPromise: Promise<StorageAdapter> | null = null;
  private legacySource: LegacyStorageSource | null;
  private readonly autosaveDebounceMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly tabId: string;

  // Authoritative coordinator state
  private generation = 0; // incremented on delete / replace / import / newWorld
  private activeWorldId: string | null = null;
  private committedRevision = 0;
  private lastCommittedPrimaryRecord: StoredSnapshotRecord | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingWrite: PendingWriteRequest | null = null;
  private isFlushing = false;
  private latestInMemoryWorld: WorldState | null = null;

  private channel: BroadcastChannel | null = null;
  private listeners = new Set<(status: SaveCoordinatorStatus) => void>();
  private status: SaveCoordinatorStatus;

  constructor(options: SaveCoordinatorOptions = {}) {
    this.adapter = options.adapter ?? null;
    this.legacySource =
      options.legacySource !== undefined
        ? options.legacySource
        : getBrowserLegacyStorageSource();
    this.autosaveDebounceMs = options.autosaveDebounceMs ?? 1200;
    this.maxRetries = options.maxRetries ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 250;
    this.tabId = options.tabId ?? generateId('tab');

    this.status = {
      phase: 'idle',
      hasSave: false,
      hasBackup: false,
      worldId: null,
      revision: 0,
      lastSavedEpochMs: null,
      byteSizeEstimate: 0,
      summary: null,
      backupSummary: null,
      storageBackendId: options.adapter?.id ?? 'indexeddb',
      storageBackendLabel: options.adapter?.label ?? 'IndexedDB (Local Browser Database)',
      storageAvailable: true,
      persistentBackend: options.adapter ? options.adapter.id !== 'memory' : true,
      cloudSyncConfigured: false,
      profileLabel: 'Local Device Profile Only (Offline Storage — Cloud Sync Not Configured)',
      recoveredFromBackup: false,
      migratedFromLegacy: false,
      conflictRemoteMeta: null,
      errorCode: null,
      errorMessage: null,
    };

    const allowChannel =
      options.enableBroadcastChannel !== false &&
      typeof window !== 'undefined' &&
      typeof document !== 'undefined';
    if (allowChannel && typeof globalThis.BroadcastChannel === 'function') {
      try {
        this.channel = new globalThis.BroadcastChannel(SYNC_CHANNEL_NAME);
        this.channel.onmessage = (event: MessageEvent<SyncBroadcastMessage>) => {
          this.handleRemoteSyncMessage(event.data);
        };
      } catch {
        this.channel = null;
      }
    }
  }

  private async getAdapter(): Promise<StorageAdapter> {
    if (this.adapter) return this.adapter;
    if (!this.adapterInitPromise) {
      this.adapterInitPromise = createDefaultBrowserStorageAdapter().then((resolved) => {
        this.adapter = resolved;
        return resolved;
      });
    }
    return this.adapterInitPromise;
  }

  subscribe(listener: (status: SaveCoordinatorStatus) => void): () => void {
    this.listeners.add(listener);
    listener({ ...this.status });
    return () => {
      this.listeners.delete(listener);
    };
  }

  getStatus(): SaveCoordinatorStatus {
    return { ...this.status };
  }

  private emitStatus(patch: Partial<SaveCoordinatorStatus>): void {
    this.status = { ...this.status, ...patch };
    const snap = { ...this.status };
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  private broadcast(msg: SyncBroadcastMessage): void {
    if (!this.channel) return;
    try {
      this.channel.postMessage(msg);
    } catch {
      // ignore broadcast failures
    }
  }

  private handleRemoteSyncMessage(msg: SyncBroadcastMessage): void {
    if (!msg || msg.tabId === this.tabId) return;
    if (msg.type === 'deleted') {
      if (this.activeWorldId) {
        this.emitStatus({
          phase: 'conflict',
          errorCode: 'conflict',
          errorMessage:
            'Another browser tab deleted the local save. Reload or save explicitly to resolve.',
        });
      }
      return;
    }
    if (
      msg.type === 'committed' &&
      (msg.revision > this.committedRevision ||
        (this.activeWorldId && msg.worldId && msg.worldId !== this.activeWorldId))
    ) {
      this.emitStatus({
        phase: 'conflict',
        errorCode: 'conflict',
        errorMessage: `Another browser tab saved a newer revision (#${msg.revision}). Reload latest save to avoid losing progress.`,
      });
    }
  }

  /**
   * Cancels any queued debounced/pending writes and advances the generation token so
   * stale writes from a prior/deleted world can never resurrect it.
   */
  private invalidatePendingWrites(reason: string): void {
    this.generation += 1;
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.pendingWrite) {
      const dropped = this.pendingWrite;
      this.pendingWrite = null;
      for (const resolve of dropped.resolvers) {
        resolve({
          ok: false,
          revision: this.committedRevision,
          savedAtEpochMs: this.status.lastSavedEpochMs,
          skipped: true,
          errorCode: 'stale_generation',
          error: reason,
        });
      }
    }
  }

  private verifyRecordIntegrity(record: StoredSnapshotRecord): {
    valid: boolean;
    validation: WorldValidationResult;
    checksumOk: boolean;
  } {
    const validation = validateWorldState(record.payload);
    if (!validation.valid) {
      return { valid: false, validation, checksumOk: false };
    }
    const checksum = record.meta.checksum.startsWith('fnv1a_') ? legacyWorldChecksum : computeWorldChecksum;
    const expectedChecksum = checksum(
      record.payload,
      record.meta.revision,
      record.meta.worldId
    );
    const checksumOk = expectedChecksum === record.meta.checksum;
    return { valid: checksumOk, validation, checksumOk };
  }

  private parseLegacySnapshot(rawText: string): {
    validation: WorldValidationResult;
    parsed: WorldState | null;
  } {
    try {
      const parsed: unknown = JSON.parse(rawText);
      const validation = validateWorldState(parsed);
      return { validation, parsed: validation.valid ? (parsed as WorldState) : null };
    } catch {
      return {
        validation: {
          valid: false,
          reason: 'Legacy save JSON is malformed.',
        },
        parsed: null,
      };
    }
  }

  /**
   * Loads the active world asynchronously from IndexedDB (or fallback adapter),
   * safely handling:
   * - Legacy v1/v2/v3 migration from localStorage (without overwriting newer IndexedDB saves)
   * - Primary corruption -> automatic backup recovery
   * - Unsupported future save versions -> explicit refusal without wiping data
   * - Corrupt primary + corrupt backup -> explicit recovery state without silent reset
   */
  async loadWorld(): Promise<LoadWorldResult> {
    return serial(() => this.loadLocked()).catch(() => this.loadFailure('Could not read or migrate save. Original data retained.'));
  }

  private loadFailure(error: string): LoadWorldResult {
    this.emitStatus({ phase: 'error', errorMessage: error, errorCode: 'io_error' });
    return { ok: false, state: null, status: this.getStatus(), recoveredFromBackup: false,
      migratedFromLegacy: false, corruptedBoth: false, error };
  }

  private async loadLocked(): Promise<LoadWorldResult> {
    this.emitStatus({ phase: 'loading', errorCode: null, errorMessage: null });

    const adapter = await this.getAdapter();
    const diag = await adapter.getDiagnostics();
    this.emitStatus({
      storageBackendId: diag.adapterId,
      storageBackendLabel: diag.adapterLabel,
      storageAvailable: diag.available,
      persistentBackend: diag.persistentBackend,
    });

    if (!diag.available) {
      this.emitStatus({
        phase: 'unavailable',
        errorCode: 'unavailable',
        errorMessage: diag.detail,
      });
      return {
        ok: false,
        state: null,
        status: this.getStatus(),
        recoveredFromBackup: false,
        migratedFromLegacy: false,
        corruptedBoth: false,
        error: diag.detail,
      };
    }

    const [primaryRead, backupRead] = await Promise.all([
      adapter.readRecord('primary'),
      adapter.readRecord('backup'),
    ]);

    if (!primaryRead.ok && !primaryRead.corrupted)
      return this.loadFailure(primaryRead.error ?? 'Primary storage read failed.');
    const backupCheck =
      backupRead.ok && backupRead.record
        ? this.verifyRecordIntegrity(backupRead.record)
        : null;
    const hasValidBackup = Boolean(backupCheck?.valid && backupRead.record);
    const backupSummary = hasValidBackup ? backupRead.record!.meta.summary : null;

    // Check primary record in IndexedDB first
    if (primaryRead.ok && primaryRead.record) {
      const check = this.verifyRecordIntegrity(primaryRead.record);
      if (check.validation.unsupportedFutureVersion) {
        const msg = `Save file uses newer Schema v${check.validation.unsupportedFutureVersion} (this build supports up to v${GAME_CONFIG.saveVersion}). Your save was preserved untouched.`;
        this.emitStatus({
          phase: 'unsupported_version',
          hasSave: true,
          hasBackup: hasValidBackup,
          backupSummary,
          errorCode: 'unsupported_future_version',
          errorMessage: msg,
        });
        return {
          ok: false,
          state: null,
          status: this.getStatus(),
          recoveredFromBackup: false,
          migratedFromLegacy: false,
          corruptedBoth: false,
          unsupportedFutureVersion: check.validation.unsupportedFutureVersion,
          error: msg,
        };
      }

      if (check.valid) {
        const loadedState =
          migrateWorldState(primaryRead.record.payload);
        this.activeWorldId = primaryRead.record.meta.worldId;
        this.committedRevision = primaryRead.record.meta.revision;
        this.lastCommittedPrimaryRecord = primaryRead.record;
        this.latestInMemoryWorld = loadedState;

        this.emitStatus({
          phase: 'saved',
          hasSave: true,
          hasBackup: hasValidBackup,
          worldId: primaryRead.record.meta.worldId,
          revision: primaryRead.record.meta.revision,
          lastSavedEpochMs: primaryRead.record.meta.savedAtEpochMs,
          byteSizeEstimate: primaryRead.record.meta.byteSizeEstimate,
          summary: buildSnapshotSummary(loadedState),
          backupSummary,
          recoveredFromBackup: false,
          migratedFromLegacy: Boolean(primaryRead.record.meta.migratedFromLegacy),
          conflictRemoteMeta: null,
          errorCode: null,
          errorMessage: null,
        });

        return {
          ok: true,
          state: loadedState,
          status: this.getStatus(),
          recoveredFromBackup: false,
          migratedFromLegacy: false,
          corruptedBoth: false,
        };
      }
    }

    // Primary was missing or corrupted — check valid backup before looking at legacy localStorage
    const primaryWasCorrupt =
      primaryRead.corrupted ||
      (primaryRead.ok && primaryRead.record !== null && !this.verifyRecordIntegrity(primaryRead.record).valid);

    if ((primaryWasCorrupt || !primaryRead.record) && hasValidBackup && backupRead.record) {
      const recovered = migrateWorldState(backupRead.record.payload);
      const nextRevision = Math.max(1, backupRead.record.meta.revision + 1);
      const now = Date.now();
      recovered.lastSavedEpochMs = now;
      const checksum = computeWorldChecksum(recovered, nextRevision, backupRead.record.meta.worldId);
      const restoredRecord: StoredSnapshotRecord = {
        meta: {
          slot: 'primary',
          worldId: backupRead.record.meta.worldId,
          revision: nextRevision,
          saveVersion: recovered.saveVersion,
          savedAtEpochMs: now,
          checksum,
          byteSizeEstimate: estimateWorldByteSize(recovered),
          tabId: this.tabId,
          summary: buildSnapshotSummary(recovered),
        },
        payload: cloneWorldState(recovered),
      };
      const result = await adapter.writeRecord('primary', restoredRecord);
      if (!result.ok) return this.loadFailure(result.error ?? 'Recovery failed. Backup retained.');

      this.activeWorldId = restoredRecord.meta.worldId;
      this.committedRevision = nextRevision;
      this.lastCommittedPrimaryRecord = restoredRecord;
      this.latestInMemoryWorld = recovered;

      this.emitStatus({
        phase: 'saved',
        hasSave: true,
        hasBackup: true,
        worldId: restoredRecord.meta.worldId,
        revision: nextRevision,
        lastSavedEpochMs: now,
        byteSizeEstimate: restoredRecord.meta.byteSizeEstimate,
        summary: restoredRecord.meta.summary,
        backupSummary,
        recoveredFromBackup: true,
        migratedFromLegacy: false,
        conflictRemoteMeta: null,
        errorCode: null,
        errorMessage: 'Primary save was corrupted and has been restored from your last known-good backup.',
      });

      return {
        ok: true,
        state: recovered,
        status: this.getStatus(),
        recoveredFromBackup: true,
        migratedFromLegacy: false,
        corruptedBoth: false,
      };
    }

    // If primary was missing (fresh IndexedDB), check legacy localStorage v1/v2/v3 for non-destructive migration
    if (!backupRead.ok && !backupRead.corrupted)
      return this.loadFailure(backupRead.error ?? 'Backup storage read failed.');
    if (!primaryWasCorrupt && !backupRead.record && !backupRead.corrupted) {
      const legacySnapshots = readLegacyLocalStorageSnapshots(this.legacySource);
      for (const candidate of legacySnapshots) {
        const { validation, parsed } = this.parseLegacySnapshot(candidate.rawText);
        if (validation.unsupportedFutureVersion) {
          const msg = `Legacy save uses unsupported future Schema v${validation.unsupportedFutureVersion}. Original data preserved.`;
          this.emitStatus({
            phase: 'unsupported_version',
            hasSave: true,
            errorCode: 'unsupported_future_version',
            errorMessage: msg,
          });
          return {
            ok: false,
            state: null,
            status: this.getStatus(),
            recoveredFromBackup: false,
            migratedFromLegacy: false,
            corruptedBoth: false,
            unsupportedFutureVersion: validation.unsupportedFutureVersion,
            error: msg,
          };
        }
        if (validation.valid && parsed) {
          const migrated = migrateWorldState(parsed);
          const worldId = generateId('world');
          const revision = 1;
          const now = Date.now();
          migrated.lastSavedEpochMs = now;
          const checksum = computeWorldChecksum(migrated, revision, worldId);
          const migratedRecord: StoredSnapshotRecord = {
            meta: {
              slot: 'primary',
              worldId,
              revision,
              saveVersion: migrated.saveVersion,
              savedAtEpochMs: now,
              checksum,
              byteSizeEstimate: estimateWorldByteSize(migrated),
              tabId: this.tabId,
              migratedFromLegacy: true,
              summary: buildSnapshotSummary(migrated),
            },
            payload: cloneWorldState(migrated),
          };

          const writeRes = await adapter.writeRecord('primary', migratedRecord);
          if (!writeRes.ok) {
            // Preserve original legacy localStorage untouched; report error cleanly
            this.emitStatus({
              phase: 'error',
              errorCode: writeRes.errorCode ?? 'io_error',
              errorMessage: `Migration write failed (${writeRes.error ?? 'storage error'}). Legacy save preserved untouched.`,
            });
            return {
              ok: false,
              state: migrated,
              status: this.getStatus(),
              recoveredFromBackup: candidate.sourceKey === 'backup',
              migratedFromLegacy: false,
              corruptedBoth: false,
              error: writeRes.error,
            };
          }

          // Verify newly written IndexedDB snapshot before considering migration complete!
          const verifyRead = await adapter.readRecord('primary');
          const verified =
            verifyRead.ok &&
            verifyRead.record !== null &&
            this.verifyRecordIntegrity(verifyRead.record).valid;

          if (!verified) {
            this.emitStatus({
              phase: 'error',
              errorCode: 'corrupted_record',
              errorMessage:
                'Migrated snapshot failed post-write verification. Original legacy save preserved.',
            });
            return {
              ok: false,
              state: migrated,
              status: this.getStatus(),
              recoveredFromBackup: candidate.sourceKey === 'backup',
              migratedFromLegacy: false,
              corruptedBoth: false,
              error: 'Post-migration verification failed.',
            };
          }

          // Also seed initial backup slot after verified migration
          const seeded = await adapter.writeRecord('backup', {
            meta: { ...migratedRecord.meta, slot: 'backup' },
            payload: cloneWorldState(migrated),
          });

          this.activeWorldId = worldId;
          this.committedRevision = revision;
          this.lastCommittedPrimaryRecord = migratedRecord;
          this.latestInMemoryWorld = migrated;

          this.emitStatus({
            phase: 'saved',
            hasSave: true,
            hasBackup: seeded.ok,
            worldId,
            revision,
            lastSavedEpochMs: now,
            byteSizeEstimate: migratedRecord.meta.byteSizeEstimate,
            summary: migratedRecord.meta.summary,
            backupSummary: seeded.ok ? migratedRecord.meta.summary : null,
            recoveredFromBackup: candidate.sourceKey === 'backup',
            migratedFromLegacy: true,
            conflictRemoteMeta: null,
            errorCode: null,
            errorMessage: null,
          });

          return {
            ok: true,
            state: migrated,
            status: this.getStatus(),
            recoveredFromBackup: candidate.sourceKey === 'backup',
            migratedFromLegacy: true,
            corruptedBoth: false,
          };
        }
      }
    }

    // Both primary and backup were corrupted
    if (primaryWasCorrupt || backupRead.corrupted || backupRead.record) {
      const msg =
        'Both primary and backup saves are corrupted and could not be verified. Your data was not silently wiped—import a JSON backup or start a New Life.';
      this.emitStatus({
        phase: 'corrupted',
        hasSave: false,
        hasBackup: false,
        errorCode: 'corrupted_record',
        errorMessage: msg,
      });
      return {
        ok: false,
        state: null,
        status: this.getStatus(),
        recoveredFromBackup: false,
        migratedFromLegacy: false,
        corruptedBoth: true,
        error: msg,
      };
    }

    // Truly empty fresh install
    this.emitStatus({
      phase: 'idle',
      hasSave: false,
      hasBackup: false,
      worldId: null,
      revision: 0,
      lastSavedEpochMs: null,
      summary: null,
      backupSummary: null,
      errorCode: null,
      errorMessage: null,
    });
    return {
      ok: true,
      state: null,
      status: this.getStatus(),
      recoveredFromBackup: false,
      migratedFromLegacy: false,
      corruptedBoth: false,
    };
  }

  /**
   * Starts a brand-new world (or replaces the active world) with a fresh worldId
   * and immediately commits it so queued writes from any previous world cannot resurrect it.
   */
  async commitNewWorld(state: WorldState): Promise<SaveOperationResult> {
    this.invalidatePendingWrites('Superseded by new world creation.');
    const priorId = this.activeWorldId;
    const priorRevision = this.committedRevision;
    const priorState = this.latestInMemoryWorld;
    const generation = this.generation;
    this.activeWorldId = generateId('world');
    this.committedRevision = 0;
    this.latestInMemoryWorld = cloneWorldState(state);
    const result = await this.enqueueSave(state, { urgent: true, forceOverwriteConflict: true });
    if (!result.ok && generation === this.generation) {
      this.activeWorldId = priorId;
      this.committedRevision = priorRevision;
      this.latestInMemoryWorld = priorState;
    }
    return result;
  }

  /**
   * Debounced routine autosave (used for passive 15s simulation ticks / frequent minor updates).
   * Coalesces rapid consecutive calls into a single async write.
   */
  scheduleAutosave(state: WorldState): void {
    if (!this.activeWorldId) {
      this.activeWorldId = generateId('world');
    }
    this.latestInMemoryWorld = state;
    const gen = this.generation;
    const worldId = this.activeWorldId;

    if (this.pendingWrite && this.pendingWrite.generation === gen) {
      this.pendingWrite.state = cloneWorldState(state);
    } else {
      this.pendingWrite = {
        generation: gen,
        worldId,
        state: cloneWorldState(state),
        urgent: false,
        forceOverwriteConflict: false,
        resolvers: [],
      };
    }

    if (this.status.phase !== 'saving' && this.status.phase !== 'conflict') {
      this.emitStatus({ phase: 'pending', errorCode: null, errorMessage: null });
    }

    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.processQueue();
    }, this.autosaveDebounceMs);
  }

  /**
   * Immediate critical-action or manual save.
   * Cancels pending debounce timer and serializes cleanly behind any in-flight write.
   */
  saveNow(
    state: WorldState,
    options?: { forceOverwriteConflict?: boolean }
  ): Promise<SaveOperationResult> {
    if (!this.activeWorldId) {
      this.activeWorldId = generateId('world');
    }
    this.latestInMemoryWorld = state;
    return this.enqueueSave(state, {
      urgent: true,
      forceOverwriteConflict: Boolean(options?.forceOverwriteConflict),
    });
  }

  /**
   * Best-effort flush triggered on visibilitychange / pagehide.
   * Never falsely reports success before storage confirms.
   */
  flushBestEffort(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.pendingWrite) {
      this.pendingWrite.urgent = true;
      void this.processQueue();
    } else if (this.latestInMemoryWorld && this.activeWorldId && this.status.phase === 'pending') {
      void this.saveNow(this.latestInMemoryWorld);
    }
  }

  private enqueueSave(
    state: WorldState,
    opts: { urgent: boolean; forceOverwriteConflict: boolean }
  ): Promise<SaveOperationResult> {
    const gen = this.generation;
    const worldId = this.activeWorldId ?? generateId('world');
    this.activeWorldId = worldId;

    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    return new Promise<SaveOperationResult>((resolve) => {
      if (this.pendingWrite && this.pendingWrite.generation === gen) {
        // Coalesce latest state while keeping all waiting resolvers!
        this.pendingWrite.state = cloneWorldState(state);
        this.pendingWrite.urgent = this.pendingWrite.urgent || opts.urgent;
        this.pendingWrite.forceOverwriteConflict =
          this.pendingWrite.forceOverwriteConflict || opts.forceOverwriteConflict;
        this.pendingWrite.resolvers.push(resolve);
      } else {
        this.pendingWrite = {
          generation: gen,
          worldId,
          state: cloneWorldState(state),
          urgent: opts.urgent,
          forceOverwriteConflict: opts.forceOverwriteConflict,
          resolvers: [resolve],
        };
      }

      if (this.status.phase !== 'saving') {
        this.emitStatus({ phase: 'pending' });
      }
      void this.processQueue();
    });
  }

  private async processQueue(): Promise<void> {
    if (this.isFlushing) return;
    this.isFlushing = true;

    try {
      while (this.pendingWrite) {
        const req = this.pendingWrite;
        this.pendingWrite = null;

        if (req.generation !== this.generation) {
          for (const resolve of req.resolvers) {
            resolve({
              ok: false,
              revision: this.committedRevision,
              savedAtEpochMs: this.status.lastSavedEpochMs,
              skipped: true,
              errorCode: 'stale_generation',
              error: 'Save cancelled because world was replaced or deleted.',
            });
          }
          continue;
        }

        const result = await serial(() => this.executeSingleCommit(req)).catch((err): SaveOperationResult => {
          const error = String(err);
          this.emitStatus({phase:'error', errorCode:'io_error', errorMessage:error});
          return {ok:false, revision:this.committedRevision, savedAtEpochMs:this.status.lastSavedEpochMs, error};
        });
        for (const resolve of req.resolvers) {
          resolve(result);
        }
      }
    } finally {
      this.isFlushing = false;
    }
  }

  private async executeSingleCommit(req: PendingWriteRequest): Promise<SaveOperationResult> {
    const adapter = await this.getAdapter();
    const diag = await adapter.getDiagnostics();
    if (!diag.available) {
      const msg = diag.detail || 'Storage backend is unavailable.';
      this.emitStatus({
        phase: 'unavailable',
        storageAvailable: false,
        errorCode: 'unavailable',
        errorMessage: msg,
      });
      return {
        ok: false,
        revision: this.committedRevision,
        savedAtEpochMs: this.status.lastSavedEpochMs,
        errorCode: 'unavailable',
        error: msg,
      };
    }

    this.emitStatus({ phase: 'saving', errorCode: null, errorMessage: null });

    // Multi-tab / stale-revision check BEFORE writing
    const remotePrimary = await adapter.readMetadata('primary');
    if (!remotePrimary.ok && !req.forceOverwriteConflict)
      throw new Error('Cannot verify latest save revision. Retry after reloading.');
    if (!remotePrimary.meta && this.committedRevision > 0 && !req.forceOverwriteConflict) {
      const error = 'Save was removed in another tab. Reload before continuing.';
      this.emitStatus({phase:'conflict', errorCode:'conflict', errorMessage:error});
      return {ok:false, conflict:true, errorCode:'conflict', error,
        revision:this.committedRevision, savedAtEpochMs:this.status.lastSavedEpochMs};
    }
    if (!req.forceOverwriteConflict) {
      if (remotePrimary.ok && remotePrimary.meta) {
        const remote = remotePrimary.meta;
        const isDifferentNewerWorld = remote.worldId !== req.worldId && this.committedRevision > 0;
        const isNewerRevision = remote.worldId === req.worldId && remote.revision !== this.committedRevision;
        if (isDifferentNewerWorld || isNewerRevision) {
          const msg = `Save blocked: another tab committed revision #${remote.revision} (Day ${remote.summary.day}). Reload latest save or choose Force Save in Settings.`;
          this.emitStatus({
            phase: 'conflict',
            conflictRemoteMeta: remote,
            errorCode: 'conflict',
            errorMessage: msg,
          });
          return {
            ok: false,
            revision: this.committedRevision,
            savedAtEpochMs: this.status.lastSavedEpochMs,
            conflict: true,
            errorCode: 'conflict',
            error: msg,
          };
        }
      }
    }

    // Re-check generation after async metadata read (in case deleteSave() happened mid-flight!)
    if (req.generation !== this.generation) {
      return {
        ok: false,
        revision: this.committedRevision,
        savedAtEpochMs: this.status.lastSavedEpochMs,
        skipped: true,
        errorCode: 'stale_generation',
        error: 'Save aborted before write because world was deleted or replaced.',
      };
    }

    // Preserve previous known-good committed primary snapshot into backup BEFORE overwriting primary
    let pairedBackup: StoredSnapshotRecord | undefined;
    let backupSaved = this.status.hasBackup;
    let backupSummary = this.status.backupSummary;
    if (this.lastCommittedPrimaryRecord) {
      const prevCheck = this.verifyRecordIntegrity(this.lastCommittedPrimaryRecord);
      if (prevCheck.valid) {
        const backupRecord: StoredSnapshotRecord = {
          meta: { ...this.lastCommittedPrimaryRecord.meta, slot: 'backup' },
          payload: this.lastCommittedPrimaryRecord.payload,
        };
        if (adapter.id === 'indexeddb') pairedBackup = backupRecord;
        const bRes = pairedBackup ? {ok:true} : await adapter.writeRecord('backup', backupRecord);
        if (bRes.ok) {
          backupSaved = true;
          backupSummary = backupRecord.meta.summary;
        }
      }
    }

    const nextRevision = Math.max(this.committedRevision, remotePrimary.meta?.revision ?? 0) + 1;
    const savedAtEpochMs = Date.now();
    const payloadToWrite = cloneWorldState(req.state);
    payloadToWrite.saveVersion = GAME_CONFIG.saveVersion;
    payloadToWrite.lastSavedEpochMs = savedAtEpochMs;

    const checksum = computeWorldChecksum(payloadToWrite, nextRevision, req.worldId);
    const summary = buildSnapshotSummary(payloadToWrite);
    const byteSizeEstimate = estimateWorldByteSize(payloadToWrite);

    const record: StoredSnapshotRecord = {
      meta: {
        slot: 'primary',
        worldId: req.worldId,
        revision: nextRevision,
        saveVersion: payloadToWrite.saveVersion,
        savedAtEpochMs,
        checksum,
        byteSizeEstimate,
        tabId: this.tabId,
        summary,
      },
      payload: payloadToWrite,
    };

    // Bounded retry loop for transient I/O errors (never retries quota_exceeded)
    let lastErr: { code?: StorageErrorCode; message?: string } = {};
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      // Check generation right before each write attempt
      if (req.generation !== this.generation) {
        return {
          ok: false,
          revision: this.committedRevision,
          savedAtEpochMs: this.status.lastSavedEpochMs,
          skipped: true,
          errorCode: 'stale_generation',
          error: 'Save aborted before commit because world was deleted or replaced.',
        };
      }

      const writeRes = await adapter.writeRecord('primary', record, pairedBackup, remotePrimary.ok ? remotePrimary.meta : undefined);
      if (writeRes.ok) {
        // Check generation one final time: if delete occurred while write was finishing in IDB,
        // immediately delete the accidentally written record so deleted world NEVER resurrects!
        if (req.generation !== this.generation) {
          // A queued delete or replacement owns cleanup under the same lock.
          return {
            ok: false,
            revision: this.committedRevision,
            savedAtEpochMs: this.status.lastSavedEpochMs,
            skipped: true,
            errorCode: 'stale_generation',
            error: 'Stale in-flight write cleaned up after world deletion.',
          };
        }

        // Storage confirmed success! Now update authoritative metadata & broadcast.
        this.committedRevision = nextRevision;
        this.lastCommittedPrimaryRecord = record;
        this.emitStatus({
          phase: 'saved',
          hasSave: true,
          hasBackup: backupSaved,
          worldId: req.worldId,
          revision: nextRevision,
          lastSavedEpochMs: savedAtEpochMs,
          byteSizeEstimate,
          summary,
          backupSummary,
          recoveredFromBackup: false,
          conflictRemoteMeta: null,
          errorCode: null,
          errorMessage: null,
        });

        this.broadcast({
          type: 'committed',
          tabId: this.tabId,
          worldId: req.worldId,
          revision: nextRevision,
          savedAtEpochMs,
        });

        return {
          ok: true,
          revision: nextRevision,
          savedAtEpochMs,
        };
      }

      if (writeRes.errorCode === 'conflict') {
        this.emitStatus({phase:'conflict',errorCode:'conflict',errorMessage:writeRes.error ?? 'Reload the latest save.'});
        return {ok:false,conflict:true,errorCode:'conflict',error:writeRes.error,
          revision:this.committedRevision,savedAtEpochMs:this.status.lastSavedEpochMs};
      }
      lastErr = { code: writeRes.errorCode, message: writeRes.error };
      if (writeRes.errorCode === 'quota_exceeded' || writeRes.errorCode === 'permission_denied') {
        break;
      }
      if (attempt < this.maxRetries && this.retryDelayMs > 0) {
        await new Promise((r) => setTimeout(r, this.retryDelayMs * (attempt + 1)));
      }
    }

    // Write failed — previous known-good backup & committed metadata remain untouched!
    const errMsg = lastErr.message ?? 'Unable to persist save snapshot.';
    this.emitStatus({
      phase: 'error',
      errorCode: lastErr.code ?? 'io_error',
      errorMessage: errMsg,
    });
    return {
      ok: false,
      revision: this.committedRevision,
      savedAtEpochMs: this.status.lastSavedEpochMs,
      errorCode: lastErr.code ?? 'io_error',
      error: errMsg,
    };
  }

  /**
   * Explicitly restores the previous known-good backup snapshot on player request.
   */
  async restoreBackup(): Promise<LoadWorldResult> {
    this.invalidatePendingWrites('Cancelled for backup restore.');
    const adapter = await this.getAdapter();
    const backupRead = await adapter.readRecord('backup');
    if (!backupRead.ok || !backupRead.record) {
      const msg = 'No valid backup snapshot is available to restore.';
      this.emitStatus({ phase: 'error', errorCode: 'corrupted_record', errorMessage: msg });
      return {
        ok: false,
        state: null,
        status: this.getStatus(),
        recoveredFromBackup: false,
        migratedFromLegacy: false,
        corruptedBoth: false,
        error: msg,
      };
    }

    const check = this.verifyRecordIntegrity(backupRead.record);
    if (!check.valid) {
      const msg = 'Backup snapshot failed integrity verification and cannot be restored.';
      this.emitStatus({ phase: 'corrupted', errorCode: 'corrupted_record', errorMessage: msg });
      return {
        ok: false,
        state: null,
        status: this.getStatus(),
        recoveredFromBackup: false,
        migratedFromLegacy: false,
        corruptedBoth: false,
        error: msg,
      };
    }

    const restored = migrateWorldState(backupRead.record.payload);
    this.activeWorldId = backupRead.record.meta.worldId;
    this.committedRevision = Math.max(this.committedRevision, backupRead.record.meta.revision);
    this.latestInMemoryWorld = restored;

    const commitRes = await this.saveNow(restored, { forceOverwriteConflict: true });
    if (commitRes.ok) {
      this.emitStatus({ recoveredFromBackup: true });
    }
    return {
      ok: commitRes.ok,
      state: commitRes.ok ? restored : null,
      status: this.getStatus(),
      recoveredFromBackup: commitRes.ok,
      migratedFromLegacy: false,
      corruptedBoth: false,
      error: commitRes.error,
    };
  }

  /**
   * Validates and imports a JSON snapshot safely.
   * Invalid imports NEVER modify, delete, or overwrite the active or stored world.
   */
  async importJson(jsonText: string): Promise<{
    ok: boolean;
    state?: WorldState;
    error?: string;
  }> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      return { ok: false, error: 'Invalid JSON syntax. Existing save was not modified.' };
    }

    const validation = validateWorldState(parsed);
    if (validation.unsupportedFutureVersion) {
      return {
        ok: false,
        error: `Snapshot uses newer Schema v${validation.unsupportedFutureVersion} (max supported: v${GAME_CONFIG.saveVersion}). Existing save was not modified.`,
      };
    }
    if (!validation.valid) {
      return {
        ok: false,
        error: `${validation.reason ?? 'Snapshot is not a valid MADE 1986 save.'} Existing save was not modified.`,
      };
    }

    let migrated: WorldState;
    try {
      migrated = migrateWorldState(parsed as WorldState);
      if (!validateWorldState(migrated).valid) throw new Error();
    } catch {
      return {ok:false, error:'Incomplete save. Existing world preserved.'};
    }
    const saveRes = await this.commitNewWorld(migrated);
    if (!saveRes.ok) {
      return {
        ok: false,
        error: saveRes.error ?? 'Failed to persist imported save snapshot.',
      };
    }
    return { ok: true, state: migrated };
  }

  exportJson(state: WorldState): string {
    return exportWorldJson(state);
  }

  /**
   * Deletes all stored snapshots (primary, backup, and legacy localStorage keys)
   * while cancelling any pending/in-flight writes so a deleted world can NEVER resurrect.
   */
  async deleteAllSaves(): Promise<StorageWriteResult> {
    this.invalidatePendingWrites('World save deleted by user.');
    return serial(() => this.deleteLocked());
  }

  private async deleteLocked(): Promise<StorageWriteResult> {
    const adapter = await this.getAdapter();
    const remote = await adapter.readMetadata('primary');
    if (remote.meta && this.committedRevision > 0 && (remote.meta.worldId !== this.activeWorldId ||
        remote.meta.revision !== this.committedRevision)) {
      const error = 'Another tab changed this world. Reload before deleting.';
      this.emitStatus({phase:'conflict',errorCode:'conflict',errorMessage:error});
      return {ok:false,errorCode:'conflict',error};
    }
    const res = await adapter.deleteAll();
    if (!res.ok) {
      this.emitStatus({phase:'error', errorMessage:res.error ?? 'Delete failed.'});
      return res;
    }
    this.activeWorldId = null;
    this.committedRevision = 0;
    this.lastCommittedPrimaryRecord = null;
    this.latestInMemoryWorld = null;

    // Also clear legacy localStorage keys so deleted save does not silently re-migrate on reload
    if (this.legacySource) {
      try {
        this.legacySource.removeItem('made_chicago_1986_save_v1');
        this.legacySource.removeItem('made_chicago_1986_backup_v1');
      } catch {
        // ignore legacy cleanup errors
      }
    }

    this.emitStatus({
      phase: res.ok ? 'idle' : 'error',
      hasSave: false,
      hasBackup: false,
      worldId: null,
      revision: 0,
      lastSavedEpochMs: null,
      byteSizeEstimate: 0,
      summary: null,
      backupSummary: null,
      recoveredFromBackup: false,
      migratedFromLegacy: false,
      conflictRemoteMeta: null,
      errorCode: res.ok ? null : res.errorCode ?? 'io_error',
      errorMessage: res.ok ? null : res.error ?? 'Failed to clear save data.',
    });

    if (res.ok) {
      this.broadcast({
        type: 'deleted',
        tabId: this.tabId,
        worldId: null,
        revision: 0,
        savedAtEpochMs: Date.now(),
      });
    }

    return res;
  }

  dispose(): void {
    this.invalidatePendingWrites('Coordinator disposed.');
    if (this.channel) {
      try {
        this.channel.close();
      } catch {
        // ignore
      }
      this.channel = null;
    }
    this.listeners.clear();
  }
}

export const defaultSaveCoordinator = new SaveCoordinator();
