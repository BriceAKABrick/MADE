/**
 * MADE — Chicago 1986 (Alpha 0.1.5)
 * Authoritative Simulation Clock Guard & Safe Offline Catch-Up Controller.
 * Prevents duplicate intervals, React initialization double catch-up, system-clock
 * backward jumps, and offline prison sentence skipping.
 */

import { GAME_CONFIG } from './config';
import { advanceSimulationTime, processOfflineCatchUp } from './simulation';
import type { OfflineReturnSummary, WorldState } from './types';

/**
 * Fast, safe deep clone for state isolation.
 * Uses native structuredClone (~30%+ faster than JSON.parse(JSON.stringify)) with JSON fallback.
 */
export function cloneWorldState(state: WorldState): WorldState {
  if (typeof globalThis.structuredClone === 'function') {
    return globalThis.structuredClone(state);
  }
  return JSON.parse(JSON.stringify(state)) as WorldState;
}

/**
 * Defensively computes elapsed real milliseconds while guarding against backward
 * system-clock adjustments, NTP jumps, or NaN timestamps.
 */
export function computeSafeElapsedMs(lastEpochMs: number, nowEpochMs: number): {
  elapsedMs: number;
  clockMovedBackward: boolean;
} {
  if (!Number.isFinite(nowEpochMs) || !Number.isFinite(lastEpochMs) || lastEpochMs <= 0) {
    return { elapsedMs: 0, clockMovedBackward: false };
  }
  if (nowEpochMs < lastEpochMs) {
    return { elapsedMs: 0, clockMovedBackward: true };
  }
  return { elapsedMs: nowEpochMs - lastEpochMs, clockMovedBackward: false };
}

export interface SafeCatchUpResult {
  applied: boolean;
  summary: OfflineReturnSummary | null;
  clockMovedBackward: boolean;
  blockedByPrison: boolean;
  reason?: string;
}

/**
 * Idempotent wrapper over processOfflineCatchUp():
 * - Defensively handles backward system clocks without corrupting timestamps.
 * - Never lets offline time advance a prison sentence.
 * - Never executes twice for the same real-time window (even across rapid visibility/focus events).
 * - Preserves exact 14-day max offline catch-up cap and single-billing daily/weekly guards.
 */
export function runSafeOfflineCatchUp(
  state: WorldState,
  nowEpochMs: number
): SafeCatchUpResult {
  const { elapsedMs, clockMovedBackward } = computeSafeElapsedMs(
    state.lastRealTickEpochMs,
    nowEpochMs
  );

  if (clockMovedBackward) {
    // Re-anchor safely to current wall clock without subtracting or duplicating game time
    state.lastRealTickEpochMs = nowEpochMs;
    return {
      applied: false,
      summary: null,
      clockMovedBackward: true,
      blockedByPrison: Boolean(state.prison?.isImprisoned),
      reason: 'System clock moved backward; timeline anchored safely without duplicate progression.',
    };
  }

  // Already processed this exact or newer wall-clock timestamp
  if (elapsedMs < 120_000) {
    state.lastRealTickEpochMs = Math.max(state.lastRealTickEpochMs, nowEpochMs);
    return {
      applied: false,
      summary: null,
      clockMovedBackward: false,
      blockedByPrison: Boolean(state.prison?.isImprisoned),
    };
  }

  // Prison rule: offline real-time never skips or completes a sentence
  if (state.prison.isImprisoned) {
    state.lastRealTickEpochMs = nowEpochMs;
    return {
      applied: false,
      summary: null,
      clockMovedBackward: false,
      blockedByPrison: true,
      reason: 'Offline progression paused while serving Cook County Penitentiary sentence.',
    };
  }

  const prevDays = state.day;
  const prevMins = state.totalMinutesElapsed;
  const summary = processOfflineCatchUp(state, nowEpochMs);
  state.lastRealTickEpochMs = nowEpochMs;

  return {
    applied: Boolean(summary) || state.day !== prevDays || state.totalMinutesElapsed !== prevMins,
    summary,
    clockMovedBackward: false,
    blockedByPrison: false,
  };
}

/**
 * Computes passive live tick game minutes based on configured scale
 * (default: 60 real min/day -> 15s tick = 6 game minutes).
 */
export function computePassiveTickGameMinutes(
  realMinutesPerGameDay: number,
  tickIntervalMs = 15_000
): number {
  const realMins = Math.max(0.05, tickIntervalMs / 60_000);
  const safeScale = Math.max(10, realMinutesPerGameDay || GAME_CONFIG.defaultRealMinutesPerGameDay);
  return Math.max(2, Math.round((1440 / safeScale) * realMins));
}

/**
 * Executes a single guarded passive simulation tick.
 * Skips when imprisoned or when elapsed wall time is negative.
 */
export function runPassiveSimulationTick(
  state: WorldState,
  nowEpochMs: number,
  tickIntervalMs = 15_000
): { advanced: boolean; daysCrossed: number; gameMinutesAdded: number } {
  if (state.prison.isImprisoned) {
    state.lastRealTickEpochMs = Math.max(state.lastRealTickEpochMs, nowEpochMs);
    return { advanced: false, daysCrossed: 0, gameMinutesAdded: 0 };
  }

  const { elapsedMs, clockMovedBackward } = computeSafeElapsedMs(
    state.lastRealTickEpochMs,
    nowEpochMs
  );

  if (clockMovedBackward) {
    state.lastRealTickEpochMs = nowEpochMs;
    return { advanced: false, daysCrossed: 0, gameMinutesAdded: 0 };
  }

  // If the tab slept longer than 2 real minutes, route through safe offline catch-up
  // instead of stacking a live tick on top of a stale timestamp!
  if (elapsedMs >= 120_000) {
    const beforeDay = state.day;
    const beforeMins = state.totalMinutesElapsed;
    runSafeOfflineCatchUp(state, nowEpochMs);
    return {
      advanced: state.totalMinutesElapsed > beforeMins,
      daysCrossed: Math.max(0, state.day - beforeDay),
      gameMinutesAdded: Math.max(0, state.totalMinutesElapsed - beforeMins),
    };
  }

  const gameMins = computePassiveTickGameMinutes(
    state.settings.realMinutesPerGameDay,
    tickIntervalMs
  );
  const res = advanceSimulationTime(state, gameMins);
  state.lastRealTickEpochMs = nowEpochMs;
  return {
    advanced: true,
    daysCrossed: res.daysCrossed,
    gameMinutesAdded: gameMins,
  };
}

/**
 * Single-owner simulation clock controller that guarantees at most one active timer
 * and serializes live ticks against resume catch-up operations.
 */
export class SimulationClockController {
  private timerId: ReturnType<typeof setInterval> | null = null;
  private isBusy = false;
  private readonly intervalMs: number;

  constructor(intervalMs = 15_000) {
    this.intervalMs = intervalMs;
  }

  isRunning(): boolean {
    return this.timerId !== null;
  }

  start(onTick: (nowEpochMs: number) => void): void {
    // Strictly prevent multiple simultaneous intervals
    this.stop();
    this.timerId = setInterval(() => {
      if (this.isBusy) return;
      this.isBusy = true;
      try {
        onTick(Date.now());
      } finally {
        this.isBusy = false;
      }
    }, this.intervalMs);
  }

  /** Run a synchronized resume/catch-up step without racing an active tick */
  runSynchronized<T>(fn: () => T): T | undefined {
    if (this.isBusy) return undefined;
    this.isBusy = true;
    try {
      return fn();
    } finally {
      this.isBusy = false;
    }
  }

  stop(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }
}
