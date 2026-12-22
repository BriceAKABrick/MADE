/**
 * LIFE SCREEN — Vintage Personal File Dossier
 * Character identity, health/fatigue/stress with text labels, 12 diminishing-returns skills,
 * employment, housing lease adjustments (recovery), buy/sell possessions, pending eviction notices,
 * legal record, and persistent Chicago legacy.
 */

import React, { useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  ClipboardCheck,
  Clock,
  FileWarning,
  GraduationCap,
  History,
  Home,
  Moon,
  ShoppingBag,
} from 'lucide-react';
import { BACKGROUNDS, HOUSING_TIERS, POSSESSIONS_CATALOG, SKILL_LABELS } from '../core/config';
import { formatCents, getUpcomingObligations } from '../core/money';
import type { HousingTierId, SkillKey, WorldState } from '../core/types';
import { formatChicagoDate, formatClockTime } from '../core/worldGen';
import { VintagePortrait } from './VintageArt';

interface LifeScreenProps {
  world: WorldState;
  onWorkShift: () => void;
  onRestAtHome: () => void;
  onAdvanceDay: () => void;
  onTrainSkill: (skill: 'accounting' | 'negotiation' | 'legal' | 'endurance' | 'observation') => void;
  onBuyPossession: (catalogId: string) => void;
  onSellPossession: (possessionId: string) => void;
  onChangeHousingTier: (tierId: HousingTierId) => void;
  onPostBail: (caseId: string) => void;
  onCompleteContract: (contractId: string) => void;
  onStartSuccession: () => void;
}

function statusWord(value: number, invert = false): string {
  const eff = invert ? 100 - value : value;
  if (eff >= 75) return 'Strong';
  if (eff >= 45) return 'Steady';
  if (eff >= 25) return 'Strained';
  return 'Critical';
}

export function LifeScreen({
  world,
  onWorkShift,
  onRestAtHome,
  onAdvanceDay,
  onTrainSkill,
  onBuyPossession,
  onSellPossession,
  onChangeHousingTier,
  onPostBail,
  onCompleteContract,
  onStartSuccession,
}: LifeScreenProps) {
  const [showCatalog, setShowCatalog] = useState(false);
  const [confirmRetire, setConfirmRetire] = useState(false);
  const { player } = world;
  const bg = BACKGROUNDS[player.backgroundId];
  const org = player.organizationId ? world.organizations[player.organizationId] : null;
  const empProp = player.employment ? world.properties[player.employment.propertyId] : null;
  const attorney = player.activeAttorneyNpcId ? world.npcs[player.activeAttorneyNpcId] : null;
  const activeContracts = (world.contracts ?? []).filter((c) => c.status === 'active');
  const openDecisions = (world.pendingDecisions ?? []).filter((d) => !d.resolved);
  const obligations = getUpcomingObligations(world);
  const currentTier = HOUSING_TIERS[player.housingTier ?? 'walkup_apartment'];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto vintage-leather p-3 sm:p-5">
      <div className="max-w-5xl mx-auto vintage-paper border border-[#877C69] shadow-[0_12px_36px_rgba(0,0,0,0.55)] p-5 sm:p-7 space-y-6">
        {/* Urgent Pending Decisions / Eviction Notice Banner */}
        {openDecisions.length > 0 && (
          <div className="bg-[#421216] text-[#F2E3C5] border-2 border-[#D2B47A] p-4 space-y-1.5 font-typewriter text-xs">
            <div className="flex items-center gap-2 text-[#D2B47A] font-semibold uppercase tracking-wider">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Pending Notice Requiring Action ({openDecisions.length})</span>
            </div>
            {openDecisions.map((dec) => (
              <div key={dec.id} className="pt-1 border-t border-[#D2B47A]/25">
                <strong className="block">{dec.title} (Deadline Day {dec.deadlineDay})</strong>
                <p className="text-[#E7D2AB] mt-0.5">{dec.summary}</p>
              </div>
            ))}
          </div>
        )}

        {/* Top Personal File Header */}
        <div className="flex flex-col sm:flex-row items-start gap-5 border-b-2 border-[#261B16] pb-5">
          <VintagePortrait
            portraitKey={player.portraitId}
            name={`${player.firstName} ${player.lastName}`}
            size="lg"
          />
          <div className="flex-1 min-w-0 space-y-1.5">
            <p className="font-typewriter text-[11px] uppercase tracking-[0.2em] text-[#651D20]">
              Personal Record · {formatChicagoDate(world.day)} · {formatClockTime(world.hour, world.minute)}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#261B16]">
              {player.firstName} {player.lastName}
              {player.nickname ? ` "${player.nickname}"` : ''}
            </h1>
            <p className="font-serif-body text-xs text-[#261B16]/85">
              Age {player.age} (Born {player.birthYear}) · {bg.title} · Residence:{' '}
              {world.neighborhoods[player.homeNeighborhoodId]?.name} ({currentTier.name})
            </p>
            <div className="pt-1 flex flex-wrap gap-x-4 gap-y-1 font-typewriter text-xs text-[#261B16]">
              <span>
                Status: <strong className="text-[#651D20]">{org ? `${player.rank}, ${org.name}` : player.rank}</strong>
              </span>
              <span>Due Tonight: <strong className="text-[#8B211F] tabular-nums">{formatCents(obligations.totalCents)}</strong></span>
              <span>Strength: {player.strengthTrait}</span>
            </div>
          </div>
        </div>

        {/* Daily Life Actions Strip */}
        {!world.prison.isImprisoned && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={onWorkShift}
              disabled={!player.employment}
              className="min-h-[50px] px-4 py-2.5 bg-[#414B2A] hover:bg-[#333C20] disabled:opacity-45 text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider flex items-center justify-center gap-2"
            >
              <Briefcase className="w-4 h-4 shrink-0" />
              <span>
                {player.employment
                  ? `Work Shift (${formatCents(player.employment.shiftWageCents)})`
                  : 'No Job (Apply on Map)'}
              </span>
            </button>
            <button
              type="button"
              onClick={onRestAtHome}
              className="min-h-[50px] px-4 py-2.5 bg-[#24140F] hover:bg-[#3A2118] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider flex items-center justify-center gap-2"
            >
              <Moon className="w-4 h-4 shrink-0 text-[#D2B47A]" />
              <span>Rest 8 Hours at Home</span>
            </button>
            <button
              type="button"
              onClick={onAdvanceDay}
              className="min-h-[50px] px-4 py-2.5 bg-[#E7D2AB] hover:bg-[#DFC495] border border-[#261B16]/45 text-[#261B16] font-typewriter text-xs uppercase tracking-wider flex items-center justify-center gap-2"
            >
              <Clock className="w-4 h-4 shrink-0 text-[#651D20]" />
              <span>Advance to Next Morning</span>
            </button>
          </div>
        )}

        {/* Condition & Standing Meters */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-typewriter text-xs">
          {[
            { label: 'Health', val: player.health, status: statusWord(player.health), tone: 'text-[#414B2A]' },
            { label: 'Fatigue', val: player.fatigue, status: statusWord(player.fatigue, true), tone: player.fatigue > 70 ? 'text-[#8B211F]' : 'text-[#261B16]' },
            { label: 'Stress', val: player.stress, status: statusWord(player.stress, true), tone: player.stress > 70 ? 'text-[#8B211F]' : 'text-[#261B16]' },
            { label: 'Public Rep', val: player.publicReputation, status: 'Civic', tone: 'text-[#34505B]' },
            { label: 'Street Rep', val: player.streetReputation, status: 'Underworld', tone: 'text-[#651D20]' },
            { label: 'Police Heat', val: player.heat, status: player.heat >= 25 ? 'Watched' : 'Quiet', tone: player.heat >= 25 ? 'text-[#8B211F]' : 'text-[#414B2A]' },
          ].map((m) => (
            <div key={m.label} className="bg-[#F2E3C5] border border-[#261B16]/30 p-3">
              <span className="text-[10px] uppercase text-[#261B16]/65 block">{m.label}</span>
              <span className={`text-base font-semibold tabular-nums block mt-0.5 ${m.tone}`}>
                {m.val}/100
              </span>
              <span className="text-[10px] text-[#261B16]/75">{m.status}</span>
            </div>
          ))}
        </div>

        {/* Skills Grid + Self-Study Training */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#261B16]/25 pb-2">
            <h2 className="font-display text-lg font-bold text-[#261B16] flex items-center gap-2">
              <GraduationCap className="w-5 h-5 text-[#651D20]" />
              Experience-Based Skills
            </h2>
            <span className="font-typewriter text-[11px] text-[#261B16]/70">
              Diminishing returns apply to repeated daily practice.
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(Object.keys(SKILL_LABELS) as SkillKey[]).map((key) => {
              const info = SKILL_LABELS[key];
              const prog = player.skills[key];
              const trainable =
                key === 'accounting' ||
                key === 'negotiation' ||
                key === 'legal' ||
                key === 'endurance' ||
                key === 'observation';

              return (
                <div
                  key={key}
                  className="bg-[#F2E3C5] border border-[#261B16]/25 p-3 flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-serif-body text-xs font-bold text-[#261B16]">
                        {info.label}
                      </span>
                      <span className="font-typewriter text-xs font-semibold text-[#651D20] tabular-nums">
                        {Math.floor(prog.value)} / 100
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-[#261B16]/15 mt-1.5">
                      <div
                        className="h-full bg-[#651D20]"
                        style={{ width: `${Math.min(100, prog.value)}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-[#261B16]/75 mt-1.5 leading-snug">
                      {info.description}
                    </p>
                  </div>

                  {trainable && !world.prison.isImprisoned && (
                    <button
                      type="button"
                      onClick={() => onTrainSkill(key)}
                      className="min-h-[44px] px-3 bg-[#E7D2AB] hover:bg-[#DFC495] border border-[#261B16]/40 font-typewriter text-[11px] uppercase tracking-wider text-[#261B16]"
                    >
                      Practice (2h · +12 Fatigue)
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Employment, Housing Lease, Possessions & Legal Dossier */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Employment, Housing & Possessions */}
          <div className="space-y-4">
            <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-4 space-y-3">
              <h3 className="font-display text-base font-bold text-[#261B16] flex items-center gap-2">
                <Home className="w-4 h-4 text-[#651D20]" />
                Employment, Housing Lease & Living Costs
              </h3>
              <div className="font-typewriter text-xs space-y-1 text-[#261B16]/90">
                <p>
                  Position:{' '}
                  <strong>
                    {player.employment
                      ? `${player.employment.title} at ${empProp?.name ?? 'Chicago'}`
                      : 'Unemployed / Independent'}
                  </strong>
                </p>
                {player.employment && (
                  <p>
                    Base Shift Wage: {formatCents(player.employment.shiftWageCents)} · Shifts Logged:{' '}
                    {player.employment.shiftsCompleted}
                  </p>
                )}
                <p>
                  Living Quarters: <strong>{currentTier.name}</strong> ({formatCents(player.dailyRentCents)}/day rent)
                </p>
                <p>
                  Total Due Tonight: <strong className="text-[#8B211F]">{formatCents(obligations.totalCents)}</strong>{' '}
                  <span className="text-[10px] text-[#261B16]/70">({obligations.label})</span>
                </p>
                <p>
                  Defense Counsel:{' '}
                  <strong>
                    {attorney ? `${attorney.firstName} ${attorney.lastName}, Esq.` : 'None Retained'}
                  </strong>
                </p>
              </div>

              {!world.prison.isImprisoned && (
                <div className="border-t border-[#261B16]/20 pt-2.5 space-y-1.5">
                  <span className="font-typewriter text-[10px] uppercase tracking-wider text-[#651D20] block">
                    Adjust Living Quarters (Downsize to Cut Daily Burn or Upgrade)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    {(['boarding_room', 'walkup_apartment', 'comfortable_flat'] as HousingTierId[]).map(
                      (tierId) => {
                        const tier = HOUSING_TIERS[tierId];
                        const isCurrent = (player.housingTier ?? 'walkup_apartment') === tierId;
                        const hoodRent = world.neighborhoods[player.homeNeighborhoodId]?.rentLevelCents ?? 4600;
                        const rentPreview =
                          tier.fixedDailyRentCents ?? hoodRent + tier.rentOffsetCents;
                        return (
                          <button
                            key={tierId}
                            type="button"
                            disabled={isCurrent}
                            onClick={() => onChangeHousingTier(tierId)}
                            className={`min-h-[46px] px-2.5 py-2 font-typewriter text-[10px] uppercase border text-left ${
                              isCurrent
                                ? 'bg-[#414B2A] text-[#F2E3C5] border-[#414B2A]'
                                : 'bg-[#E7D2AB] hover:bg-[#DFC495] text-[#261B16] border-[#261B16]/35'
                            }`}
                          >
                            <span className="block font-semibold leading-tight">{tier.name}</span>
                            <span className="block opacity-85 mt-0.5">{formatCents(rentPreview)}/day</span>
                          </button>
                        );
                      }
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-[#261B16] flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-[#651D20]" />
                  Personal Possessions & Vehicles
                </h3>
                {!world.prison.isImprisoned && (
                  <button
                    type="button"
                    onClick={() => setShowCatalog((v) => !v)}
                    className="min-h-[44px] px-3 bg-[#24140F] hover:bg-[#3A2118] text-[#D2B47A] font-typewriter text-[11px] uppercase tracking-wider shrink-0"
                  >
                    {showCatalog ? 'Hide Dealers' : 'Chicago Dealers'}
                  </button>
                )}
              </div>

              <div className="divide-y divide-[#261B16]/15 font-typewriter text-xs">
                {player.possessions.length === 0 ? (
                  <p className="text-[#261B16]/70 italic py-1">
                    No vehicles or personal assets acquired yet.
                  </p>
                ) : (
                  player.possessions.map((item) => {
                    const resaleCents = Math.round(item.purchaseValueCents * 0.65);
                    return (
                      <div key={item.id} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-serif-body font-bold text-[#261B16] block">{item.name}</span>
                          <span className="text-[11px] text-[#261B16]/75 block">
                            {item.storageBonusUnits > 0 ? `+${item.storageBonusUnits} storage · ` : ''}
                            Upkeep {formatCents(item.dailyUpkeepCents)}/day
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="tabular-nums text-[#261B16]">
                            {formatCents(item.purchaseValueCents)}
                          </span>
                          {!world.prison.isImprisoned && (
                            <button
                              type="button"
                              onClick={() => onSellPossession(item.id)}
                              className="min-h-[44px] px-3 bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] text-[11px] uppercase"
                            >
                              Sell ({formatCents(resaleCents)})
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {showCatalog && !world.prison.isImprisoned && (
                <div className="border-t border-[#261B16]/25 pt-3 space-y-2">
                  <p className="font-typewriter text-[10px] uppercase tracking-wider text-[#651D20]">
                    1986 Chicago Dealers & Tailors (Uses Cash + Bank)
                  </p>
                  {POSSESSIONS_CATALOG.map((cat) => {
                    const owned = player.possessions.some((p) => p.id === cat.id);
                    const canAfford =
                      world.accounts.player_cash + world.accounts.player_bank >=
                      cat.purchaseValueCents;
                    return (
                      <div
                        key={cat.id}
                        className="border border-[#261B16]/25 bg-[#E7D2AB]/75 p-2.5 flex items-center justify-between gap-3 font-typewriter text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-serif-body font-bold text-[#261B16] block">
                            {cat.name}
                          </span>
                          <span className="text-[10px] text-[#261B16]/75 block">
                            {cat.storageBonusUnits > 0 ? `+${cat.storageBonusUnits} storage · ` : ''}
                            Upkeep {formatCents(cat.dailyUpkeepCents)}/day · +{cat.statusBonus} standing
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={owned || !canAfford}
                          onClick={() => onBuyPossession(cat.id)}
                          className="min-h-[44px] px-3 bg-[#414B2A] hover:bg-[#333C20] disabled:opacity-45 text-[#F2E3C5] text-[11px] uppercase tracking-wider shrink-0"
                        >
                          {owned ? 'Owned' : `Buy ${formatCents(cat.purchaseValueCents)}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Active Commitments & Contracts */}
            <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-4 space-y-2.5">
              <h3 className="font-display text-base font-bold text-[#261B16] flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-[#651D20]" />
                Active Commitments & Contracts ({activeContracts.length})
              </h3>
              {activeContracts.length === 0 ? (
                <p className="font-typewriter text-xs text-[#261B16]/70">
                  No open promises or contracts. Visit contacts in People to take neighborhood assignments.
                </p>
              ) : (
                <div className="space-y-2.5 font-typewriter text-xs">
                  {activeContracts.map((ctr) => (
                    <div key={ctr.id} className="border border-[#261B16]/30 bg-[#E7D2AB]/75 p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-serif-body font-bold text-[#261B16] block">
                            {ctr.title}
                          </span>
                          <span className="text-[10px] text-[#651D20]">
                            For {ctr.issuerName} · Due Day {ctr.dueDay}
                          </span>
                        </div>
                        <span className="font-semibold text-[#414B2A] tabular-nums shrink-0">
                          {formatCents(ctr.rewardCents)}
                        </span>
                      </div>
                      {!world.prison.isImprisoned && (
                        <button
                          type="button"
                          onClick={() => onCompleteContract(ctr.id)}
                          className="w-full min-h-[44px] bg-[#414B2A] hover:bg-[#333C20] text-[#F2E3C5] text-[11px] uppercase tracking-wider"
                        >
                          Deliver & Collect ({formatCents(ctr.rewardCents)})
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Police Record, Personal Milestones & Persistent World Legacy */}
          <div className="space-y-4">
            <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-4 space-y-2">
              <h3 className="font-display text-base font-bold text-[#261B16] flex items-center gap-2">
                <FileWarning className="w-4 h-4 text-[#8B211F]" />
                Cook County Legal Record ({world.policeCases.length})
              </h3>
              {world.policeCases.length === 0 ? (
                <p className="font-typewriter text-xs text-[#414B2A]">
                  Clean record. No open CPD investigations or Cook County warrants.
                </p>
              ) : (
                <div className="space-y-2.5 font-typewriter text-xs">
                  {world.policeCases.map((pc) => (
                    <div key={pc.id} className="border border-[#8B211F]/40 bg-[#E7D2AB]/80 p-3 space-y-2">
                      <div className="flex justify-between font-semibold text-[#8B211F]">
                        <span>{pc.caseNumber}</span>
                        <span className="uppercase">{pc.status.replace(/_/g, ' ')}</span>
                      </div>
                      <p className="text-[#261B16]">{pc.incidentTitle}</p>
                      <p className="text-[11px] text-[#261B16]/75">
                        Lead: {pc.assignedDetectiveName} · Evidence: {pc.evidenceStrength}/100
                        {pc.trialDay ? ` · Court Day ${pc.trialDay}` : ''}
                      </p>
                      {(pc.status === 'warrant_issued' || pc.status === 'arrested_awaiting_trial') &&
                        !world.prison.isImprisoned && (
                          <div className="pt-1">
                            {pc.bailPaid ? (
                              <span className="text-[11px] font-semibold text-[#414B2A]">
                                Appearance Bail Posted ({formatCents(pc.bailCents)})
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onPostBail(pc.id)}
                                className="min-h-[44px] px-3.5 bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] text-[11px] uppercase tracking-wider"
                              >
                                Post Bail Bond ({formatCents(pc.bailCents)})
                              </button>
                            )}
                          </div>
                        )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-4 space-y-2">
              <h3 className="font-display text-base font-bold text-[#261B16]">
                Life Milestones
              </h3>
              <div className="space-y-2 font-typewriter text-xs">
                {player.milestones.slice(0, 8).map((m, idx) => (
                  <div key={idx} className="border-b border-[#261B16]/15 pb-1.5">
                    <span className="text-[#651D20] font-semibold">Day {m.day} — {m.title}</span>
                    <p className="text-[#261B16]/80 mt-0.5">{m.detail}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Persistent Chicago Hall of Records & Retirement Succession */}
            <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-4 space-y-3">
              <h3 className="font-display text-base font-bold text-[#261B16] flex items-center gap-2">
                <History className="w-4 h-4 text-[#651D20]" />
                Persistent Chicago Legacy ({world.archivedCharacters.length} Archived)
              </h3>
              {world.archivedCharacters.length > 0 && (
                <div className="space-y-1.5 font-typewriter text-xs border-b border-[#261B16]/20 pb-2.5">
                  {world.archivedCharacters.slice(0, 5).map((arc, idx) => (
                    <div key={idx} className="flex items-baseline justify-between gap-2">
                      <span>
                        <strong>{arc.name}</strong> ({arc.finalRank}, {arc.daysLived}d)
                      </span>
                      <span className="tabular-nums text-[#414B2A]">
                        {formatCents(arc.finalNetWorthCents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <p className="text-xs text-[#261B16]/80">
                Retiring archives {player.firstName} to the Hall of Records and begins a new civilian inside this exact ongoing Chicago without resetting families, markets, or history.
              </p>
              {!confirmRetire ? (
                <button
                  type="button"
                  onClick={() => setConfirmRetire(true)}
                  className="min-h-[44px] px-3.5 bg-[#E7D2AB] hover:bg-[#DFC495] border border-[#261B16]/45 text-[#261B16] font-typewriter text-[11px] uppercase tracking-wider"
                >
                  Retire & Begin Successor in This World
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmRetire(false);
                      onStartSuccession();
                    }}
                    className="min-h-[44px] px-3.5 bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] font-typewriter text-[11px] uppercase tracking-wider"
                  >
                    Confirm Retirement
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRetire(false)}
                    className="min-h-[44px] px-3.5 bg-[#E7D2AB] border border-[#261B16]/40 font-typewriter text-[11px] uppercase"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
