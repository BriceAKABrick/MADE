/**
 * PEOPLE SCREEN — Contact Book, Dossier Folders, Family Directory & Negotiation Desk
 * Never exposes hidden personality numbers; displays descriptive relationship labels,
 * remembered interactions, contextual actions, and reusable negotiation dialogue.
 */

import React, { useMemo, useState } from 'react';
import { ClipboardCheck, Handshake, MessageSquare, Scale, Shield, Users } from 'lucide-react';
import { getAvailableContractForNpc } from '../core/contracts';
import { formatCents, getUpcomingObligations } from '../core/money';
import { canAccessNPC, getPromotionProgress, getRelationshipLabel } from '../core/npcEngine';
import { getObservableNpcSummary } from '../core/npcIntelligence';
import type { NegotiationSession, NPC, WorldState } from '../core/types';
import { VintagePortrait } from './VintageArt';

type PeopleFilter = 'contacts' | 'families' | 'law' | 'all';

interface PeopleScreenProps {
  world: WorldState;
  selectedNpcId: string | null;
  activeNegotiation: NegotiationSession | null;
  lastDialogueNote: string | null;
  onSelectNpc: (npcId: string | null) => void;
  onConverse: (npcId: string) => void;
  onStartCreditNegotiation: (npcId: string) => void;
  onStartDebtExtension: (npcId: string) => void;
  onStartTradeNegotiation: (npcId: string) => void;
  onAcceptContract: (npcId: string) => void;
  onCompleteContract: (contractId: string) => void;
  onRequestFamilyAdvancement: (npcId: string) => void;
  onRetainLawyer: (npcId: string) => void;
  onNegotiationAction: (
    action: 'accept' | 'counter' | 'request_credit' | 'walk_away',
    proposedUnitCents?: number
  ) => void;
  onCloseNegotiation: () => void;
}

export function PeopleScreen({
  world,
  selectedNpcId,
  activeNegotiation,
  lastDialogueNote,
  onSelectNpc,
  onConverse,
  onStartCreditNegotiation,
  onStartDebtExtension,
  onStartTradeNegotiation,
  onAcceptContract,
  onCompleteContract,
  onRequestFamilyAdvancement,
  onRetainLawyer,
  onNegotiationAction,
  onCloseNegotiation,
}: PeopleScreenProps) {
  const [filter, setFilter] = useState<PeopleFilter>('contacts');
  const [counterInputDollars, setCounterInputDollars] = useState<string>('');

  const filteredNpcs = useMemo(() => {
    const all = Object.values(world.npcs).filter((n) => n.status !== 'deceased');
    if (filter === 'contacts') {
      return all.filter((n) => n.knownByPlayer || n.relationshipToPlayer.familiarity > 0);
    }
    if (filter === 'families') {
      return all.filter((n) => Boolean(n.organizationId));
    }
    if (filter === 'law') {
      return all.filter(
        (n) =>
          n.roleCategory === 'lawyer' ||
          n.roleCategory === 'detective' ||
          n.roleCategory === 'federal_agent' ||
          n.roleCategory === 'judge'
      );
    }
    return all;
  }, [world.npcs, filter]);

  const selectedNpc: NPC | null = selectedNpcId
    ? world.npcs[selectedNpcId] ?? null
    : filteredNpcs[0] ?? null;

  const negNpc = activeNegotiation ? world.npcs[activeNegotiation.npcId] : null;

  // Render full vintage Negotiation Desk when a negotiation session is active (Reference Screen 3)
  if (activeNegotiation && negNpc) {
    const suggestedCounter =
      activeNegotiation.kind === 'trade_buy'
        ? Math.max(1000, Math.round(activeNegotiation.currentOfferCents * 0.92))
        : Math.round(activeNegotiation.currentOfferCents * 1.08);
    const parsedCounterCents = counterInputDollars.trim()
      ? Math.round(Number(counterInputDollars) * 100)
      : suggestedCounter;

    return (
      <div className="flex-1 min-h-0 overflow-y-auto vintage-leather p-3 sm:p-6">
        <div className="max-w-3xl mx-auto vintage-paper border border-[#877C69] shadow-[0_14px_40px_rgba(0,0,0,0.65)] p-5 sm:p-7 space-y-5">
          {/* Top Dossier Strip */}
          <div className="flex items-start justify-between gap-4 border-b-2 border-[#261B16] pb-4">
            <div className="flex items-start gap-4">
              <VintagePortrait
                portraitKey={negNpc.portraitKey}
                name={`${negNpc.firstName} ${negNpc.lastName}`}
                size="lg"
              />
              <div>
                <p className="font-typewriter text-[11px] uppercase tracking-[0.18em] text-[#651D20]">
                  Private Sit-Down · Round {Math.min(activeNegotiation.round, activeNegotiation.maxRounds)} of{' '}
                  {activeNegotiation.maxRounds}
                </p>
                <h1 className="font-display text-2xl font-bold text-[#261B16] mt-0.5">
                  {negNpc.firstName} {negNpc.lastName}
                  {negNpc.nickname ? ` "${negNpc.nickname}"` : ''}
                </h1>
                <p className="font-serif-body text-xs text-[#261B16]/80 mt-0.5">
                  {negNpc.occupation}
                </p>
                <p className="font-typewriter text-xs text-[#651D20] mt-2">
                  Attitude: <strong>{getRelationshipLabel(negNpc.relationshipToPlayer)}</strong> ·{' '}
                  Prior Deals: {negNpc.learnedDealsCount}
                </p>
              </div>
            </div>

            {activeNegotiation.status !== 'active' && (
              <span className="vintage-stamp px-2.5 py-1 font-typewriter text-xs font-semibold text-[#651D20]">
                {activeNegotiation.status.replace('_', ' ')}
              </span>
            )}
          </div>

          {/* Typewriter Dialogue Sheet */}
          <div className="bg-[#F2E3C5] border border-[#261B16]/35 p-4 sm:p-5">
            <span className="font-typewriter text-[10px] uppercase tracking-widest text-[#261B16]/65 block mb-1.5">
              Statement on Record
            </span>
            <p className="font-typewriter text-sm leading-relaxed text-[#261B16]">
              {activeNegotiation.npcDialogue}
            </p>
          </div>

          {/* Proposed Agreement & Live Financial Impact */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-typewriter text-xs">
            <div className="bg-[#E7D2AB] border border-[#261B16]/30 p-3.5 space-y-1">
              <span className="text-[10px] uppercase text-[#651D20] block">Proposed Agreement</span>
              <p className="font-semibold text-[#261B16]">{activeNegotiation.termsSummary}</p>
              <p className="text-[#261B16]/75">
                Current Unit Term:{' '}
                <strong className="tabular-nums">{formatCents(activeNegotiation.currentOfferCents)}</strong>
              </p>
              {activeNegotiation.isUnderground && (
                <p className="text-[#8B211F] text-[11px]">
                  Off-manifest transaction increases police scrutiny (+{activeNegotiation.heatImpact} heat).
                </p>
              )}
            </div>

            <div className="bg-[#E7D2AB] border border-[#261B16]/30 p-3.5 space-y-1">
              <span className="text-[10px] uppercase text-[#261B16]/70 block">Your Financial Position</span>
              <div className="flex justify-between">
                <span>Cash on Hand</span>
                <span className="font-semibold tabular-nums">{formatCents(world.accounts.player_cash)}</span>
              </div>
              <div className="flex justify-between">
                <span>Deal Total</span>
                <span className="font-semibold tabular-nums">
                  {formatCents(activeNegotiation.currentOfferCents * activeNegotiation.quantity)}
                </span>
              </div>
              {(() => {
                const ob = getUpcomingObligations(world);
                return (
                  <>
                    <div className="flex justify-between">
                      <span>Due Tonight ({ob.breakdown.items.length} item{ob.breakdown.items.length === 1 ? '' : 's'})</span>
                      <span className="text-[#8B211F] tabular-nums font-semibold">
                        -{formatCents(ob.totalCents)}
                      </span>
                    </div>
                    <p className="text-[10px] text-[#261B16]/75">
                      {ob.label}
                    </p>
                  </>
                );
              })()}
            </div>
          </div>

          {/* Remembered History with this Contact */}
          {negNpc.memories.length > 0 && (
            <div className="border-t border-[#261B16]/20 pt-3">
              <span className="font-typewriter text-[10px] uppercase text-[#261B16]/65 block mb-1">
                What {negNpc.firstName} Remembers About You
              </span>
              <p className="font-typewriter text-xs text-[#261B16]/85">
                Day {negNpc.memories[0].day}: {negNpc.memories[0].summary}
              </p>
            </div>
          )}

          {/* Negotiation Response Controls */}
          {activeNegotiation.status === 'active' ? (
            <div className="space-y-3 pt-2 border-t border-[#261B16]/25">
              {(activeNegotiation.kind === 'trade_buy' || activeNegotiation.kind === 'trade_sell') && (
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="counter-price" className="font-typewriter text-xs text-[#261B16]">
                    Counter per unit ($):
                  </label>
                  <input
                    id="counter-price"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    value={
                      counterInputDollars || (suggestedCounter / 100).toFixed(0)
                    }
                    onChange={(e) => setCounterInputDollars(e.target.value)}
                    className="w-28 min-h-[44px] px-3 bg-[#F2E3C5] border border-[#261B16]/45 font-typewriter text-sm text-[#261B16] tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onNegotiationAction('counter', parsedCounterCents);
                      setCounterInputDollars('');
                    }}
                    className="min-h-[44px] px-4 bg-[#24140F] hover:bg-[#3A2118] text-[#D2B47A] border border-[#B99254]/60 font-typewriter text-xs uppercase tracking-wider"
                  >
                    Make Counteroffer
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => onNegotiationAction('accept')}
                  className="min-h-[46px] px-4 bg-[#414B2A] hover:bg-[#333C20] text-[#F2E3C5] font-display tracking-[0.12em] text-xs font-semibold uppercase"
                >
                  Accept Terms
                </button>
                {activeNegotiation.kind === 'trade_buy' && (
                  <button
                    type="button"
                    onClick={() => onNegotiationAction('request_credit')}
                    className="min-h-[46px] px-4 bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] font-display tracking-[0.12em] text-xs font-semibold uppercase"
                  >
                    Request 7-Day Credit
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNegotiationAction('walk_away')}
                  className="min-h-[46px] px-4 bg-[#E7D2AB] hover:bg-[#DFC495] text-[#261B16] border border-[#261B16]/45 font-typewriter text-xs uppercase"
                >
                  Walk Away
                </button>
              </div>
            </div>
          ) : (
            <div className="pt-2">
              <button
                type="button"
                onClick={onCloseNegotiation}
                className="w-full min-h-[46px] bg-[#24140F] hover:bg-[#3A2118] text-[#F2E3C5] font-display tracking-[0.16em] text-xs uppercase"
              >
                Close Dossier & Return
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden vintage-leather">
      {/* Left Column: Contact Book & Families Directory */}
      <div className="lg:w-[370px] xl:w-[410px] shrink-0 border-b lg:border-b-0 lg:border-r border-[#B99254]/35 flex flex-col min-h-0 max-h-[36dvh] lg:max-h-none">
        {/* Filter Tabs */}
        <div className="shrink-0 p-2 bg-[#1A100C] border-b border-[#B99254]/30 grid grid-cols-4 gap-1">
          {(
            [
              ['contacts', 'Contacts'],
              ['families', 'Families'],
              ['law', 'Law'],
              ['all', 'All'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[44px] font-typewriter text-[11px] uppercase tracking-wide border transition-colors duration-150 ${
                filter === key
                  ? 'bg-[#651D20] text-[#F2E3C5] border-[#D2B47A]/70 font-semibold'
                  : 'bg-[#24140F] text-[#D2B47A] border-[#B99254]/25 hover:border-[#B99254]/60'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Contact List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#B99254]/15">
          {filter === 'families' && (
            <div className="p-3 bg-[#160D0A]/65 space-y-2 border-b border-[#B99254]/30">
              <span className="font-typewriter text-[10px] uppercase tracking-widest text-[#B99254] block">
                Five Families of Chicago (1986)
              </span>
              {Object.values(world.organizations).map((org) => (
                <div
                  key={org.id}
                  className="p-2.5 bg-[#24140F] border border-[#B99254]/25 text-xs space-y-0.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display font-bold text-[#F2E3C5]">{org.name}</span>
                    <span className="font-typewriter text-[10px] text-[#D2B47A]">
                      {world.neighborhoods[org.primaryNeighborhoodId]?.name}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#E7D2AB]/75">
                    {org.specialty} · {org.culture}
                  </p>
                </div>
              ))}
            </div>
          )}

          {filteredNpcs.map((npc) => {
            const active = selectedNpc?.id === npc.id;
            const label = getRelationshipLabel(npc.relationshipToPlayer);
            const org = npc.organizationId ? world.organizations[npc.organizationId] : null;
            return (
              <button
                key={npc.id}
                type="button"
                onClick={() => onSelectNpc(npc.id)}
                className={`w-full min-h-[58px] p-3 text-left flex items-center gap-3 transition-colors duration-150 ${
                  active ? 'bg-[#361614]/85' : 'hover:bg-[#24140F]/80'
                }`}
              >
                <VintagePortrait
                  portraitKey={npc.portraitKey}
                  name={`${npc.firstName} ${npc.lastName}`}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-serif-body text-sm font-bold text-[#F2E3C5] truncate">
                      {npc.firstName} {npc.lastName}
                    </span>
                    <span className="font-typewriter text-[10px] text-[#D2B47A] shrink-0">
                      {label}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#E7D2AB]/75 truncate">{npc.occupation}</p>
                  <p className="font-typewriter text-[10px] text-[#B99254]/80 truncate mt-0.5">
                    {world.neighborhoods[npc.neighborhoodId]?.name}
                    {npc.knownOrgRole && org ? ` · ${org.shortName} (${npc.rank})` : ''}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Column: Vintage Clipped Dossier Folder for Selected NPC */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-6">
        {selectedNpc ? (() => {
          const access = canAccessNPC(world, selectedNpc);
          const rel = selectedNpc.relationshipToPlayer;
          const relLabel = getRelationshipLabel(rel);
          const org = selectedNpc.organizationId ? world.organizations[selectedNpc.organizationId] : null;

          return (
            <div className="max-w-2xl mx-auto vintage-paper border border-[#877C69] shadow-[0_12px_32px_rgba(0,0,0,0.55)] p-5 sm:p-6 space-y-5">
              {/* Dossier Heading with Clipped Polaroid */}
              <div className="flex flex-col sm:flex-row items-start gap-4 border-b-2 border-[#261B16] pb-4">
                <VintagePortrait
                  portraitKey={selectedNpc.portraitKey}
                  name={`${selectedNpc.firstName} ${selectedNpc.lastName}`}
                  size="lg"
                />
                <div className="flex-1 min-w-0">
                  <p className="font-typewriter text-[11px] uppercase tracking-[0.18em] text-[#651D20]">
                    Contact Dossier · {world.neighborhoods[selectedNpc.neighborhoodId]?.name}
                  </p>
                  <h2 className="font-display text-2xl font-bold text-[#261B16] mt-0.5">
                    {selectedNpc.firstName} {selectedNpc.lastName}
                    {selectedNpc.nickname ? ` "${selectedNpc.nickname}"` : ''}
                  </h2>
                  <p className="font-serif-body text-xs text-[#261B16]/85 mt-0.5">
                    {selectedNpc.occupation} · Age {selectedNpc.age}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 font-typewriter text-xs text-[#261B16]">
                    <span>
                      Standing: <strong className="text-[#651D20]">{relLabel}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Affiliation:{' '}
                      <strong>
                        {selectedNpc.knownOrgRole && org
                          ? `${org.name} (${selectedNpc.rank})`
                          : 'Unconfirmed / Civilian'}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              {/* Bio, Observable Daily Routine & Last Learned Reason */}
              <div className="space-y-2 text-xs leading-relaxed text-[#261B16]/90">
                <p>{selectedNpc.bioNote}</p>
                {(() => {
                  const obs = getObservableNpcSummary(world, selectedNpc);
                  return (
                    <div className="bg-[#F2E3C5]/80 border border-[#261B16]/25 p-3 font-typewriter text-[11px] space-y-1">
                      <div>
                        <span className="text-[#651D20] uppercase">Work:</span> {obs.employmentCue}
                      </div>
                      <div>
                        <span className="text-[#651D20] uppercase">Observed Activity:</span> {obs.activityCue}
                      </div>
                      <div>
                        <span className="text-[#651D20] uppercase">Street Impression:</span> {obs.footingCue}
                      </div>
                    </div>
                  );
                })()}
                <p className="font-typewriter text-[11px] text-[#261B16]/70">
                  Last Note (Day {rel.lastInteractionDay}): {rel.lastChangeReason}
                </p>
              </div>

              {/* Latest Dialogue Feedback Box */}
              {lastDialogueNote && (
                <div className="bg-[#F2E3C5] border border-[#261B16]/35 p-3.5 font-typewriter text-xs text-[#261B16]">
                  {lastDialogueNote}
                </div>
              )}

              {/* Contextual Interaction Buttons (Gated by Real Circumstances & Hierarchy) */}
              {!access.allowed ? (
                <div className="bg-[#8B211F]/10 border border-[#8B211F]/50 p-3.5 text-xs text-[#8B211F] font-typewriter">
                  Access Restricted: {access.reason}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onConverse(selectedNpc.id)}
                    className="min-h-[44px] px-3.5 bg-[#24140F] hover:bg-[#3A2118] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider flex items-center justify-center gap-2"
                  >
                    <MessageSquare className="w-4 h-4 text-[#D2B47A]" />
                    <span>{selectedNpc.knownByPlayer ? 'Hold Conversation' : 'Introduce Yourself'}</span>
                  </button>

                  {(selectedNpc.roleCategory === 'broker' ||
                    selectedNpc.roleCategory === 'business_owner' ||
                    selectedNpc.roleCategory === 'family_member') && (
                    <button
                      type="button"
                      onClick={() => onStartTradeNegotiation(selectedNpc.id)}
                      className="min-h-[44px] px-3.5 bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider flex items-center justify-center gap-2"
                    >
                      <Handshake className="w-4 h-4 text-[#D2B47A]" />
                      <span>Negotiate Wholesale Deal</span>
                    </button>
                  )}

                  {selectedNpc.roleCategory !== 'detective' &&
                    selectedNpc.roleCategory !== 'federal_agent' &&
                    selectedNpc.roleCategory !== 'judge' && (
                      <button
                        type="button"
                        onClick={() => onStartCreditNegotiation(selectedNpc.id)}
                        className="min-h-[44px] px-3.5 bg-[#E7D2AB] hover:bg-[#DFC495] text-[#261B16] border border-[#261B16]/45 font-typewriter text-xs uppercase tracking-wider flex items-center justify-center gap-2"
                      >
                        <Scale className="w-4 h-4 text-[#651D20]" />
                        <span>Request Credit Line</span>
                      </button>
                    )}

                  {selectedNpc.organizationId && (
                    <button
                      type="button"
                      onClick={() => onRequestFamilyAdvancement(selectedNpc.id)}
                      className="min-h-[44px] px-3.5 bg-[#414B2A] hover:bg-[#333C20] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider flex items-center justify-center gap-2"
                    >
                      <Users className="w-4 h-4 text-[#E7D2AB]" />
                      <span>
                        {world.player.rank === 'Civilian'
                          ? 'Ask to Work With Family'
                          : world.player.rank === 'Soldier'
                            ? 'Discuss Caporegime Rank'
                            : 'Discuss Promotion'}
                      </span>
                    </button>
                  )}

                  {world.debts.some(
                    (d) =>
                      d.status === 'active' &&
                      (d.creditorId === selectedNpc.id || d.representativeNpcId === selectedNpc.id)
                  ) && (
                    <button
                      type="button"
                      onClick={() => onStartDebtExtension(selectedNpc.id)}
                      className="min-h-[44px] px-3.5 bg-[#8B211F] hover:bg-[#6E1816] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider flex items-center justify-center gap-2"
                    >
                      <Scale className="w-4 h-4 text-[#F2E3C5]" />
                      <span>Negotiate Debt Extension</span>
                    </button>
                  )}

                  {selectedNpc.roleCategory === 'lawyer' && (
                    <button
                      type="button"
                      onClick={() => onRetainLawyer(selectedNpc.id)}
                      className="min-h-[44px] px-3.5 bg-[#34505B] hover:bg-[#283E47] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider flex items-center justify-center gap-2"
                    >
                      <Shield className="w-4 h-4 text-[#E7D2AB]" />
                      <span>
                        Retain Counsel (
                        {selectedNpc.id === 'npc_lawyer_goldstein' ? '$450' : '$220'})
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* What this sponsor needs before backing the next rank */}
              {access.allowed &&
                (() => {
                  const progress = getPromotionProgress(world, selectedNpc.id);
                  if (!progress) return null;
                  return (
                    <div
                      data-testid="promotion-progress"
                      className="bg-[#F2E3C5] border border-[#261B16]/35 p-4"
                    >
                      <h3 className="font-display text-sm font-bold text-[#261B16]">
                        To become {progress.nextRank === 'Associate' ? 'an' : 'a'} {progress.nextRank}
                      </h3>
                      <ul className="mt-2 space-y-1.5 text-xs">
                        {progress.requirements.map((r) => (
                          <li key={r.label} className="flex items-baseline justify-between gap-3">
                            <span className="min-w-0">{r.label}</span>
                            <span
                              className={`shrink-0 font-typewriter font-semibold ${
                                r.met ? 'text-[#414B2A]' : 'text-[#8B211F]'
                              }`}
                            >
                              {r.met ? 'Done' : 'Not yet'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })()}

              {/* Neighborhood Contract / Syndicate Assignment Desk */}
              {access.allowed &&
                (() => {
                  const activeContract = (world.contracts ?? []).find(
                    (c) => c.issuerNpcId === selectedNpc.id && c.status === 'active'
                  );
                  const proposal = activeContract
                    ? null
                    : getAvailableContractForNpc(world, selectedNpc.id);

                  if (!activeContract && !proposal) return null;

                  return (
                    <div className="bg-[#F2E3C5] border border-[#261B16]/35 p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-typewriter text-[10px] uppercase tracking-wider text-[#651D20] flex items-center gap-1.5">
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            {activeContract
                              ? `Active Commitment · Due Day ${activeContract.dueDay}`
                              : `Available Assignment · ${proposal!.durationDays}-Day Deadline`}
                          </span>
                          <h3 className="font-display text-sm font-bold text-[#261B16] mt-0.5">
                            {activeContract ? activeContract.title : proposal!.title}
                          </h3>
                        </div>
                        <span className="font-typewriter text-sm font-semibold text-[#414B2A] tabular-nums shrink-0">
                          {formatCents(
                            activeContract ? activeContract.rewardCents : proposal!.rewardCents
                          )}
                        </span>
                      </div>
                      <p className="text-xs text-[#261B16]/85">
                        {activeContract ? activeContract.description : proposal!.description}
                      </p>
                      {activeContract ? (
                        <button
                          type="button"
                          onClick={() => onCompleteContract(activeContract.id)}
                          className="w-full min-h-[44px] bg-[#414B2A] hover:bg-[#333C20] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                        >
                          Deliver & Collect ({formatCents(activeContract.rewardCents)})
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onAcceptContract(selectedNpc.id)}
                          className="w-full min-h-[44px] bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                        >
                          Give Word & Accept Assignment
                        </button>
                      )}
                    </div>
                  );
                })()}

              {selectedNpc.knownByPlayer && !!selectedNpc.circle?.length && (
                <section className="rounded-md border border-[#987539] bg-[#0a291f] p-3 text-[#fff0cc]">
                  <h3 className="font-display text-lg">Social circle</h3>
                  <p className="text-xs text-[#ecd3a1] mb-2">Contacts can pass along news of your deals and promises overnight.</p>
                  {selectedNpc.circle.map(link=>{
                    const other=world.npcs[link.id];
                    if(!other)return null;
                    const known=other.knownByPlayer;
                    return <button key={link.id} disabled={!known} onClick={()=>onSelectNpc(link.id)}
                      className="w-full min-h-[48px] border-t border-[#e7c689]/30 flex justify-between items-center gap-2 text-left text-sm">
                      <span>{known?other.firstName+' '+other.lastName:'Unidentified contact'}
                        <small className="block text-[#dfc692]">{link.via==='family'&&!other.knownOrgRole?'associate':link.via} · {link.conversations} conversations</small>
                      </span>
                      <span>{link.affinity<0?'Tense':link.affinity>=35?'Close':'Familiar'}{known?' ›':''}</span>
                    </button>;
                  })}
                </section>
              )}
              {/* Remembered History Folder */}
              <div className="border-t border-[#261B16]/25 pt-4 space-y-2">
                <h3 className="font-display text-sm font-bold text-[#261B16]">
                  Recorded Interaction History
                </h3>
                <div className="space-y-1.5 font-typewriter text-xs">
                  {selectedNpc.memories.slice(0, 6).map((mem) => (
                    <div
                      key={mem.id}
                      className="flex items-baseline justify-between gap-3 border-b border-[#261B16]/12 pb-1"
                    >
                      <span className="text-[#261B16]/90">
                        <strong className="text-[#651D20]">Day {mem.day}:</strong> {mem.summary}
                      </span>
                      {mem.financialImpactCents !== 0 && (
                        <span className="tabular-nums text-[11px] text-[#261B16]/75 shrink-0">
                          {formatCents(mem.financialImpactCents)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          );
        })() : (
          <div className="max-w-md mx-auto vintage-paper p-6 text-center text-sm text-[#261B16]">
            Select a contact from the book to inspect their dossier.
          </div>
        )}
      </div>
    </div>
  );
}
