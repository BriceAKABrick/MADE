/**
 * Vintage Modals:
 * 1. THE CHICAGO RECORD (Black-and-white broadsheet newspaper + archive)
 * 2. Envelope Inbox & "WHILE YOU WERE AWAY" Offline Return Summary
 * 3. Settings, Local Profile Status & Save Export/Import (Zero developer cheats)
 */

import React, { useState } from 'react';
import { Download, Save, Trash2, Upload, Volume2, VolumeX, X } from 'lucide-react';
import { GAME_CONFIG } from '../core/config';
import {
  formatCents,
  formatSignedCents,
  getUpcomingObligations,
} from '../core/money';
import { exportWorldJson, getSaveStatus } from '../core/persistence';
import type { WorldState } from '../core/types';

/* ============================================================================
 * 1. THE CHICAGO RECORD NEWSPAPER MODAL
 * ========================================================================== */
export function NewspaperModal({
  world,
  onClose,
}: {
  world: WorldState;
  onClose: () => void;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const edition = world.newspapers[selectedIdx] ?? world.newspapers[0];
  if (!edition) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="The Chicago Record Newspaper"
      className="fixed inset-0 z-50 bg-black/75 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] px-3 sm:p-6 flex items-center justify-center"
    >
      <div className="w-full max-w-3xl newsprint-sheet border-2 border-[#1F1915] shadow-[0_20px_50px_rgba(0,0,0,0.8)] max-h-[90dvh] flex flex-col overflow-hidden">
        {/* Masthead */}
        <div className="border-b-4 border-double border-[#1F1915] px-4 sm:px-5 pt-3.5 pb-3 flex items-start justify-between gap-3">
          <div className="flex-1 text-center min-w-0">
            <p className="font-typewriter text-[10px] uppercase tracking-[0.2em] sm:tracking-[0.26em] text-[#1F1915]/75">
              Vol. XCII · No. {edition.editionNumber} · 25 Cents · Final City Edition
            </p>
            <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-wide text-[#1F1915] mt-0.5">
              THE CHICAGO RECORD
            </h1>
            <p className="font-typewriter text-xs text-[#1F1915]/85 mt-1 border-t border-[#1F1915]/40 pt-1">
              {edition.dateLabel} — Independent Commercial & Civic Journal
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close newspaper"
            className="min-w-[44px] min-h-[44px] shrink-0 flex items-center justify-center border border-[#1F1915]/45 text-[#1F1915] hover:bg-[#1F1915]/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Archive Selector */}
        {world.newspapers.length > 1 && (
          <div className="px-4 sm:px-5 py-2 border-b border-[#1F1915]/25 bg-[#DCD3BF] flex items-center gap-2 overflow-x-auto">
            <span className="font-typewriter text-[10px] uppercase text-[#1F1915]/70 shrink-0">
              Archive:
            </span>
            {world.newspapers.map((ed, idx) => (
              <button
                key={ed.editionNumber}
                type="button"
                onClick={() => setSelectedIdx(idx)}
                className={`min-h-[44px] px-3 font-typewriter text-[11px] border whitespace-nowrap shrink-0 ${
                  idx === selectedIdx
                    ? 'bg-[#1F1915] text-[#E6DFCE] border-[#1F1915]'
                    : 'bg-transparent text-[#1F1915] border-[#1F1915]/35 hover:bg-[#1F1915]/10'
                }`}
              >
                Day {ed.day}
              </button>
            ))}
          </div>
        )}

        {/* Broadsheet Columns */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          <article className="border-b-2 border-[#1F1915]/40 pb-5">
            <span className="font-typewriter text-[10px] uppercase tracking-widest text-[#1F1915]/70">
              {edition.leadArticle.neighborhoodName} · {edition.leadArticle.category}
            </span>
            <h2 className="font-display text-2xl sm:text-3xl font-bold leading-tight text-[#1F1915] mt-1">
              {edition.leadArticle.headline}
            </h2>
            <p className="font-serif-body italic text-sm text-[#1F1915]/85 mt-1.5">
              {edition.leadArticle.subhead}
            </p>
            <p className="font-serif-body text-sm leading-relaxed text-[#1F1915] mt-3">
              {edition.leadArticle.body}
            </p>
          </article>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {edition.secondaryArticles.map((art) => (
              <article key={art.id} className="space-y-1.5">
                <span className="font-typewriter text-[10px] uppercase tracking-wider text-[#1F1915]/70">
                  {art.neighborhoodName}
                </span>
                <h3 className="font-display text-lg font-bold leading-snug text-[#1F1915]">
                  {art.headline}
                </h3>
                <p className="font-serif-body italic text-xs text-[#1F1915]/80">{art.subhead}</p>
                <p className="font-serif-body text-xs leading-relaxed text-[#1F1915]/90">
                  {art.body}
                </p>
              </article>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. ENVELOPE INBOX & "WHILE YOU WERE AWAY" RETURN SUMMARY MODAL
 * ========================================================================== */
export function InboxModal({
  world,
  onMarkAllRead,
  onDismissReturnSummary,
  onClose,
}: {
  world: WorldState;
  onMarkAllRead: () => void;
  onDismissReturnSummary: () => void;
  onClose: () => void;
}) {
  const ret = world.pendingReturnSummary;
  const tonightObligations = getUpcomingObligations(world);
  const openDecisions = (world.pendingDecisions ?? []).filter((d) => !d.resolved);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Correspondence and Dispatches"
      className="fixed inset-0 z-50 bg-black/75 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] px-3 sm:p-6 flex items-center justify-center"
    >
      <div className="w-full max-w-xl vintage-paper border border-[#877C69] shadow-[0_20px_50px_rgba(0,0,0,0.8)] max-h-[88dvh] flex flex-col overflow-hidden">
        <div className="border-b-2 border-[#261B16] px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-typewriter text-[10px] uppercase tracking-[0.2em] text-[#651D20]">
              Correspondence & Notices
            </p>
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#261B16]">
              Chicago Post & Dispatches
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close correspondence"
            className="min-w-[44px] min-h-[44px] shrink-0 flex items-center justify-center border border-[#261B16]/40 text-[#261B16] hover:bg-[#261B16]/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {ret && (
            <div className="bg-[#24140F] text-[#F2E3C5] border border-[#D2B47A]/65 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-base tracking-[0.14em] text-[#D2B47A]">
                  WHILE YOU WERE AWAY
                </span>
                <button
                  type="button"
                  onClick={onDismissReturnSummary}
                  className="min-h-[44px] px-2.5 font-typewriter text-[11px] underline text-[#D2B47A] hover:text-[#F2E3C5]"
                >
                  Dismiss
                </button>
              </div>
              <p className="font-typewriter text-xs text-[#E7D2AB]">
                {ret.elapsedDays} day(s), {ret.elapsedHours} hour(s) elapsed in Chicago.
              </p>
              <div className="grid grid-cols-2 gap-1.5 font-typewriter text-xs border-y border-[#B99254]/30 py-2">
                <span>Business net result:</span>
                <span className="text-right tabular-nums">{formatSignedCents(ret.businessProfitCents)}</span>
                <span>Business payroll paid:</span>
                <span className="text-right tabular-nums">-{formatCents(ret.payrollCents)}</span>
                <span>Rent, living & upkeep paid:</span>
                <span className="text-right tabular-nums">-{formatCents(ret.rentCents)}</span>
                <span>Family developments:</span>
                <span className="text-right tabular-nums">{ret.familyDevelopments}</span>
                <span className="text-[#D2B47A]">Due tonight ({tonightObligations.label}):</span>
                <span className="text-right tabular-nums text-[#D2B47A]">
                  -{formatCents(tonightObligations.totalCents)}
                </span>
              </div>
              {openDecisions.length > 0 && (
                <div className="text-[11px] font-typewriter text-[#F2E3C5] bg-[#651D20]/60 border border-[#D2B47A]/40 p-2.5">
                  <strong>Action Held Pending Your Return:</strong> {openDecisions[0].title} —{' '}
                  {openDecisions[0].summary}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="font-typewriter text-xs text-[#261B16]/75">
              {world.notifications.length} dispatches on file
            </span>
            <button
              type="button"
              onClick={onMarkAllRead}
              className="min-h-[44px] px-3 font-typewriter text-xs underline text-[#651D20] hover:text-[#421216]"
            >
              Mark all read
            </button>
          </div>

          <div className="space-y-3">
            {world.notifications.map((n) => (
              <div
                key={n.id}
                className={`p-3.5 border ${
                  n.urgent
                    ? 'bg-[#F2E3C5] border-[#8B211F]/65'
                    : 'bg-[#F2E3C5]/80 border-[#261B16]/25'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2 font-typewriter text-[10px] uppercase text-[#651D20]">
                  <span>{n.sender}</span>
                  <span>
                    Day {n.day} · {n.timeLabel}
                  </span>
                </div>
                <h3 className="font-display font-bold text-sm text-[#261B16] mt-0.5">{n.subject}</h3>
                <p className="font-serif-body text-xs text-[#261B16]/85 mt-1 leading-relaxed">
                  {n.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. SETTINGS, LOCAL PROFILE & SAVE MANAGEMENT MODAL (PRODUCTION — NO CHEATS)
 * ========================================================================== */
export function SettingsModal({
  world,
  muted,
  onToggleMute,
  onManualSave,
  onImportSave,
  onResetToTitle,
  onClearSave,
  onClose,
}: {
  world: WorldState | null;
  muted: boolean;
  onToggleMute: () => void;
  onManualSave: () => void;
  onImportSave: (json: string) => void;
  onResetToTitle: () => void;
  onClearSave: () => void;
  onClose: () => void;
}) {
  const [importText, setImportText] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const saveStatus = getSaveStatus();

  const handleDownloadBackup = () => {
    if (!world) return;
    const json = exportWorldJson(world);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `made-chicago-1986-day-${world.day}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg('Exported save snapshot JSON.');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings and Save Management"
      className="fixed inset-0 z-50 bg-black/75 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] px-3 sm:p-6 flex items-center justify-center"
    >
      <div className="w-full max-w-xl vintage-paper border border-[#877C69] shadow-[0_20px_50px_rgba(0,0,0,0.85)] max-h-[88dvh] flex flex-col overflow-hidden">
        <div className="border-b-2 border-[#261B16] px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-typewriter text-[10px] uppercase tracking-[0.2em] text-[#651D20]">
              MADE — {GAME_CONFIG.appVersionLabel}
            </p>
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#261B16]">
              Settings & Persistent Ledger
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-w-[44px] min-h-[44px] shrink-0 flex items-center justify-center border border-[#261B16]/40 text-[#261B16] hover:bg-[#261B16]/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5 font-typewriter text-xs text-[#261B16]">
          {statusMsg && (
            <div className="p-2.5 bg-[#414B2A]/15 border border-[#414B2A] text-[#414B2A]">
              {statusMsg}
            </div>
          )}

          {/* Honest Local Profile & Persistence Status */}
          <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-3.5 space-y-1.5">
            <span className="text-[10px] uppercase text-[#651D20] block">Storage & Profile Status</span>
            <p className="font-semibold">{saveStatus.cloudStatusLabel}</p>
            {world && (
              <p className="text-[11px] text-[#261B16]/75">
                World Seed: #{world.worldSeed} · Save Schema v{world.saveVersion} · Last Saved:{' '}
                {new Date(world.lastSavedEpochMs).toLocaleTimeString()}
              </p>
            )}
          </div>

          {/* Audio Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F2E3C5] border border-[#261B16]/30 p-3.5">
            <div className="min-w-0 flex-1">
              <span className="font-semibold block">Tactile Paper & Desk Audio</span>
              <span className="text-[11px] text-[#261B16]/75">
                Synthesized ledger turns, typewriter keys & cash chimes
              </span>
            </div>
            <button
              type="button"
              onClick={onToggleMute}
              className="min-h-[44px] px-4 bg-[#24140F] hover:bg-[#3A2118] text-[#F2E3C5] flex items-center gap-2 uppercase shrink-0"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              <span>{muted ? 'Unmute' : 'Mute'}</span>
            </button>
          </div>

          {/* Save Operations */}
          {world && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onManualSave();
                    setStatusMsg('World state saved locally with backup.');
                  }}
                  className="min-h-[44px] px-3 bg-[#414B2A] hover:bg-[#333C20] text-[#F2E3C5] uppercase flex items-center justify-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  <span>Save Now</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  className="min-h-[44px] px-3 bg-[#24140F] hover:bg-[#3A2118] text-[#F2E3C5] uppercase flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>Export Save JSON</span>
                </button>
              </div>

              <div className="space-y-1.5 pt-2">
                <label htmlFor="import-json" className="block text-[11px] uppercase text-[#261B16]/75">
                  Restore Save JSON Snapshot
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="import-json"
                    type="text"
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder="Paste exported MADE JSON..."
                    className="flex-1 min-h-[44px] px-3 bg-[#F2E3C5] border border-[#261B16]/40 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!importText.trim()) return;
                      onImportSave(importText);
                      setImportText('');
                    }}
                    className="min-h-[44px] px-4 bg-[#34505B] hover:bg-[#283E47] text-[#F2E3C5] uppercase flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Import</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Session Navigation */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[#261B16]/25">
            <button
              type="button"
              onClick={onResetToTitle}
              className="min-h-[44px] px-3.5 bg-[#E7D2AB] border border-[#261B16]/45 hover:bg-[#DFC495] uppercase"
            >
              Return to Title Screen
            </button>
            <button
              type="button"
              onClick={onClearSave}
              className="min-h-[44px] px-3.5 bg-[#8B211F] hover:bg-[#6E1816] text-[#F2E3C5] uppercase flex items-center justify-center gap-1.5"
            >
              <Trash2 className="w-4 h-4" />
              <span>Delete Local Save</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
