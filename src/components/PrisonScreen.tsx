/**
 * PLAYABLE PRISON SYSTEM — Cook County Penitentiary
 * Replaces the normal Chicago map while incarcerated. No skip button!
 * Requires completing daily prison routines while outside Chicago continues simulating.
 * Responsive portrait-friendly facility layout on mobile + horizontal blueprint on desktop.
 */

import React from 'react';
import { BookOpen, Dumbbell, Hammer, Phone, Scale, ShoppingBag, Utensils } from 'lucide-react';
import { formatCents } from '../core/money';
import type { PrisonState, WorldState } from '../core/types';
import { formatChicagoDate } from '../core/worldGen';

type PrisonAction =
  | 'workshop'
  | 'yard'
  | 'library'
  | 'cafeteria'
  | 'visitation'
  | 'commissary'
  | 'parole_hearing';

interface PrisonScreenProps {
  world: WorldState;
  onPrisonAction: (action: PrisonAction) => void;
}

const FACILITY_WINGS: Array<{
  id: PrisonState['activeArea'];
  label: string;
  shortNote: string;
  action: PrisonAction | null;
  svgRect: { x: number; y: number; w: number; h: number };
}> = [
  {
    id: 'cell_block',
    label: 'Cell Block B',
    shortNote: 'Bunks & Lock-In',
    action: null,
    svgRect: { x: 24, y: 22, w: 145, h: 62 },
  },
  {
    id: 'cafeteria',
    label: 'Cafeteria',
    shortNote: 'Meals & Rumors',
    action: 'cafeteria',
    svgRect: { x: 184, y: 22, w: 140, h: 62 },
  },
  {
    id: 'workshop',
    label: 'Metal Workshop',
    shortNote: 'Labor · +$14',
    action: 'workshop',
    svgRect: { x: 339, y: 22, w: 150, h: 62 },
  },
  {
    id: 'commissary',
    label: 'Commissary',
    shortNote: 'Supplies · -$8',
    action: 'commissary',
    svgRect: { x: 504, y: 22, w: 152, h: 62 },
  },
  {
    id: 'yard',
    label: 'Recreation Yard',
    shortNote: 'Endurance & Respect',
    action: 'yard',
    svgRect: { x: 24, y: 98, w: 220, h: 60 },
  },
  {
    id: 'library',
    label: 'Law Library',
    shortNote: 'Study & Old Dante',
    action: 'library',
    svgRect: { x: 260, y: 98, w: 190, h: 60 },
  },
  {
    id: 'visitation',
    label: 'Visitation & Parole',
    shortNote: 'Counsel & Calls',
    action: 'visitation',
    svgRect: { x: 466, y: 98, w: 190, h: 60 },
  },
];

export function PrisonScreen({ world, onPrisonAction }: PrisonScreenProps) {
  const p = world.prison;
  const daysLeft = Math.max(0, p.sentenceDays - p.daysServed);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto vintage-leather p-3 sm:p-6">
      <div className="max-w-4xl mx-auto vintage-paper border-2 border-[#261B16] shadow-[0_14px_40px_rgba(0,0,0,0.65)] p-4 sm:p-7 space-y-5 sm:space-y-6">
        {/* Facility Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b-2 border-[#261B16] pb-4">
          <div className="min-w-0">
            <p className="font-typewriter text-[11px] uppercase tracking-[0.18em] sm:tracking-[0.22em] text-[#8B211F]">
              Illinois Department of Corrections · {formatChicagoDate(world.day)}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#261B16] mt-0.5 break-words">
              {p.facilityName}
            </h1>
            <p className="font-typewriter text-xs text-[#261B16]/80 mt-1">
              Inmate: {world.player.firstName} {world.player.lastName} · Cell Block B
            </p>
          </div>
          <div className="font-typewriter text-left sm:text-right shrink-0">
            <span className="text-[10px] uppercase text-[#8B211F] block">Sentence Progress</span>
            <span className="text-lg sm:text-xl font-bold text-[#261B16] tabular-nums">
              Day {p.daysServed} of {p.sentenceDays} ({daysLeft} left)
            </span>
          </div>
        </div>

        {/* Facility Architectural Schematic — Portrait-Readable Wing Grid on Mobile + Wide Blueprint on Desktop */}
        <section
          aria-label="Cook County Penitentiary facility layout"
          data-testid="prison-facility-map"
          className="bg-[#211814] border-2 border-[#261B16] p-3 sm:p-3.5"
        >
          <div className="flex items-center justify-between gap-2 pb-2 mb-2.5 border-b border-[#B99254]/30 font-typewriter text-[10px] uppercase tracking-widest text-[#D2B47A]">
            <span>Facility Wing Blueprint</span>
            <span>
              Active:{' '}
              <strong className="text-[#F2E3C5]">
                {FACILITY_WINGS.find((w) => w.id === p.activeArea)?.label ?? 'Cell Block B'}
              </strong>
            </span>
          </div>

          {/* Portrait Mobile Blueprint Schematic (Guaranteed >= 12px legible text at 360px width) */}
          <div
            data-testid="prison-mobile-schematic"
            className="grid grid-cols-2 gap-2 sm:hidden border border-dashed border-[#B99254]/45 p-2 bg-[#1A120E]"
          >
            {FACILITY_WINGS.map((wing, idx) => {
              const active = p.activeArea === wing.id;
              const isFullSpan = idx === 0; // Cell Block B anchors top of blueprint
              const commonClass = `${isFullSpan ? 'col-span-2' : ''} min-h-[54px] px-2.5 py-2 border text-left transition-colors duration-150 flex flex-col justify-between ${
                active
                  ? 'bg-[#651D20] border-[#EAD29E] text-[#F2E3C5]'
                  : 'bg-[#2E221C] border-[#B99254]/45 text-[#E7D2AB]'
              }`;

              if (wing.action) {
                return (
                  <button
                    key={wing.id}
                    type="button"
                    onClick={() => onPrisonAction(wing.action!)}
                    aria-current={active ? 'location' : undefined}
                    className={`${commonClass} hover:border-[#D2B47A]`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-typewriter text-xs font-semibold uppercase tracking-wide leading-tight">
                        {wing.label}
                      </span>
                      {active && (
                        <span className="font-typewriter text-[10px] uppercase text-[#EAD29E] shrink-0">
                          Here
                        </span>
                      )}
                    </div>
                    <span className="font-typewriter text-[11px] opacity-85 leading-tight mt-0.5">
                      {wing.shortNote}
                    </span>
                  </button>
                );
              }

              return (
                <div key={wing.id} aria-current={active ? 'location' : undefined} className={commonClass}>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-typewriter text-xs font-semibold uppercase tracking-wide leading-tight">
                      {wing.label}
                    </span>
                    {active && (
                      <span className="font-typewriter text-[10px] uppercase text-[#EAD29E] shrink-0">
                        Here
                      </span>
                    )}
                  </div>
                  <span className="font-typewriter text-[11px] opacity-85 leading-tight mt-0.5">
                    {wing.shortNote}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Desktop / Tablet Wide Blueprint SVG */}
          <svg
            viewBox="0 0 680 180"
            className="hidden sm:block w-full h-auto"
            role="img"
            aria-label="Cook County Penitentiary horizontal facility blueprint"
          >
            <rect width="680" height="180" fill="#211814" />
            <rect
              x="8"
              y="8"
              width="664"
              height="164"
              fill="none"
              stroke="#B99254"
              strokeOpacity="0.45"
              strokeWidth="1.5"
              strokeDasharray="6 4"
            />
            {FACILITY_WINGS.map((wing) => {
              const active = p.activeArea === wing.id;
              const { x, y, w, h } = wing.svgRect;
              return (
                <g key={wing.id}>
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    fill={active ? '#651D20' : '#2E221C'}
                    stroke={active ? '#EAD29E' : '#B99254'}
                    strokeWidth={active ? '2' : '1'}
                    strokeOpacity={active ? '1' : '0.5'}
                  />
                  <text
                    x={x + w / 2}
                    y={y + h / 2 + 4}
                    textAnchor="middle"
                    fill={active ? '#F2E3C5' : '#D2B47A'}
                    style={{
                      fontFamily: '"IBM Plex Mono", monospace',
                      fontSize: '11px',
                      fontWeight: active ? 700 : 500,
                      letterSpacing: '0.08em',
                    }}
                  >
                    {wing.label.toUpperCase()}
                  </text>
                </g>
              );
            })}
          </svg>
        </section>

        {/* Institutional Status Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-typewriter text-xs">
          <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-3">
            <span className="text-[10px] uppercase text-[#261B16]/65 block">Daily Routines</span>
            <span className="text-base font-semibold text-[#261B16] tabular-nums">
              {p.routinesCompletedToday} / {p.requiredRoutinesPerDay}
            </span>
          </div>
          <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-3">
            <span className="text-[10px] uppercase text-[#261B16]/65 block">Commissary</span>
            <span className="text-base font-semibold text-[#414B2A] tabular-nums">
              {formatCents(p.commissaryCents)}
            </span>
          </div>
          <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-3">
            <span className="text-[10px] uppercase text-[#261B16]/65 block">Good Conduct</span>
            <span className="text-base font-semibold text-[#34505B] tabular-nums">
              {p.goodBehaviorScore}/100
            </span>
          </div>
          <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-3">
            <span className="text-[10px] uppercase text-[#261B16]/65 block">Inmate Respect</span>
            <span className="text-base font-semibold text-[#651D20] tabular-nums">
              {p.inmateRespect}/100
            </span>
          </div>
        </div>

        {/* Facility Log */}
        <div className="bg-[#F2E3C5] border border-[#261B16]/35 p-3.5 font-typewriter text-xs text-[#261B16] leading-relaxed">
          <strong>Block Log:</strong> {p.lastActivityNote}
        </div>

        {/* Playable Prison Routine Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => onPrisonAction('workshop')}
            className="min-h-[56px] p-3 bg-[#24140F] hover:bg-[#3A2118] text-[#F2E3C5] font-typewriter text-xs text-left flex items-center gap-3"
          >
            <Hammer className="w-5 h-5 text-[#D2B47A] shrink-0" />
            <div className="min-w-0">
              <span className="block font-semibold uppercase">Workshop Shift (+$14)</span>
              <span className="text-[11px] text-[#E7D2AB]/85">Builds discipline, conduct & commissary</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onPrisonAction('library')}
            className="min-h-[56px] p-3 bg-[#24140F] hover:bg-[#3A2118] text-[#F2E3C5] font-typewriter text-xs text-left flex items-center gap-3"
          >
            <BookOpen className="w-5 h-5 text-[#D2B47A] shrink-0" />
            <div className="min-w-0">
              <span className="block font-semibold uppercase">Law Library</span>
              <span className="text-[11px] text-[#E7D2AB]/85">Builds legal & accounting; meet Old Dante</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onPrisonAction('yard')}
            className="min-h-[56px] p-3 bg-[#24140F] hover:bg-[#3A2118] text-[#F2E3C5] font-typewriter text-xs text-left flex items-center gap-3"
          >
            <Dumbbell className="w-5 h-5 text-[#D2B47A] shrink-0" />
            <div className="min-w-0">
              <span className="block font-semibold uppercase">Recreation Yard</span>
              <span className="text-[11px] text-[#E7D2AB]/85">Builds endurance & inmate standing</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onPrisonAction('cafeteria')}
            className="min-h-[56px] p-3 bg-[#E7D2AB] hover:bg-[#DFC495] border border-[#261B16]/45 text-[#261B16] font-typewriter text-xs text-left flex items-center gap-3"
          >
            <Utensils className="w-5 h-5 text-[#651D20] shrink-0" />
            <div className="min-w-0">
              <span className="block font-semibold uppercase">Cafeteria Meal</span>
              <span className="text-[11px] text-[#261B16]/80">Recovers fatigue & gathers street rumors</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onPrisonAction('visitation')}
            className="min-h-[56px] p-3 bg-[#E7D2AB] hover:bg-[#DFC495] border border-[#261B16]/45 text-[#261B16] font-typewriter text-xs text-left flex items-center gap-3"
          >
            <Phone className="w-5 h-5 text-[#34505B] shrink-0" />
            <div className="min-w-0">
              <span className="block font-semibold uppercase">Visitation & Counsel Call</span>
              <span className="text-[11px] text-[#261B16]/80">Lowers stress & reviews outside matters</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onPrisonAction('commissary')}
            className="min-h-[56px] p-3 bg-[#E7D2AB] hover:bg-[#DFC495] border border-[#261B16]/45 text-[#261B16] font-typewriter text-xs text-left flex items-center gap-3"
          >
            <ShoppingBag className="w-5 h-5 text-[#414B2A] shrink-0" />
            <div className="min-w-0">
              <span className="block font-semibold uppercase">Buy Commissary (-$8)</span>
              <span className="text-[11px] text-[#261B16]/80">Restores health & calms stress</span>
            </div>
          </button>
        </div>

        {/* Parole Board Application */}
        <div className="border-t border-[#261B16]/25 pt-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <p className="font-typewriter text-xs text-[#261B16]/80">
            Completing {p.requiredRoutinesPerDay} routines advances 1 full day while Chicago continues outside.
          </p>
          <button
            type="button"
            onClick={() => onPrisonAction('parole_hearing')}
            className="min-h-[46px] px-5 bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider flex items-center justify-center gap-2 shrink-0"
          >
            <Scale className="w-4 h-4" />
            <span>Request Parole Hearing</span>
          </button>
        </div>
      </div>
    </div>
  );
}
