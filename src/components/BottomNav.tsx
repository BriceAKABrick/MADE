/**
 * Persistent 4-Tab Vintage Brass Bottom Navigation
 * CITY · LEDGER · PEOPLE · LIFE
 */

import React from 'react';
import { NavIconCity, NavIconLedger, NavIconLife, NavIconPeople } from './VintageArt';

export type MainTab = 'city' | 'ledger' | 'people' | 'life';

interface BottomNavProps {
  activeTab: MainTab;
  onSelectTab: (tab: MainTab) => void;
  isImprisoned: boolean;
}

export function BottomNav({ activeTab, onSelectTab, isImprisoned }: BottomNavProps) {
  const tabs: Array<{ id: MainTab; label: string }> = [
    { id: 'city', label: isImprisoned ? 'PRISON' : 'CITY' },
    { id: 'ledger', label: 'LEDGER' },
    { id: 'people', label: 'PEOPLE' },
    { id: 'life', label: 'LIFE' },
  ];

  return (
    <nav
      aria-label="Primary sections"
      className="shrink-0 vintage-leather border-t border-[#B99254]/50 z-30 pb-[env(safe-area-inset-bottom)]"
    >
      <div className="max-w-3xl mx-auto grid grid-cols-4">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative min-h-[54px] py-1.5 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active
                  ? 'bg-[#361614]/75 text-[#F2E3C5]'
                  : 'text-[#B99254]/80 hover:text-[#E7D2AB] hover:bg-[#24140F]/60'
              }`}
            >
              {tab.id === 'city' && <NavIconCity active={active} />}
              {tab.id === 'ledger' && <NavIconLedger active={active} />}
              {tab.id === 'people' && <NavIconPeople active={active} />}
              {tab.id === 'life' && <NavIconLife active={active} />}
              <span className="font-display text-[11px] tracking-[0.16em] font-semibold">
                {tab.label}
              </span>
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-3 right-3 h-[2.5px] bg-[#D2B47A]"
                />
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
