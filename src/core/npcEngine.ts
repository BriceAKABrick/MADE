/**
 * Adaptive Utility-Based NPC Intelligence, Directional Relationships,
 * Episodic Memory, and Reusable Negotiation System.
 */

import { GAME_CONFIG, PROMOTION_REQUIREMENTS } from './config';
import { awardSkillExperience, buyCommodity, sellCommodity } from './economy';
import {
  advanceTradeClockMinutes,
  ensureIntCents,
  executeTransfer,
  formatCents,
  getAccountBalanceCents,
  getMarketSellQuoteCents,
  getPropertyAvailableReceiveCapacity,
  reconcilePlayerDebtAccount,
  resolveCreditorEntityFromAccount,
  resolveDebtCreditorAccountId,
  syncPropertyStorageUsed,
} from './money';
import { SeededRNG } from './rng';
import type {
  CommodityId,
  DirectionalRelationship,
  FinancialAccountId,
  NegotiationSession,
  NPC,
  NPCMemory,
  WorldState,
} from './types';

let negotiationSequenceCounter = 1;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Translates directional relationship metrics into authentic descriptive labels
 * without exposing raw hidden personality scores.
 */
export function getRelationshipLabel(rel: DirectionalRelationship): string {
  if (rel.familiarity < 10) return 'Stranger';
  if (rel.resentment >= 55 || rel.trust <= -45) return 'Hostile';
  if (rel.fear >= 60) return 'Fearful';
  if (rel.personalObligation <= -20) return 'Indebted';
  if (rel.suspicion >= 55) return 'Suspicious';
  if (rel.resentment >= 30 && rel.trust < 10) return 'Disappointed';
  if (rel.trust >= 65 && rel.respect >= 55) return 'Trusted';
  if (rel.respect >= 55) return 'Respected';
  if (rel.trust >= 35 && rel.familiarity >= 40) return 'Reliable';
  if (rel.friendship >= 35) return 'Friendly';
  if (rel.familiarity >= 30) return 'Familiar';
  return 'Acquaintance';
}

export function addNPCMemory(
  npc: NPC,
  memory: Omit<NPCMemory, 'id'>
): void {
  npc.memories.unshift({
    ...memory,
    id: `mem_${npc.id}_${memory.day}_${npc.memories.length + 1}`,
  });
  // Keep memory store bounded while preserving high-importance events (betrayals, arrests, big deals)
  if (npc.memories.length > 24) {
    npc.memories.sort((a, b) => b.importance * 2 + b.day - (a.importance * 2 + a.day));
    npc.memories.length = 24;
    npc.memories.sort((a, b) => b.day - a.day);
  }
}

/**
 * Determines whether the player can legitimately access an NPC right now.
 * An ordinary civilian cannot simply walk in and demand a meeting with a Mafia Boss.
 */
export function canAccessNPC(
  state: WorldState,
  npc: NPC
): { allowed: boolean; reason: string } {
  if (npc.status === 'deceased') {
    return { allowed: false, reason: 'Deceased.' };
  }
  if (state.prison.isImprisoned) {
    if (npc.roleCategory === 'inmate' || npc.roleCategory === 'guard' || npc.roleCategory === 'lawyer') {
      return { allowed: true, reason: 'Accessible via facility or legal call.' };
    }
    return { allowed: false, reason: 'Unavailable while you are incarcerated.' };
  }
  if (npc.roleCategory === 'inmate' || npc.roleCategory === 'guard') {
    return { allowed: false, reason: 'Inside Cook County Penitentiary.' };
  }

  if (npc.rank === 'Boss') {
    const sameOrg = state.player.organizationId === npc.organizationId;
    const highEnoughRank =
      state.player.rank === 'Soldier' ||
      state.player.rank === 'Caporegime' ||
      state.player.rank === 'Consigliere' ||
      state.player.rank === 'Underboss';
    if (!sameOrg && state.player.streetReputation < 45 && npc.relationshipToPlayer.familiarity < 35) {
      return {
        allowed: false,
        reason: 'Requires an introduction from a made member or significant street reputation.',
      };
    }
    if (sameOrg && !highEnoughRank && npc.relationshipToPlayer.familiarity < 30) {
      return {
        allowed: false,
        reason: 'Associates report through their sponsor or Capo before sitting down with the Boss.',
      };
    }
  }

  return { allowed: true, reason: 'Available' };
}

/**
 * Everyday social interaction: Introduce yourself or hold a conversation.
 */
export function converseWithNPC(
  state: WorldState,
  npcId: string
): { ok: boolean; dialogue: string; relationshipLabel: string } {
  const npc = state.npcs[npcId];
  if (!npc) return { ok: false, dialogue: 'Contact unavailable.', relationshipLabel: 'Stranger' };

  const access = canAccessNPC(state, npc);
  if (!access.allowed) {
    return {
      ok: false,
      dialogue: access.reason,
      relationshipLabel: getRelationshipLabel(npc.relationshipToPlayer),
    };
  }

  const rel = npc.relationshipToPlayer;
  const commSkill = state.player.skills.communication.value;
  const socialSkill = state.player.skills.socialIntelligence.value;

  const wasStranger = !npc.knownByPlayer || rel.familiarity < 10;
  npc.knownByPlayer = true;

  const gainFam = Math.round(6 + commSkill * 0.12 + npc.personality.sociability * 0.05);
  const gainFriend = rel.resentment > 35 ? 1 : Math.round(2 + socialSkill * 0.08);
  rel.familiarity = clamp(rel.familiarity + gainFam, 0, 100);
  rel.friendship = clamp(rel.friendship + gainFriend, -100, 100);
  rel.trust = clamp(rel.trust + (rel.resentment > 40 ? 0 : 2), -100, 100);
  rel.lastInteractionDay = state.day;
  rel.lastChangeReason = wasStranger ? 'Introduced yourself in person.' : 'Shared a conversation.';

  if (rel.familiarity >= 25 && npc.organizationId) {
    npc.knownOrgRole = true;
  }

  awardSkillExperience(state, 'communication', 1.3);
  awardSkillExperience(state, 'socialIntelligence', 1.1);

  const orgName = npc.organizationId ? state.organizations[npc.organizationId]?.name : null;
  const dialogue = wasStranger
    ? `"${state.player.firstName}, is it? Keep your ears open and your word solid in ${state.neighborhoods[npc.neighborhoodId].name}. Folks around here remember who pays on time."`
    : npc.roleCategory === 'detective'
      ? `"I don't make small talk for my health, ${state.player.lastName}. Keep your freight receipts clean and we won't have to sit in an interview room."`
      : npc.roleCategory === 'lawyer'
        ? `"Keep cash liquid and never sign a statement without counsel present. If the Central Precinct knocks, call Dearborn Chambers immediately."`
        : orgName && npc.knownOrgRole
          ? `"Things are steady with ${orgName}. ${state.organizations[npc.organizationId!].strategicGoal} Pull your weight and doors open."`
          : `"Neighborhood's changing fast this autumn. Keep an eye on wholesale crates if you want to stay ahead of rent."`;

  return {
    ok: true,
    dialogue,
    relationshipLabel: getRelationshipLabel(rel),
  };
}

/**
 * Utility-based evaluation for whether a family sponsor recruits the player as an Associate,
 * or promotes an Associate to Soldier.
 */
export function requestFamilyAdvancement(
  state: WorldState,
  npcId: string
): { ok: boolean; message: string } {
  const npc = state.npcs[npcId];
  if (!npc || !npc.organizationId) {
    return { ok: false, message: 'This contact is not affiliated with an organized family.' };
  }
  const org = state.organizations[npc.organizationId];
  if (!org) return { ok: false, message: 'Organization not found.' };

  const rel = npc.relationshipToPlayer;
  if (state.player.organizationId && state.player.organizationId !== org.id) {
    return {
      ok: false,
      message: `You are already tied to ${state.organizations[state.player.organizationId].name}. Changing allegiance carries severe consequences.`,
    };
  }

  // Case 1: Civilian -> Associate
  if (state.player.rank === 'Civilian') {
    const req = PROMOTION_REQUIREMENTS.Associate;
    const score =
      rel.trust * 1.1 +
      rel.respect * 0.9 +
      state.player.streetReputation * 1.2 +
      npc.learnedDealsCount * 12 -
      rel.suspicion * 0.8 -
      npc.failedDealsCount * 15;

    if (
      state.player.streetReputation < req.minStreetRep ||
      rel.trust < req.minTrustWithSponsor ||
      score < 58
    ) {
      return {
        ok: false,
        message: `${npc.firstName} shakes his head: "Not yet. Prove you're reliable—build trust (need ${req.minTrustWithSponsor}+), handle real deals, and earn street standing (${req.minStreetRep}+)."`,
      };
    }

    state.player.organizationId = org.id;
    state.player.rank = 'Associate';
    state.player.weeklyKickUpCents = org.weeklyKickUpAssociateCents;
    state.player.kickUpPaidThisWeekCents = 0;
    rel.loyalty = clamp(rel.loyalty + 18, -100, 100);
    rel.trust = clamp(rel.trust + 10, -100, 100);
    npc.knownOrgRole = true;

    // Reveal the family's Boss & Underboss to the new Associate
    const boss = state.npcs[org.bossNpcId];
    if (boss) {
      boss.knownByPlayer = true;
      boss.knownOrgRole = true;
    }

    state.player.milestones.unshift({
      day: state.day,
      title: `Associate of ${org.name}`,
      detail: `Sponsored by ${npc.firstName} ${npc.lastName}. Weekly kick-up set at ${formatCents(org.weeklyKickUpAssociateCents)}.`,
    });

    state.notifications.unshift({
      id: `notif_assoc_${state.day}`,
      day: state.day,
      timeLabel: 'Now',
      sender: org.name,
      subject: 'Welcome as an Associate',
      body: `You are now recognized as an Associate with ${org.name}. Your weekly envelope is ${formatCents(org.weeklyKickUpAssociateCents)}, due every 7th day. Miss it and word spreads fast.`,
      category: 'organization',
      read: false,
      urgent: true,
    });

    return {
      ok: true,
      message: `${npc.firstName} extends his hand: "You're with ${org.name} as an Associate. Weekly envelope is ${formatCents(org.weeklyKickUpAssociateCents)}. Don't be late."`,
    };
  }

  // Case 2: Associate -> Soldier
  if (state.player.rank === 'Associate') {
    const req = PROMOTION_REQUIREMENTS.Soldier;
    if (
      state.player.streetReputation < req.minStreetRep ||
      rel.trust < req.minTrustWithSponsor ||
      state.player.missedKickUpWeeks > 0
    ) {
      return {
        ok: false,
        message: `"Getting made isn't bought with one good week. Keep your envelopes clean, build trust (${req.minTrustWithSponsor}+), and earn street standing (${req.minStreetRep}+)."`,
      };
    }

    state.player.rank = 'Soldier';
    state.player.weeklyKickUpCents = org.weeklyKickUpSoldierCents;
    state.player.streetReputation = Math.min(100, state.player.streetReputation + 15);
    state.player.milestones.unshift({
      day: state.day,
      title: `Made Soldier — ${org.name}`,
      detail: `Formally inducted into ${org.name}. Weekly kick-up: ${formatCents(org.weeklyKickUpSoldierCents)}.`,
    });

    return {
      ok: true,
      message: `Inducted as a Made Soldier of ${org.name}. You now have direct access to leadership and higher-margin wholesale channels.`,
    };
  }

  // Case 3: Soldier -> Caporegime
  if (state.player.rank === 'Soldier') {
    const req = PROMOTION_REQUIREMENTS.Caporegime;
    const weeksPaid = state.player.weeksPaidKickUp ?? 0;
    const totalDeals = Object.values(state.npcs)
      .filter((n) => n.organizationId === org.id)
      .reduce((sum, n) => sum + n.learnedDealsCount, 0);

    if (
      state.player.streetReputation < req.minStreetRep ||
      rel.trust < req.minTrustWithSponsor ||
      weeksPaid < req.minWeeksPaidKickUp ||
      state.player.missedKickUpWeeks > 0
    ) {
      return {
        ok: false,
        message: `"Running a crew takes proven earnings and clean envelopes. Need ${req.minWeeksPaidKickUp} paid weeks (have ${weeksPaid}), trust ${req.minTrustWithSponsor}+, and street standing ${req.minStreetRep}+ (family deals logged: ${totalDeals})."`,
      };
    }

    state.player.rank = 'Caporegime';
    state.player.weeklyKickUpCents = ensureIntCents(org.weeklyKickUpSoldierCents * 1.6);
    state.player.streetReputation = Math.min(100, state.player.streetReputation + 18);
    org.internalStability = clamp(org.internalStability + 6, 0, 100);
    const homeHood = state.neighborhoods[org.primaryNeighborhoodId];
    if (homeHood) {
      homeHood.familyInfluence[org.id] = clamp((homeHood.familyInfluence[org.id] ?? 50) + 6, 0, 100);
    }

    state.player.milestones.unshift({
      day: state.day,
      title: `Elevated to Caporegime — ${org.name}`,
      detail: `Entrusted with district oversight in ${homeHood?.name ?? 'Chicago'}. Weekly envelope: ${formatCents(state.player.weeklyKickUpCents)}.`,
    });

    state.notifications.unshift({
      id: `notif_capo_${state.day}`,
      day: state.day,
      timeLabel: 'Now',
      sender: org.name,
      subject: 'Commission Notice — Caporegime Appointment',
      body: `Leadership has elevated you to Caporegime within ${org.name}. Your weekly envelope rises to ${formatCents(state.player.weeklyKickUpCents)}, and senior leadership now sits at your table.`,
      category: 'organization',
      read: false,
      urgent: true,
    });

    return {
      ok: true,
      message: `Appointed Caporegime of ${org.name}! You now command district authority and direct leadership access.`,
    };
  }

  return { ok: false, message: 'No immediate rank vacancy available at this time.' };
}

/**
 * Starts a reusable Negotiation Session (matching Section 11 & the 3rd reference screen).
 */
export function startNegotiation(
  state: WorldState,
  params: {
    npcId: string;
    kind: NegotiationSession['kind'];
    propertyId?: string | null;
    commodityId?: CommodityId | null;
    quantity?: number;
    basePriceCents: number;
    isUnderground?: boolean;
    heatImpact?: number;
  }
): NegotiationSession | null {
  const npc = state.npcs[params.npcId];
  if (!npc) return null;

  const rel = npc.relationshipToPlayer;
  let qty = Math.max(1, Math.floor(params.quantity ?? 1));
  let ask = ensureIntCents(params.basePriceCents);
  let propertyId = params.propertyId ?? null;
  let commodityId = params.commodityId ?? null;
  let offerId: string | null = null;
  let offerVersion: number | null = null;
  let counterpartyAccountId: FinancialAccountId | null = null;
  let tradeDirection: NegotiationSession['tradeDirection'] = null;
  let expiresDay: number | null = null;
  let isUnderground = Boolean(params.isUnderground);
  let heatImpact = params.heatImpact ?? 0;

  if (params.kind === 'trade_buy' || params.kind === 'trade_sell') {
    const resolvedPropertyId = propertyId ?? npc.workPropertyId;
    const prop = resolvedPropertyId ? state.properties[resolvedPropertyId] : null;
    const linkedBiz = prop?.businessId ? state.businesses[prop.businessId] : null;
    if (!prop || (linkedBiz && !linkedBiz.isOpen)) {
      return null;
    }

    const expectedSide = params.kind === 'trade_buy' ? 'sell_to_player' : 'buy_from_player';
    const offer = prop.activeOffer;
    if (
      !offer ||
      offer.side !== expectedSide ||
      offer.expiresDay < state.day ||
      offer.quantityAvailable < 1 ||
      (commodityId && offer.commodityId !== commodityId)
    ) {
      return null;
    }

    propertyId = prop.id;
    commodityId = offer.commodityId;
    qty = Math.min(qty, offer.quantityAvailable);
    if (ask <= 0) ask = ensureIntCents(offer.unitPriceCents);
    offerId = offer.id;
    offerVersion = offer.offerVersion ?? 1;
    counterpartyAccountId = offer.counterpartyAccountId ?? null;
    tradeDirection =
      params.kind === 'trade_buy' ? 'buy_from_counterparty' : 'sell_to_counterparty';
    expiresDay = offer.expiresDay;
    isUnderground = offer.isUnderground;
    heatImpact = offer.heatImpact;
  }

  const commName = commodityId ? state.market[commodityId]?.name : '';
  const mood = getRelationshipLabel(rel);
  const hasBadHistory = npc.failedDealsCount > 0 || rel.resentment > 25;

  let openingLine = '';
  let termsSummary = '';

  if (params.kind === 'trade_buy') {
    termsSummary = `Purchase ${qty}x ${commName} (${formatCents(ask * qty)} total)`;
    openingLine = hasBadHistory
      ? `"After last time, don't waste my afternoon. ${formatCents(ask)} each for ${qty} ${commName}. Take it or make a serious counter."`
      : `"${qty} units of ${commName} sitting ready right now. Asking ${formatCents(ask)} per unit—${formatCents(ask * qty)} total. What's your number?"`;
  } else if (params.kind === 'trade_sell') {
    termsSummary = `Sell ${qty}x ${commName} (${formatCents(ask * qty)} total)`;
    openingLine = `"I can move ${qty} ${commName} today at ${formatCents(ask)} each. If you've got quality stock, tell me what you want."`;
  } else if (params.kind === 'credit_request') {
    termsSummary = `Personal credit line of ${formatCents(ask)} (7-day term, 8% vig)`;
    openingLine =
      rel.trust >= 25
        ? `"You've been straight with me so far. ${formatCents(ask)} for seven days at eight percent—no excuses on due day."`
        : `"Credit is trust on paper, and I barely know your books. Convince me why I should put ${formatCents(ask)} on the street for you."`;
  } else if (params.kind === 'debt_extension') {
    termsSummary = `Extend active marker due date by +7 days (small fee: ${formatCents(ask)})`;
    openingLine =
      rel.resentment >= 30
        ? `"You're already pushing my patience. Pay ${formatCents(ask)} in good faith today and maybe I give you seven more days."`
        : `"Cash gets tight in October. Put ${formatCents(ask)} on the table for the trouble and we'll move the marker back a week."`;
  } else {
    termsSummary = `Negotiate terms with ${npc.firstName} ${npc.lastName}`;
    openingLine = `"Sit down, ${state.player.firstName}. Let's talk straight and see if there's a deal here."`;
  }

  const seq = negotiationSequenceCounter++;
  const sessionId = `neg_${state.day}_${state.totalMinutesElapsed}_${seq}`;

  return {
    id: sessionId,
    npcId: npc.id,
    kind: params.kind,
    propertyId,
    commodityId,
    offerId,
    offerVersion,
    counterpartyAccountId,
    tradeDirection,
    expiresDay,
    settlementTxId: `neg_settle_${sessionId}`,
    settled: false,
    handlingMinutes: 0,
    quantity: qty,
    initialAskCents: ask,
    currentOfferCents: ask,
    round: 1,
    maxRounds: 3,
    npcDialogue: openingLine,
    npcMoodLabel: mood,
    status: 'active',
    termsSummary,
    isUnderground,
    heatImpact,
  };
}

/**
 * Evaluates a player's negotiation move using NPC utility scoring:
 * Personality (greed, patience, pride, caution) + Relationship (trust, respect, resentment)
 * + Learned History (prior successful/failed deals) + Player Negotiation Skill.
 */
export function evaluateNegotiationMove(
  state: WorldState,
  session: NegotiationSession,
  action: 'accept' | 'counter' | 'request_credit' | 'walk_away',
  proposedUnitCents?: number
): {
  session: NegotiationSession;
  outcomeMessage: string;
  completedTrade: boolean;
  handlingMinutes?: number;
} {
  const npc = state.npcs[session.npcId];
  if (!npc || session.status !== 'active' || session.settled) {
    return {
      session,
      outcomeMessage: 'Negotiation is already closed.',
      completedTrade: false,
      handlingMinutes: 0,
    };
  }

  const settlementTxId = session.settlementTxId ?? `neg_settle_${session.id}`;
  if (state.economicFlowStats?.processedTxIds.includes(settlementTxId)) {
    const closed: NegotiationSession = {
      ...session,
      status: 'accepted',
      settled: true,
    };
    return {
      session: closed,
      outcomeMessage: 'Negotiation has already been settled (duplicate settlement rejected).',
      completedTrade: false,
      handlingMinutes: 0,
    };
  }

  const rel = npc.relationshipToPlayer;
  const negSkill = state.player.skills.negotiation.value;
  const next: NegotiationSession = { ...session, settlementTxId };

  if (action === 'walk_away') {
    next.status = 'walked_away';
    next.npcDialogue = `"Suit yourself. Door's right behind you."`;
    rel.lastInteractionDay = state.day;
    return {
      session: next,
      outcomeMessage: 'Left the table without an agreement.',
      completedTrade: false,
      handlingMinutes: 0,
    };
  }

  if (action === 'accept' || action === 'request_credit') {
    const useCredit = action === 'request_credit';
    if (useCredit && rel.trust < 15 && npc.personality.caution > 55) {
      next.npcDialogue = `"No credit. Not until I see your cash clear twice. Cash on the table or walk."`;
      rel.suspicion = clamp(rel.suspicion + 4, 0, 100);
      return {
        session: next,
        outcomeMessage: `${npc.firstName} refused credit terms.`,
        completedTrade: false,
        handlingMinutes: 0,
      };
    }

    if (next.kind === 'trade_buy' && next.commodityId) {
      if (!next.propertyId) {
        next.status = 'rejected';
        next.npcDialogue = `"There's no active stock sheet backing this deal anymore."`;
        return {
          session: next,
          outcomeMessage: 'Negotiation rejected: no active property offer.',
          completedTrade: false,
          handlingMinutes: 0,
        };
      }

      const res = buyCommodity(state, {
        commodityId: next.commodityId,
        quantity: next.quantity,
        unitPriceCents: next.currentOfferCents,
        sellerId: npc.id,
        sellerName: `${npc.firstName} ${npc.lastName}`,
        brokerNpcId: npc.id,
        propertyId: next.propertyId,
        counterpartyAccountId: next.counterpartyAccountId ?? undefined,
        expectedOfferId: next.offerId ?? undefined,
        expectedOfferVersion: next.offerVersion ?? undefined,
        allowNegotiatedPriceOverride: true,
        requirePropertyOffer: true,
        isUnderground: next.isUnderground,
        heatImpact: next.heatImpact,
        onCredit: useCredit,
        txId: settlementTxId,
      });
      if (!res.ok) {
        const isStaleOffer =
          res.message.includes('stale') ||
          res.message.includes('exhausted') ||
          res.message.includes('replaced') ||
          res.message.includes('expired') ||
          res.message.includes('closed');
        if (isStaleOffer) {
          next.status = 'rejected';
          next.npcDialogue = `"Too late—that lot already moved off the dock. ${res.message}"`;
        } else {
          next.npcDialogue = `"Check your pockets and your warehouse space first—${res.message}"`;
        }
        return {
          session: next,
          outcomeMessage: res.message,
          completedTrade: false,
          handlingMinutes: 0,
        };
      }

      const handlingMinutes = res.handlingMinutes ?? 0;
      if (handlingMinutes > 0 && !state.prison.isImprisoned) {
        advanceTradeClockMinutes(state, handlingMinutes);
      }

      next.status = 'accepted';
      next.settled = true;
      next.handlingMinutes = handlingMinutes;
      next.npcDialogue = useCredit
        ? `"Fine. Seven days, eight percent. Don't make me send someone to find you."`
        : `"Pleasure doing clean business, ${state.player.firstName}. We'll talk again."`;
      npc.learnedDealsCount += 1;
      npc.partnerReliabilityEstimate = clamp(npc.partnerReliabilityEstimate + 6, 0, 100);
      rel.familiarity = clamp(rel.familiarity + 7, 0, 100);
      rel.trust = clamp(rel.trust + 6, -100, 100);
      rel.respect = clamp(rel.respect + 4, -100, 100);
      rel.lastInteractionDay = state.day;
      rel.lastChangeReason = `Closed wholesale purchase at ${formatCents(next.currentOfferCents)}/unit.`;
      addNPCMemory(npc, {
        day: state.day,
        category: 'deal_success',
        summary: `Closed ${next.quantity}x ${next.commodityId} deal for ${formatCents(next.currentOfferCents * next.quantity)}.`,
        emotionalImpact: 10,
        importance: 45,
        confidence: 100,
        sourceNpcId: 'player',
        financialImpactCents: next.currentOfferCents * next.quantity,
      });
      return {
        session: next,
        outcomeMessage: res.message,
        completedTrade: true,
        handlingMinutes,
      };
    }

    if (next.kind === 'trade_sell' && next.commodityId) {
      if (!next.propertyId) {
        next.status = 'rejected';
        next.npcDialogue = `"That purchase order isn't on the board anymore."`;
        return {
          session: next,
          outcomeMessage: 'Negotiation rejected: no active buyer offer.',
          completedTrade: false,
          handlingMinutes: 0,
        };
      }

      const res = sellCommodity(state, {
        commodityId: next.commodityId,
        quantity: next.quantity,
        unitPriceCents: next.currentOfferCents,
        buyerId: npc.id,
        buyerName: `${npc.firstName} ${npc.lastName}`,
        propertyId: next.propertyId,
        counterpartyAccountId: next.counterpartyAccountId ?? undefined,
        expectedOfferId: next.offerId ?? undefined,
        expectedOfferVersion: next.offerVersion ?? undefined,
        allowNegotiatedPriceOverride: true,
        requirePropertyOffer: true,
        isUnderground: next.isUnderground,
        heatImpact: next.heatImpact,
        txId: settlementTxId,
      });
      if (!res.ok) {
        const isStaleOffer =
          res.message.includes('stale') ||
          res.message.includes('exhausted') ||
          res.message.includes('replaced') ||
          res.message.includes('expired') ||
          res.message.includes('closed');
        if (isStaleOffer) {
          next.status = 'rejected';
          next.npcDialogue = `"That order's already filled. ${res.message}"`;
        } else {
          next.npcDialogue = `"We can't close that delivery right now—${res.message}"`;
        }
        return {
          session: next,
          outcomeMessage: res.message,
          completedTrade: false,
          handlingMinutes: 0,
        };
      }

      const handlingMinutes = res.handlingMinutes ?? 0;
      if (handlingMinutes > 0 && !state.prison.isImprisoned) {
        advanceTradeClockMinutes(state, handlingMinutes);
      }

      next.status = 'accepted';
      next.settled = true;
      next.handlingMinutes = handlingMinutes;
      next.npcDialogue = `"Good stock. Here's your cash—counted twice."`;
      npc.learnedDealsCount += 1;
      rel.familiarity = clamp(rel.familiarity + 7, 0, 100);
      rel.trust = clamp(rel.trust + 5, -100, 100);
      rel.respect = clamp(rel.respect + 5, -100, 100);
      rel.lastInteractionDay = state.day;
      rel.lastChangeReason = `Delivered ${next.quantity} units as agreed.`;
      addNPCMemory(npc, {
        day: state.day,
        category: 'deal_success',
        summary: `Bought ${next.quantity}x ${next.commodityId} from player.`,
        emotionalImpact: 9,
        importance: 42,
        confidence: 100,
        sourceNpcId: 'player',
        financialImpactCents: next.currentOfferCents * next.quantity,
      });
      return {
        session: next,
        outcomeMessage: res.message,
        completedTrade: true,
        handlingMinutes,
      };
    }

    if (next.kind === 'credit_request') {
      const loanAmount = next.currentOfferCents;
      const approvalScore =
        rel.trust * 1.4 +
        rel.respect * 0.8 +
        negSkill * 0.6 +
        npc.partnerReliabilityEstimate * 0.4 -
        npc.personality.caution * 0.7 -
        rel.resentment * 1.2;

      if (approvalScore < 28) {
        next.status = 'rejected';
        next.npcDialogue = `"Too much risk for me right now. Come back when our ledger has more history."`;
        return {
          session: next,
          outcomeMessage: 'Credit request declined.',
          completedTrade: false,
          handlingMinutes: 0,
        };
      }

      // Lender must actually possess liquid cash (or organization backing) to issue a loan
      let lenderAccount: FinancialAccountId | null = null;
      if (npc.cashCents >= loanAmount) {
        lenderAccount = `npc:${npc.id}`;
      } else if (
        npc.organizationId &&
        state.organizations[npc.organizationId] &&
        state.organizations[npc.organizationId].treasuryCents >= loanAmount
      ) {
        lenderAccount = `org:${npc.organizationId}`;
      }

      if (!lenderAccount) {
        next.status = 'rejected';
        next.npcDialogue = `"I don't have ${formatCents(loanAmount)} liquid cash on hand to lend today."`;
        return {
          session: next,
          outcomeMessage: `${npc.firstName} lacks liquid cash to fund this loan.`,
          completedTrade: false,
          handlingMinutes: 0,
        };
      }

      const creditorEntity = resolveCreditorEntityFromAccount(
        state,
        lenderAccount,
        npc.id,
        `${npc.firstName} ${npc.lastName}`
      );
      const loanContractId = `loan_${creditorEntity.creditorId}_${state.day}_${state.debts.length + 1}`;
      const tx = executeTransfer(state, {
        txId: settlementTxId,
        sourceAccount: creditorEntity.creditorAccountId,
        destinationAccount: 'player_cash',
        amountCents: loanAmount,
        category: 'credit_issued',
        associatedEntityId: creditorEntity.creditorId,
        associatedEntityName: creditorEntity.creditorName,
        contractOrEventId: loanContractId,
        description: `7-day loan funded by ${creditorEntity.creditorName} (arranged via ${npc.firstName} ${npc.lastName})`,
      });
      if (!tx.ok) {
        next.status = 'rejected';
        next.npcDialogue = `"My cash drawer is short today."`;
        return {
          session: next,
          outcomeMessage: tx.reason ?? 'Loan funding failed.',
          completedTrade: false,
          handlingMinutes: 0,
        };
      }

      const dueDay = state.day + 7;
      state.debts.push({
        id: `debt_loan_${state.day}_${state.debts.length + 1}`,
        creditorId: creditorEntity.creditorId,
        creditorName: creditorEntity.creditorName,
        creditorAccountId: creditorEntity.creditorAccountId,
        representativeNpcId: npc.id,
        associatedTransactionId: tx.entry?.txId ?? null,
        debtorId: 'player',
        debtorName: `${state.player.firstName} ${state.player.lastName}`,
        obligationType: 'personal_loan',
        contractOrLeaseId: loanContractId,
        principalCents: loanAmount,
        accruedChargesCents: 0,
        paymentsReceivedCents: 0,
        remainingCents: loanAmount,
        interestBpsWeekly: 800,
        originalDueDay: dueDay,
        mostRecentDueDay: dueDay,
        dueDay,
        nextReviewDay: dueDay,
        reason: `Negotiated cash credit from ${creditorEntity.creditorName}`,
        termsSummary: `Unsecured cash loan (8%/wk past Day ${dueDay})`,
        collateralAssetId: null,
        missedPayments: 0,
        enforcementStage: 'current',
        status: 'active',
      });
      reconcilePlayerDebtAccount(state);
      rel.personalObligation = clamp(rel.personalObligation - 20, -100, 100);
      next.status = 'accepted';
      next.settled = true;
      next.npcDialogue = `"Here's ${formatCents(loanAmount)} in twenties. Due in seven days at eight points. Keep your word."`;
      return {
        session: next,
        outcomeMessage: `Received ${formatCents(loanAmount)} credit from ${creditorEntity.creditorName}.`,
        completedTrade: true,
        handlingMinutes: 0,
      };
    }

    if (next.kind === 'debt_extension') {
      const debt = state.debts.find(
        (d) =>
          d.status === 'active' &&
          (d.creditorId === npc.id || d.representativeNpcId === npc.id)
      );
      if (!debt) {
        next.status = 'rejected';
        next.npcDialogue = `"You don't have an active marker on my desk."`;
        return {
          session: next,
          outcomeMessage: 'No active debt with this contact.',
          completedTrade: false,
          handlingMinutes: 0,
        };
      }

      const extensionFee = next.currentOfferCents;
      const approvalScore =
        rel.trust * 1.1 + negSkill * 0.8 + npc.personality.patience * 0.4 - rel.resentment * 1.1;
      if (approvalScore < 18) {
        next.status = 'rejected';
        next.npcDialogue = `"No extensions. Settle what you owe on the date we wrote down."`;
        return {
          session: next,
          outcomeMessage: `${npc.firstName} refused a debt extension.`,
          completedTrade: false,
          handlingMinutes: 0,
        };
      }

      if (extensionFee > 0) {
        const creditorAccount = resolveDebtCreditorAccountId(state, debt);
        const tx = executeTransfer(state, {
          txId: settlementTxId,
          sourceAccount: 'player_cash',
          destinationAccount: creditorAccount,
          amountCents: extensionFee,
          category: 'debt_repayment',
          associatedEntityId: debt.creditorId,
          associatedEntityName: debt.creditorName,
          contractOrEventId: debt.contractOrLeaseId ?? debt.id,
          description: `7-day debt extension fee to ${debt.creditorName}`,
        });
        if (!tx.ok) {
          next.npcDialogue = `"You don't even have ${formatCents(extensionFee)} cash for the extension fee."`;
          return {
            session: next,
            outcomeMessage: tx.reason ?? 'Insufficient cash.',
            completedTrade: false,
            handlingMinutes: 0,
          };
        }
      }

      debt.dueDay = Math.max(debt.dueDay, state.day) + 7;
      debt.mostRecentDueDay = debt.dueDay;
      debt.nextReviewDay = debt.dueDay;
      rel.resentment = Math.max(0, rel.resentment - 6);
      next.status = 'accepted';
      next.settled = true;
      next.npcDialogue = `"Fair enough. Your marker is moved to Day ${debt.dueDay}. Don't miss twice."`;
      return {
        session: next,
        outcomeMessage: `Extended debt with ${debt.creditorName} to Day ${debt.dueDay}.`,
        completedTrade: true,
        handlingMinutes: 0,
      };
    }
  }

  // Action === 'counter'
  const proposal = ensureIntCents(proposedUnitCents ?? next.currentOfferCents);
  const ratio =
    next.kind === 'trade_buy'
      ? (next.initialAskCents - proposal) / Math.max(1, next.initialAskCents)
      : (proposal - next.initialAskCents) / Math.max(1, next.initialAskCents);

  // Max concession the NPC is willing to grant based on utility factors
  const maxConcession = clamp(
    0.06 +
      (negSkill / 100) * 0.1 +
      (Math.max(0, rel.trust) / 100) * 0.08 +
      (Math.max(0, rel.friendship) / 100) * 0.04 -
      (npc.personality.greed / 100) * 0.07 -
      (npc.personality.pride / 100) * 0.04 +
      (npc.debtsCents > 20000 ? 0.05 : 0),
    0.03,
    0.24
  );

  awardSkillExperience(state, 'negotiation', 1.1);

  // Insultingly greedy counteroffer hurts relationship & ends talks
  if (ratio > maxConcession + 0.18) {
    next.round += 1;
    npc.failedDealsCount += 1;
    rel.resentment = clamp(rel.resentment + 10, 0, 100);
    rel.respect = clamp(rel.respect - 6, -100, 100);
    rel.lastInteractionDay = state.day;
    rel.lastChangeReason = 'Made an insulting lowball counteroffer.';
    addNPCMemory(npc, {
      day: state.day,
      category: 'deal_failed',
      summary: `Player pushed an unreasonable counteroffer (${formatCents(proposal)}).`,
      emotionalImpact: -12,
      importance: 40,
      confidence: 100,
      sourceNpcId: 'player',
      financialImpactCents: 0,
    });

    if (next.round > next.maxRounds || npc.personality.patience < 55) {
      next.status = 'rejected';
      next.npcDialogue = `"You think I fell off a turnip truck? Deal's dead. Come back when you're serious."`;
      return { session: next, outcomeMessage: `${npc.firstName} ended the negotiation.`, completedTrade: false };
    }
    next.npcDialogue = `"That's an insult and you know it. My bottom line isn't charity—try again."`;
    next.npcMoodLabel = getRelationshipLabel(rel);
    return { session: next, outcomeMessage: 'Counteroffer rejected sharply.', completedTrade: false };
  }

  // Acceptable counteroffer
  if (ratio <= maxConcession) {
    next.currentOfferCents = proposal;
    next.npcDialogue = `"Sharp pencil, ${state.player.firstName}. Alright—${formatCents(proposal)} per unit. Shake on it and close the deal."`;
    next.termsSummary = `${next.kind === 'trade_buy' ? 'Purchase' : 'Sell'} ${next.quantity}x @ ${formatCents(proposal)} (${formatCents(proposal * next.quantity)} total)`;
    next.round += 1;
    return {
      session: next,
      outcomeMessage: `${npc.firstName} agreed to ${formatCents(proposal)} per unit! Confirm to finalize.`,
      completedTrade: false,
    };
  }

  // Meet partway counteroffer from NPC
  next.round += 1;
  const concession = maxConcession * 0.75;
  const counterPrice =
    next.kind === 'trade_buy'
      ? ensureIntCents(next.initialAskCents * (1 - concession))
      : ensureIntCents(next.initialAskCents * (1 + concession));

  next.currentOfferCents = counterPrice;
  next.termsSummary = `${next.kind === 'trade_buy' ? 'Purchase' : 'Sell'} ${next.quantity}x @ ${formatCents(counterPrice)} (${formatCents(counterPrice * next.quantity)} total)`;

  if (next.round > next.maxRounds) {
    next.npcDialogue = `"Final number: ${formatCents(counterPrice)} each. I've got other buyers waiting on the phone."`;
  } else {
    next.npcDialogue = `"Can't go that far, I've got overhead too. Meet me at ${formatCents(counterPrice)} and we shake hands."`;
  }

  return {
    session: next,
    outcomeMessage: `${npc.firstName} countered at ${formatCents(counterPrice)} per unit.`,
    completedTrade: false,
  };
}

/**
 * Autonomous NPC utility decision tick executed during daily world simulation.
 * Alpha 0.1.3 Economic Integrity:
 * - Zero arbitrary money generation! Saving money NEVER creates cash.
 * - Every NPC inflow/outflow executes through executeTransfer() against a real funded
 *   business, organization, commodity market, or explicit external labor/consumer sector.
 * - Includes realistic stochastic variance so disciplined families (Moretti, Bellini)
 *   participate dynamically instead of freezing in a deterministic saveUtility rut.
 */
export function runAutonomousNPCDecisions(state: WorldState, rng: SeededRNG): number {
  let familyDevelopments = 0;
  const npcList = Object.values(state.npcs).filter((n) => n.status === 'active');

  for (let i = 0; i < 6; i++) {
    const npc = rng.pick(npcList);
    if (!npc) continue;

    // Balanced utility scoring with daily situational variance (fixes Moretti/Bellini rut)
    const tradeUtility =
      npc.personality.greed * 0.45 +
      npc.personality.ambition * 0.42 -
      npc.personality.caution * 0.15 +
      rng.int(-16, 16);
    const saveUtility =
      npc.personality.caution * 0.45 +
      npc.personality.discipline * 0.35 +
      (npc.debtsCents > 0 ? 32 : 0) +
      rng.int(-14, 14);
    const familyUtility = npc.organizationId
      ? npc.personality.loyalty * 0.52 + npc.personality.ambition * 0.38 + rng.int(-14, 14)
      : -100;

    if (familyUtility >= tradeUtility && familyUtility >= saveUtility && npc.organizationId) {
      const org = state.organizations[npc.organizationId];
      if (org) {
        // Funded internal tribute (NPC -> Org) or funded operating stipend (Org -> NPC)
        if (npc.cashCents > 180000) {
          const tribute = Math.min(
            Math.round((npc.cashCents - 150000) * rng.float(0.08, 0.16)),
            35000
          );
          if (tribute >= 2000) {
            const tx = executeTransfer(state, {
              sourceAccount: `npc:${npc.id}`,
              destinationAccount: `org:${org.id}`,
              amountCents: tribute,
              category: 'npc_tribute',
              associatedEntityId: org.id,
              associatedEntityName: org.name,
              description: `${npc.firstName} ${npc.lastName} remitted funded family tribute to ${org.shortName}`,
              recordInPlayerLedger: false,
            });
            if (tx.ok) {
              const hood = state.neighborhoods[npc.neighborhoodId];
              if (hood) {
                hood.familyInfluence[org.id] = clamp((hood.familyInfluence[org.id] ?? 20) + 1, 0, 100);
              }
              familyDevelopments += 1;
              state.simulationLog.unshift({
                id: `log_${state.day}_${state.simulationLog.length + 1}`,
                day: state.day,
                timeLabel: 'Daily Tick',
                actor: `${npc.firstName} ${npc.lastName}`,
                action: `Remitted ${formatCents(tribute)} tribute to ${org.shortName}`,
                rationale: `Funded from personal surplus (${formatCents(npc.cashCents)} remaining); reinforced district standing.`,
              });
            }
          }
        } else if (org.treasuryCents > 500000) {
          const stipend = rng.int(12000, 26000);
          const tx = executeTransfer(state, {
            sourceAccount: `org:${org.id}`,
            destinationAccount: `npc:${npc.id}`,
            amountCents: stipend,
            category: 'npc_income',
            associatedEntityId: org.id,
            associatedEntityName: org.name,
            description: `${org.shortName} paid funded operational stipend to ${npc.firstName} ${npc.lastName}`,
            recordInPlayerLedger: false,
          });
          if (tx.ok) {
            familyDevelopments += 1;
            state.simulationLog.unshift({
              id: `log_${state.day}_${state.simulationLog.length + 1}`,
              day: state.day,
              timeLabel: 'Daily Tick',
              actor: `${npc.firstName} ${npc.lastName}`,
              action: `Drew ${formatCents(stipend)} stipend from ${org.shortName}`,
              rationale: `Organization funded operational allowance directly from treasury.`,
            });
          }
        }
      }
    } else if (tradeUtility >= saveUtility) {
      // 1. Check if NPC owns a profitable open business with surplus operating cash -> funded dividend
      const ownedBiz = Object.values(state.businesses).find(
        (b) => b.ownerId === npc.id && b.isOpen && b.operatingFundsCents > 220000
      );
      if (ownedBiz) {
        const draw = Math.min(35000, Math.round((ownedBiz.operatingFundsCents - 180000) * 0.25));
        if (draw >= 2500) {
          executeTransfer(state, {
            sourceAccount: `biz:${ownedBiz.id}`,
            destinationAccount: `npc:${npc.id}`,
            amountCents: draw,
            category: 'business_owner_draw',
            associatedEntityId: ownedBiz.id,
            associatedEntityName: ownedBiz.name,
            description: `${npc.firstName} ${npc.lastName} drew funded profit from ${ownedBiz.name}`,
            recordInPlayerLedger: false,
          });
          state.simulationLog.unshift({
            id: `log_${state.day}_${state.simulationLog.length + 1}`,
            day: state.day,
            timeLabel: 'Daily Tick',
            actor: `${npc.firstName} ${npc.lastName}`,
            action: `Drew ${formatCents(draw)} profit from ${ownedBiz.name}`,
            rationale: `Funded business surplus distributed to owner account.`,
          });
          continue;
        }
      }

      // 2. Civic / legal / law-enforcement salaried roles earn explicit tracked external wages
      const isSalariedCivic =
        npc.roleCategory === 'detective' ||
        npc.roleCategory === 'federal_agent' ||
        npc.roleCategory === 'judge' ||
        npc.roleCategory === 'lawyer' ||
        npc.roleCategory === 'guard';
      if (isSalariedCivic) {
        const salary =
          npc.roleCategory === 'judge' || npc.roleCategory === 'lawyer'
            ? rng.int(14000, 22000)
            : rng.int(8500, 13000);
        executeTransfer(state, {
          sourceAccount: 'external_labor_market',
          destinationAccount: `npc:${npc.id}`,
          amountCents: salary,
          category: 'npc_income',
          associatedEntityId: npc.id,
          associatedEntityName: `${npc.firstName} ${npc.lastName}`,
          description: `External salaried compensation (${npc.occupation})`,
          recordInPlayerLedger: false,
        });
        continue;
      }

      // 3. Otherwise execute a real, funded market purchase against finite supply
      const comm = rng.pick(Object.values(state.market));
      const qty = rng.int(1, 3);
      const askPrice = getMarketSellQuoteCents(state, comm.id);
      const cost = ensureIntCents(qty * askPrice);
      if (comm.availableSupply >= qty && npc.cashCents >= cost + 50000) {
        const tx = executeTransfer(state, {
          sourceAccount: `npc:${npc.id}`,
          destinationAccount: `market:${comm.id}`,
          amountCents: cost,
          category: 'trade_purchase',
          associatedEntityId: comm.id,
          associatedEntityName: comm.name,
          description: `${npc.firstName} ${npc.lastName} bought ${qty}x ${comm.name}`,
          recordInPlayerLedger: false,
        });
        if (tx.ok) {
          comm.availableSupply = Math.max(0, comm.availableSupply - qty);
          comm.recentDemand = (comm.recentDemand ?? 0) + qty;
          state.simulationLog.unshift({
            id: `log_${state.day}_${state.simulationLog.length + 1}`,
            day: state.day,
            timeLabel: 'Daily Tick',
            actor: `${npc.firstName} ${npc.lastName}`,
            action: `Bought ${qty}x ${comm.name} (${formatCents(cost)})`,
            rationale: `Funded wholesale acquisition at ask quote ${formatCents(askPrice)}.`,
          });
        }
      } else if (comm.availableSupply < qty) {
        comm.attemptedDemand = (comm.attemptedDemand ?? 0) + qty;
      }
    } else {
      // Save / debt-service action: NEVER creates money!
      if (npc.debtsCents > 0 && npc.cashCents >= 5000) {
        const pay = Math.min(npc.debtsCents, Math.round(npc.cashCents * 0.15));
        if (pay > 0) {
          const tx = executeTransfer(state, {
            sourceAccount: `npc:${npc.id}`,
            destinationAccount: 'external_landlords',
            amountCents: pay,
            category: 'debt_repayment',
            associatedEntityId: npc.id,
            associatedEntityName: `${npc.firstName} ${npc.lastName}`,
            description: `${npc.firstName} ${npc.lastName} paid down personal debt`,
            recordInPlayerLedger: false,
          });
          if (tx.ok) {
            npc.debtsCents = Math.max(0, ensureIntCents(npc.debtsCents - pay));
          }
        }
      } else if (npc.cashCents > 35000) {
        // Realistic modest daily personal living spending (explicitly tracked external outflow)
        const livingSpend = rng.int(2200, 5200);
        executeTransfer(state, {
          sourceAccount: `npc:${npc.id}`,
          destinationAccount: 'external_consumer_sector',
          amountCents: livingSpend,
          category: 'bills',
          associatedEntityId: npc.id,
          associatedEntityName: `${npc.firstName} ${npc.lastName}`,
          description: `${npc.firstName} ${npc.lastName} personal household expenses`,
          recordInPlayerLedger: false,
        });
      }
    }
  }

  // Refresh expired property trade offers using live market quotes, real stock backing & capacity limits
  for (const prop of Object.values(state.properties)) {
    if (!prop.merchandiseStock) prop.merchandiseStock = {};

    if (prop.activeOffer && prop.activeOffer.expiresDay < state.day) {
      prop.activeOffer = null;
    }
    const linkedBiz = prop.businessId ? state.businesses[prop.businessId] : null;
    if (linkedBiz && !linkedBiz.isOpen) {
      prop.activeOffer = null;
      syncPropertyStorageUsed(state, prop);
      continue;
    }

    // Organic retail/wholesale sell-through of non-reserved merchandise stock (keeps buyer storage healthy)
    for (const [cidKey, storedQty] of Object.entries(prop.merchandiseStock)) {
      const cid = cidKey as CommodityId;
      if (!storedQty || storedQty <= 0) continue;
      const lockedByOffer =
        prop.activeOffer?.side === 'sell_to_player' && prop.activeOffer.commodityId === cid;
      if (lockedByOffer) continue;
      const sellThrough = Math.min(storedQty, 1);
      const remaining = storedQty - sellThrough;
      if (remaining <= 0) {
        delete prop.merchandiseStock[cid];
      } else {
        prop.merchandiseStock[cid] = remaining;
      }
    }
    syncPropertyStorageUsed(state, prop);

    if (
      !prop.activeOffer &&
      (prop.category === 'warehouse' ||
        prop.category === 'grocery_store' ||
        prop.category === 'restaurant' ||
        prop.category === 'bar' ||
        prop.category === 'docks')
    ) {
      if (rng.chance(0.45)) {
        const candidateCommodities: CommodityId[] =
          prop.category === 'grocery_store'
            ? ['produce', 'olive_oil']
            : prop.category === 'restaurant' || prop.category === 'bar'
              ? ['olive_oil', 'spirits', 'produce']
              : prop.category === 'docks'
                ? ['lumber', 'auto_parts']
                : ['untaxed_cigarettes', 'olive_oil', 'lumber', 'spirits', 'watch_lots'];
        const cId = rng.pick(candidateCommodities);
        const comm = state.market[cId];
        const isSellToPlayer = prop.category === 'warehouse' || prop.category === 'docks';

        // Realistic spread-aware pricing: prevents instant risk-free Spot Market flipping while
        // preserving genuine cross-district hauling & negotiation margins.
        const priceFactor = isSellToPlayer ? rng.float(0.95, 1.05) : rng.float(1.01, 1.11);
        const unitPrice = ensureIntCents(comm.currentPriceCents * priceFactor);

        // Identify real funded counterparty account
        let counterpartyAccountId: FinancialAccountId = 'external_consumer_sector';
        if (linkedBiz) {
          counterpartyAccountId = `biz:${linkedBiz.id}`;
        } else if (prop.ownerId.startsWith('org_')) {
          counterpartyAccountId = `org:${prop.ownerId}`;
        } else if (prop.ownerId.startsWith('npc_')) {
          counterpartyAccountId = `npc:${prop.ownerId}`;
        } else if (prop.managerNpcId && state.npcs[prop.managerNpcId]) {
          counterpartyAccountId = `npc:${prop.managerNpcId}`;
        }

        let qty = rng.int(3, 7);
        let stockSource: 'business_input' | 'property_merchandise' | undefined;

        if (!isSellToPlayer) {
          // Ensure buyer actually has funds AND free physical storage room!
          const buyerFunds = getAccountBalanceCents(state, counterpartyAccountId);
          const maxAffordableQty = unitPrice > 0 ? Math.floor((buyerFunds * 0.7) / unitPrice) : 0;
          const freeRoom = getPropertyAvailableReceiveCapacity(state, prop, cId);
          const maxBuyQty = Math.min(maxAffordableQty, freeRoom);
          if (maxBuyQty < 1) continue;
          qty = Math.min(qty, maxBuyQty);
        } else {
          // Back sell_to_player wholesale offers with real physical stock (existing property stock
          // or finite market supply transferred into property merchandiseStock — never phantom goods!)
          if (linkedBiz && linkedBiz.inputCommodityId === cId && linkedBiz.inputStock > linkedBiz.inputUnitsPerDay) {
            const surplus = linkedBiz.inputStock - linkedBiz.inputUnitsPerDay;
            qty = Math.min(qty, surplus);
            stockSource = 'business_input';
          } else {
            const existingMerch = prop.merchandiseStock[cId] ?? 0;
            const needMore = Math.max(0, qty - existingMerch);
            const freeRoom = getPropertyAvailableReceiveCapacity(state, prop, cId);
            const transferFromMarket = Math.min(needMore, comm.availableSupply, freeRoom);
            if (transferFromMarket > 0) {
              comm.availableSupply -= transferFromMarket;
              prop.merchandiseStock[cId] = existingMerch + transferFromMarket;
              syncPropertyStorageUsed(state, prop);
            }
            const availablePhysical = prop.merchandiseStock[cId] ?? 0;
            if (availablePhysical < 1) continue;
            qty = Math.min(qty, availablePhysical);
            stockSource = 'property_merchandise';
          }
        }

        prop.activeOffer = {
          id: `offer_${prop.id}_${state.day}`,
          offerVersion: state.day,
          commodityId: cId,
          side: isSellToPlayer ? 'sell_to_player' : 'buy_from_player',
          quantityAvailable: qty,
          unitPriceCents: unitPrice,
          expiresDay: state.day + rng.int(2, 4),
          brokerNpcId: prop.managerNpcId ?? 'npc_romano_broker',
          counterpartyAccountId,
          stockSource,
          isUnderground: comm.isRestricted,
          heatImpact: comm.isRestricted ? rng.int(6, 11) : 0,
          note: isSellToPlayer
            ? `Wholesale lot available directly at ${prop.name}.`
            : `${prop.name} seeking funded local delivery.`,
        };
      }
    }
  }

  if (state.simulationLog.length > GAME_CONFIG.maxSimLogRecords) {
    state.simulationLog.length = GAME_CONFIG.maxSimLogRecords;
  }

  return familyDevelopments;
}
