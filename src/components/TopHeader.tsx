/**
 * Persistent Top Header — Dark Leather + Brass-Bordered Status Strip
 * Displays MADE wordmark, CHICAGO • 1986, Cash, Rank, Day/Time, Newspaper, Envelope Inbox, and Settings.
 */

import React from 'react';
import { Newspaper, Settings } from 'lucide-react';
import { formatCents } from '../core/money';
import type { WorldState } from '../core/types';
import { formatClockTime } from '../core/worldGen';
import { EnvelopeIcon } from './VintageArt';

interface TopHeaderProps {
  world: WorldState;
  onTapStatus: () => void;
  onOpenNewspaper: () => void;
  onOpenInbox: () => void;
  onOpenSettings: () => void;
}

export function TopHeader({
  world,
  onTapStatus,
  onOpenNewspaper,
  onOpenInbox,
  onOpenSettings,
}: TopHeaderProps) {
  const unreadCount = world.notifications.filter((n) => !n.read).length;
  const orgShort = world.player.organizationId
    ? world.organizations[world.player.organizationId]?.shortName
    : null;
  const rankDisplay = orgShort ? `${world.player.rank} · ${orgShort}` : world.player.rank;

  return (
    <header className="shrink-0 vintage-leather border-b border-[#B99254]/45 pt-[max(0.45rem,env(safe-area-inset-top))] pb-2 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:px-5 z-30">
      <div className="max-w-7xl mx-auto flex flex-col gap-1.5">
        {/* Top Row: Utility Left (Newspaper) · Centered MADE / CHICAGO • 1986 · Utility Right (Envelope + Settings) */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div className="flex items-center justify-start">
            <button
              type="button"
              onClick={onOpenNewspaper}
              aria-label="Open The Chicago Record newspaper"
              className="min-h-[44px] min-w-[44px] px-2.5 flex items-center justify-center gap-1.5 text-[#D2B47A] hover:text-[#F2E3C5] border border-[#B99254]/35 hover:border-[#B99254]/75 bg-[#160D0A]/60 transition-colors duration-150"
            >
              <Newspaper className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline font-typewriter text-[11px] tracking-wider uppercase whitespace-nowrap">
                Record
              </span>
            </button>
          </div>

          <div className="flex flex-col items-center leading-none">
            <span className="font-display text-xl sm:text-2xl font-bold tracking-[0.22em] text-[#D2B47A] pl-[0.22em]">
              MADE
            </span>
            <span className="font-typewriter text-[10px] tracking-[0.24em] text-[#B99254]/90 mt-0.5">
              CHICAGO • 1986
            </span>
          </div>

          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={onOpenInbox}
              aria-label={`Open messages (${unreadCount} unread)`}
              className="relative min-h-[44px] min-w-[44px] px-2 flex items-center justify-center border border-[#B99254]/35 hover:border-[#B99254]/75 bg-[#160D0A]/60 transition-colors duration-150"
            >
              <EnvelopeIcon hasUnread={unreadCount > 0} />
              {unreadCount > 0 && (
                <span className="ml-1 font-typewriter text-[11px] font-semibold text-[#F2E3C5] tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open settings and save options"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#B99254] hover:text-[#F2E3C5] border border-[#B99254]/35 hover:border-[#B99254]/75 bg-[#160D0A]/60 transition-colors duration-150"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Thin Brass-Bordered Status Strip (Tappable for Character & Time Summary, readable on 360px+) */}
        <button
          type="button"
          onClick={onTapStatus}
          aria-label="Inspect character status and advance time"
          className="w-full min-h-[44px] px-2.5 sm:px-3 py-1.5 bg-[#160D0A]/85 border border-[#B99254]/55 hover:border-[#D2B47A] transition-colors duration-150 flex flex-wrap items-center justify-between gap-x-2.5 gap-y-0.5 text-left"
        >
          <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 min-w-0">
            <span className="font-typewriter text-xs sm:text-sm font-semibold text-[#F2E3C5] tabular-nums whitespace-nowrap">
              {formatCents(world.accounts.player_cash)}
            </span>
            <span className="text-[#B99254]/50" aria-hidden="true">|</span>
            <span
              className={`font-serif-body text-[11px] sm:text-xs leading-tight break-words ${
                world.prison.isImprisoned ? 'text-[#F2B8B5] font-semibold' : 'text-[#D2B47A]'
              }`}
            >
              {world.prison.isImprisoned ? 'INMATE · COOK COUNTY' : rankDisplay}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 font-typewriter text-[11px] sm:text-xs text-[#E7D2AB] tabular-nums ml-auto">
            <span>Day {world.day}</span>
            <span className="text-[#B99254]/60" aria-hidden="true">·</span>
            <span>{formatClockTime(world.hour, world.minute)}</span>
          </div>
        </button>
      </div>
    </header>
  );
}
