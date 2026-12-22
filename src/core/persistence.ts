/**
 * Persistent Local Storage & Atomic Backup Manager
 * Explicitly reports Local Development Profile status — never fakes cloud sync or Google login.
 */

import { GAME_CONFIG } from './config';
import type { WorldState } from './types';

const PRIMARY_KEY = 'made_chicago_1986_save_v1';
const BACKUP_KEY = 'made_chicago_1986_backup_v1';

export interface SaveStatusInfo {
  hasSave: boolean;
  lastSavedEpochMs: number | null;
  profileMode: 'local_development_profile';
  cloudSyncConfigured: false;
  cloudStatusLabel: string;
}

function isValidWorldState(data: unknown): data is WorldState {
  if (!data || typeof data !== 'object') return false;
  const obj = data as Partial<WorldState>;
  return (
    typeof obj.worldSeed === 'number' &&
    typeof obj.day === 'number' &&
    Boolean(obj.player?.firstName) &&
    Boolean(obj.accounts) &&
    Boolean(obj.neighborhoods) &&
    Boolean(obj.market)
  );
}

/**
 * Safely migrates older Alpha 0.1 save files (v1 -> v2+) without losing any
 * financial accounts, NPC memories, properties, or world history.
 */
export function migrateWorldState(raw: WorldState): WorldState {
  const migrated: WorldState = {
    ...raw,
    saveVersion: GAME_CONFIG.saveVersion,
    contracts: Array.isArray(raw.contracts) ? raw.contracts : [],
    promises: Array.isArray(raw.promises) ? raw.promises : [],
    archivedCharacters: Array.isArray(raw.archivedCharacters) ? raw.archivedCharacters : [],
    player: {
      ...raw.player,
      weeksPaidKickUp:
        typeof raw.player.weeksPaidKickUp === 'number' ? raw.player.weeksPaidKickUp : 0,
    },
  };
  return migrated;
}

export function saveWorldLocally(state: WorldState): { ok: boolean; error?: string } {
  try {
    const stamped: WorldState = {
      ...state,
      saveVersion: GAME_CONFIG.saveVersion,
      lastSavedEpochMs: Date.now(),
    };
    const serialized = JSON.stringify(stamped);

    // Keep previous primary snapshot as recovery backup before overwriting
    const existing = window.localStorage.getItem(PRIMARY_KEY);
    if (existing) {
      window.localStorage.setItem(BACKUP_KEY, existing);
    }

    window.localStorage.setItem(PRIMARY_KEY, serialized);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to write local save.',
    };
  }
}

export function loadWorldLocally(): {
  state: WorldState | null;
  recoveredFromBackup: boolean;
  error?: string;
} {
  try {
    const raw = window.localStorage.getItem(PRIMARY_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidWorldState(parsed)) {
        return { state: migrateWorldState(parsed), recoveredFromBackup: false };
      }
    }
  } catch {
    // Fall through to backup recovery
  }

  try {
    const backupRaw = window.localStorage.getItem(BACKUP_KEY);
    if (backupRaw) {
      const parsed: unknown = JSON.parse(backupRaw);
      if (isValidWorldState(parsed)) {
        const migrated = migrateWorldState(parsed);
        window.localStorage.setItem(PRIMARY_KEY, JSON.stringify(migrated));
        return { state: migrated, recoveredFromBackup: true };
      }
    }
  } catch (err) {
    return {
      state: null,
      recoveredFromBackup: false,
      error: err instanceof Error ? err.message : 'Save file corrupted.',
    };
  }

  return { state: null, recoveredFromBackup: false };
}

export function clearLocalSave(): void {
  try {
    window.localStorage.removeItem(PRIMARY_KEY);
    window.localStorage.removeItem(BACKUP_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getSaveStatus(): SaveStatusInfo {
  const loaded = loadWorldLocally();
  return {
    hasSave: Boolean(loaded.state),
    lastSavedEpochMs: loaded.state?.lastSavedEpochMs ?? null,
    profileMode: 'local_development_profile',
    cloudSyncConfigured: false,
    cloudStatusLabel: 'Local Profile Only (Offline Storage — Cloud Sync Not Configured)',
  };
}

export function exportWorldJson(state: WorldState): string {
  return JSON.stringify(state, null, 2);
}

export function importWorldJson(jsonText: string): { ok: boolean; state?: WorldState; error?: string } {
  try {
    const parsed: unknown = JSON.parse(jsonText);
    if (!isValidWorldState(parsed)) {
      return { ok: false, error: 'File is not a valid MADE 1986 save snapshot.' };
    }
    const migrated = migrateWorldState(parsed);
    saveWorldLocally(migrated);
    return { ok: true, state: migrated };
  } catch {
    return { ok: false, error: 'Invalid JSON format.' };
  }
}
