## Alpha 0.2.0 update

Historical report below. Follow-up testing found concurrent save, import and recovery defects. See ALPHA_0_2_0_NPC_INTELLIGENCE_REPORT.md for corrections and limitations.

# MADE: Chicago 1986 — Alpha 0.1.5 Persistence, Reliability & Performance Report

**Version:** `Alpha 0.1.5`  
**Scope:** Stage 1 — Local Persistence Architecture, Save Integrity, Authoritative Simulation Clock & Runtime Performance  
**Status:** Verified & Complete (78/78 automated tests passing, 3-seed 365-day `$0.00` reconciliation, Vite build + TypeScript lint pass, Chromium mobile verification pass)

---

## 1. Storage Architecture & Future Android Readiness

Alpha 0.1.5 replaces synchronous `localStorage.setItem(JSON.stringify(state))` persistence with a modular, asynchronous, platform-agnostic storage architecture in `src/core/storageAdapter.ts`:

- **`StorageAdapter` Interface:** Exposes async `readPrimary`, `writePrimary`, `readBackup`, `writeBackup`, `readMetadata`, `deleteAll`, and `getCapabilities` methods. Future Android packaging (Capacitor SQLite / native filesystem) can plug in by implementing this interface without touching simulation or UI code.
- **`IndexedDBStorageAdapter` (Primary Browser Engine):** Stores full structured snapshots inside IndexedDB database `made_chicago_1986_db` (object store `snapshots`, keys `primary` and `backup`), eliminating `localStorage` ~5 MB quota cliffs and main-thread JSON serialization stalls.
- **`LocalStorageFallbackAdapter`:** Automatic safe fallback if IndexedDB is blocked or unavailable in restricted browser contexts.
- **`MemoryStorageAdapter`:** Deterministic in-memory adapter with fault-injection hooks (`failWrites`, `failReads`, `writeDelayMs`) for automated reliability testing.
- **Fast Integrity Checksums:** Every snapshot envelope carries a fast FNV-1a checksum (`computeWorldChecksum`), byte-size estimate, `worldId`, monotonic `revision`, `schemaVersion`, and `summary` metadata for instant Title/Settings rendering.

---

## 2. Legacy Save Migration Rules (v1 / v2 / v3)

Implemented in `src/core/persistence.ts` and `src/core/saveCoordinator.ts`:

- **Non-Destructive Legacy Reads:** On first load when IndexedDB has no primary snapshot, `SaveCoordinator` checks legacy `localStorage` keys (`made_chicago_1986_save_v1` and `made_chicago_1986_save_v1_backup`).
- **Validated Migration & Post-Write Verification:** Legacy saves pass through `validateWorldState()` and `migrateWorldState()`, are written to IndexedDB, and are read back to verify persistence before reporting success.
- **Original Data Preserved:** Legacy `localStorage` records are **never deleted** during migration so failed migrations or interrupted sessions cannot cause data loss.
- **Anti-Overwrite Protection:** Once IndexedDB holds a valid primary snapshot, stale legacy `localStorage` entries can never overwrite newer IndexedDB data.
- **Unsupported Future Schema Guard:** Saves with `saveVersion > GAME_CONFIG.saveVersion` are detected explicitly (`unsupported_version` state) and preserved untouched rather than silently corrupted or overwritten.

---

## 3. Centralized Save Coordination & Failure Recovery

Implemented in `src/core/saveCoordinator.ts`:

- **Serialized & Coalesced Async Write Queue:** Rapid gameplay actions never race or overlap IndexedDB transactions; concurrent dirty states coalesce cleanly onto the latest snapshot revision.
- **Immediate vs. Debounced Writes:** Critical mutations (bank transfers, trades, property/business actions, debt payments, arrests, new world creation, manual `Save Now`) commit immediately; passive simulation ticks use debounced autosaving (`1,200 ms`) plus `visibilitychange` / `pagehide` best-effort flush.
- **Backup Before Overwrite:** Prior verified primary snapshots are promoted to `backup` before overwriting `primary`.
- **Stale Write & Delete Cancellation:** Every world lifecycle carries a monotonic generation token; deleting or replacing a world immediately cancels pending timers and discards any in-flight write responses so deleted saves can never resurrect.
- **Multi-Tab Conflict Detection:** Uses browser-scoped `BroadcastChannel` (gated safely behind `typeof window !== 'undefined' && typeof document !== 'undefined'`) plus pre-write revision metadata checks to surface explicit `conflict` resolution actions (`Reload Latest Save` vs. `Keep This Tab's Save`).
- **Honest Save Status & UI (`Modals.tsx`, `TitleScreen.tsx`):** Settings displays real storage engine, status badge (`Saved & Verified`, `Saving…`, `Pending`, `Conflict`, `Error`, `Corrupted`), revision `#`, last saved timestamp, estimated KB, manual `Save Now` awaiting real storage confirmation, one-tap `Restore Previous Backup Snapshot`, safe JSON export/import validation (rejecting malformed JSON without disturbing active saves), and two-tap delete confirmation.

---

## 4. Authoritative Simulation Clock Hardening

Implemented in `src/core/simulationClock.ts`:

- **Single-Interval `SimulationClockController`:** Replaces scattered timers in `App.tsx` with one deterministic controller with clean start/stop/visibility teardown.
- **Idempotent Offline Catch-Up (`runSafeOfflineCatchUp`):** Removes duplicate catch-up invocation on boot, caps catch-up at 14 in-game days, protects against backward system-clock jumps (`computeSafeElapsedMs`), and respects prison lock rules cleanly.
- **Zero-Drift Accounting:** Rapid consecutive trades, deposits, and ticks continue to preserve `$0.00` reconciliation difference across all accounts.

---

## 5. Measured Performance Before vs. After (Day 30 World — 151.6 KB)

| Hot Path Operation | Baseline (`Alpha 0.1.4`) | Optimized (`Alpha 0.1.5`) | Improvement |
| :--- | :---: | :---: | :---: |
| Synchronous action state clone + serialize | `3.568 ms` (`JSON.parse(JSON.stringify)` + sync `JSON.stringify` + sync `localStorage` I/O) | `1.680 ms` (`structuredClone`, `0 ms` sync stringify, async coalesced IDB write) | **52.9% faster** main-thread click cost |
| Settings modal save-status inspection | `~3.62 ms` (full `localStorage` parse + `migrateWorldState` per render) | `0.00026 ms` (cached `SaveCoordinatorStatus` snapshot) | **>13,000x faster** |
| 365-day full headless simulation | `113.45 ms` | `~113 ms` (parity maintained) | Deterministic parity |

---

## 6. Verification Summary

- **Automated Unit & Persistence Tests:** `78 / 78 PASS` (`src/core/simulation.test.ts` 61 + `src/core/mapMath.test.ts` 7 + `src/core/persistence.test.ts` 10 covering legacy v2 migration, anti-overwrite, failed migration safety, quota errors, primary/backup corruption, future v99 preservation, invalid JSON import rejection, 15-action write coalescing, multi-tab conflict detection/reload, delete during in-flight write, offline catch-up idempotency/backward clock/14-day cap/prison lock, and single-interval clock + `$0.00` accounting).
- **3-Seed 365-Day Economic Stress Audit (`auditStressTest.ts`):** `PASS` across all 3 seeds, `$0.00` reconciliation discrepancy at every checkpoint.
- **Build & Type Check:** `compile_applet` (Vite production build) `PASS`; `lint_applet` (`tsc --noEmit`) `PASS`.
- **Headless Chromium Mobile Verification (`390x844`):** Verified IndexedDB active (`Saved & Verified`), Settings layout visually inspected (`alpha015-settings-mobile.png`), invalid JSON import rejected safely, reload displays `CONTINUE` from IndexedDB, legacy `localStorage` v2 save auto-migrates to IndexedDB (`v3`) while keeping original `localStorage` key intact, `0` console/page errors, `0` horizontal overflow.
