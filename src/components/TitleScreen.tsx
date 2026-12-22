/**
 * Title Screen — Dark Leather & 1986 Chicago Dusk Office Vignette
 * Supports Enter/Space start handshake and clean desktop + portrait framing.
 */

import React, { useEffect } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { GAME_CONFIG, GENERATED_ASSETS } from '../core/config';
import { formatCents } from '../core/money';
import type { SaveCoordinatorStatus } from '../core/saveCoordinator';
import type { WorldState } from '../core/types';
import { MadeLogoSvg } from './VintageArt';

interface TitleScreenProps {
  savedWorld: WorldState | null;
  saveStatus: SaveCoordinatorStatus;
  isLoadingSave: boolean;
  muted: boolean;
  onToggleMute: () => void;
  onNewLife: () => void;
  onContinue: () => void;
  onOpenSettings: () => void;
}

export function TitleScreen({
  savedWorld,
  saveStatus,
  isLoadingSave,
  muted,
  onToggleMute,
  onNewLife,
  onContinue,
  onOpenSettings,
}: TitleScreenProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isLoadingSave) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (savedWorld) {
          onContinue();
        } else {
          onNewLife();
        }
      } else if (e.key.toLowerCase() === 'm') {
        onToggleMute();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [savedWorld, isLoadingSave, onContinue, onNewLife, onToggleMute]);

  const showRecoveryNotice =
    saveStatus.phase === 'corrupted' ||
    saveStatus.phase === 'unsupported_version' ||
    saveStatus.phase === 'unavailable' ||
    saveStatus.recoveredFromBackup;

  return (
    <main className="relative min-h-[100dvh] w-full overflow-x-hidden overflow-y-auto bg-[#160D0A] text-[#E7D2AB] flex flex-col justify-between">
      {/* Atmospheric 1986 Chicago Dusk Key Art Backdrop */}
      <div className="absolute inset-0">
        <img
          src={GENERATED_ASSETS.titleBackdrop}
          alt="Rain-streaked 1986 Chicago downtown office window overlooking elevated train tracks at dusk"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-right opacity-80"
        />
        {/* Measured scrim keeping the left/center negative space legible and rich dark-leather toned */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(95deg, rgba(22,13,10,0.94) 0%, rgba(36,20,15,0.82) 44%, rgba(22,13,10,0.42) 100%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(22,13,10,0.65) 0%, rgba(22,13,10,0.08) 45%, rgba(22,13,10,0.9) 100%)',
          }}
        />
      </div>

      {/* Subtle Top Utility Row (Audio Mute Only) */}
      <div className="relative z-10 flex items-center justify-end px-5 sm:px-6 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          className="min-w-[44px] min-h-[44px] px-3 flex items-center justify-center gap-2 border border-[#B99254]/40 bg-[#160D0A]/75 text-[#D2B47A] hover:border-[#D2B47A] hover:text-[#F2E3C5] transition-colors text-xs font-typewriter"
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          <span>{muted ? 'Muted' : 'Audio'}</span>
        </button>
      </div>

      {/* Focal Brand Lockup & Primary Actions anchored in the left/center dark negative space */}
      <section className="relative z-10 w-full max-w-6xl mx-auto px-6 sm:px-10 py-8 flex-1 flex items-center">
        <div className="w-full max-w-md">
          <div className="mb-8 flex flex-col items-start">
            <MadeLogoSvg size="lg" />
            <p className="mt-2.5 pl-1 font-display tracking-[0.28em] text-sm sm:text-base text-[#D2B47A]">
              CHICAGO, ILLINOIS · 1986
            </p>
            <div className="mt-4 w-24 h-px bg-[#B99254]/55" />
            <p className="mt-4 text-sm leading-relaxed text-[#E7D2AB]/85 max-w-sm">
              A persistent underworld economy and life simulation. Every dollar is accounted for, every promise is remembered.
            </p>
          </div>

          {showRecoveryNotice && saveStatus.errorMessage && (
            <div
              data-testid="title-recovery-notice"
              className="mb-4 max-w-sm p-3 bg-[#3E1316]/90 border border-[#D2B47A]/60 text-xs font-typewriter text-[#F2E3C5] leading-snug space-y-2"
            >
              <p>{saveStatus.errorMessage}</p>
              <button
                type="button"
                onClick={onOpenSettings}
                className="min-h-[44px] px-3 bg-[#24140F] border border-[#D2B47A]/60 text-[#D2B47A] uppercase text-[11px]"
              >
                Open Save Recovery Options
              </button>
            </div>
          )}

          <div className="flex flex-col gap-3 max-w-xs">
            {isLoadingSave ? (
              <div className="w-full min-h-[52px] px-6 py-3 bg-[#24140F]/85 border border-[#B99254]/45 text-[#D2B47A] font-typewriter text-xs flex items-center">
                Checking local Chicago ledger…
              </div>
            ) : (
              savedWorld && (
                <button
                  type="button"
                  data-start="true"
                  onClick={onContinue}
                  className="w-full min-h-[52px] px-6 py-3 bg-[#651D20] hover:bg-[#7A2428] border border-[#D2B47A]/75 text-[#F2E3C5] font-display tracking-[0.18em] text-base transition-colors text-left flex items-center justify-between shadow-[0_6px_18px_rgba(0,0,0,0.45)]"
                >
                  <span>CONTINUE</span>
                  <span className="font-typewriter text-xs text-[#E7D2AB]/90 tabular-nums">
                    Day {savedWorld.day} · {formatCents(savedWorld.accounts.player_cash)}
                  </span>
                </button>
              )
            )}

            <button
              type="button"
              disabled={isLoadingSave}
              data-start={!isLoadingSave && !savedWorld ? 'true' : undefined}
              onClick={onNewLife}
              className={`w-full min-h-[52px] px-6 py-3 font-display tracking-[0.18em] text-base transition-colors text-left flex items-center justify-between disabled:opacity-60 ${
                savedWorld
                  ? 'bg-[#24140F]/90 hover:bg-[#311B14] border border-[#B99254]/55 text-[#E7D2AB]'
                  : 'bg-[#651D20] hover:bg-[#7A2428] border border-[#D2B47A]/75 text-[#F2E3C5] shadow-[0_6px_18px_rgba(0,0,0,0.45)]'
              }`}
            >
              <span>NEW LIFE</span>
              <span className="font-typewriter text-xs text-[#D2B47A]/80">1986 Dossier</span>
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className="w-full min-h-[48px] px-6 py-2.5 bg-[#160D0A]/80 hover:bg-[#24140F] border border-[#B99254]/35 text-[#D2B47A] hover:text-[#F2E3C5] font-display tracking-[0.16em] text-sm transition-colors text-left"
            >
              SETTINGS
            </button>
          </div>
        </div>
      </section>

      {/* Single flat, borderless control hint in bottom safe margin */}
      <footer className="relative z-10 px-5 sm:px-6 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))] flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs font-typewriter text-[#D2B47A]/80">
        <span className="hidden sm:inline">
          Enter / Space Start · M Mute · Click Properties &amp; Dossiers to Act
        </span>
        <span className="sm:hidden">
          Tap Properties &amp; Dossiers to Act · Pinch Map to Zoom
        </span>
        <span>{GAME_CONFIG.appVersionLabel} · Local Profile</span>
      </footer>
    </main>
  );
}
