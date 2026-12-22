import {dailyCircles} from "./social";
/**
 * Authoritative Time Engine, Offline Progression, Police & Justice System,
 * Playable Prison World, Newspaper Generator, and Character Legacy.
 */

import { BACKGROUNDS, GAME_CONFIG, HOUSING_TIERS } from './config';
import { processExpiredContractsAndPromises } from './contracts';
import {
  awardSkillExperience,
  processDailyBusinesses,
  updateMarketPrices,
} from './economy';
import {
  computeTrackedWorldSupplyCents,
  ensureIntCents,
  executeTransfer,
  formatCents,
  getPlayerNetWorthCents,
  getUpcomingObligationsBreakdown,
  reconcilePlayerDebtAccount,
  recordOrConsolidateArrears,
  registerTimeAdvancer,
  settleObligationFromLiquidFunds,
} from './money';
import { addNPCMemory, runAutonomousNPCDecisions } from './npcEngine';
import { SeededRNG } from './rng';
import type {
  NewspaperEdition,
  OfflineReturnSummary,
  PoliceCase,
  PrisonState,
  WorldState,
} from './types';
import {
  type CharacterCreationInput,
  formatChicagoDate,
  formatClockTime,
  makeDefaultSkills,
} from './worldGen';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Generates an authentic edition of THE CHICAGO RECORD from actual simulation state.
 */
export function generateDailyNewspaper(state: WorldState, rng: SeededRNG): NewspaperEdition {
  const editionNumber = state.newspapers.length + 1;

  // Find biggest price mover in the real economy
  const commodities = Object.values(state.market);
  let topMover = commodities[0];
  let maxPctDiff = 0;
  for (const c of commodities) {
    const pct = Math.abs(c.currentPriceCents - c.previousPriceCents) / Math.max(1, c.previousPriceCents);
    if (pct >= maxPctDiff) {
      maxPctDiff = pct;
      topMover = c;
    }
  }
  const rose = topMover.currentPriceCents >= topMover.previousPriceCents;

  // Check if there was a recent arrest/court ruling or notable neighborhood shift
  const activeCase = state.policeCases.find(
    (c) => c.status === 'convicted' || c.status === 'arrested_awaiting_trial' || c.status === 'warrant_issued'
  );
  const topHood = rng.pick(Object.values(state.neighborhoods));

  const leadArticle = activeCase
    ? {
        id: `art_${state.day}_lead`,
        headline:
          activeCase.status === 'convicted'
            ? `COOK COUNTY COURT SENTENCES SUSPECT IN ${activeCase.locationName.toUpperCase()} CASE`
            : `CPD FILES CHARGES FOLLOWING ${activeCase.locationName.toUpperCase()} INVESTIGATION`,
        subhead: `${activeCase.assignedDetectiveName} cites documentary records and witness interviews.`,
        body: `City investigators confirmed today that Case #${activeCase.caseNumber} has moved to ${activeCase.status.replace(/_/g, ' ')}. Court observers noted heightened scrutiny on unlicensed freight across Chicago.`,
        category: 'courts' as const,
        neighborhoodName: 'The Loop',
      }
    : {
        id: `art_${state.day}_lead`,
        headline: `${topMover.name.toUpperCase()} ${rose ? 'CLIMBS' : 'EASES'} TO ${formatCents(topMover.currentPriceCents)} ON CHICAGO EXCHANGES`,
        subhead: `Supply sits at ${topMover.availableSupply} units against citywide demand of ${topMover.currentDemand}.`,
        body: `Wholesale brokers along Fulton Market and Wentworth Avenue adjusted morning quotes after active trading moved ${topMover.name} to ${formatCents(topMover.currentPriceCents)} per ${topMover.unitLabel}. Independent merchants are recalculating weekly margins.`,
        category: 'business' as const,
        neighborhoodName: 'West Loop',
      };

  const secondaryArticles = [
    {
      id: `art_${state.day}_sec1`,
      headline: `${topHood.name.toUpperCase()} MERCHANTS REPORT ${topHood.commercialDemand >= 70 ? 'BRISK' : 'CAUTIOUS'} FOOT TRAFFIC`,
      subhead: `Average neighborhood rent index holds near ${formatCents(topHood.rentLevelCents)} per day.`,
      body: `${topHood.recentIncident} Civic leaders estimate unemployment in ${topHood.name} at ${topHood.unemploymentPct}%, with police presence steady.`,
      category: 'city' as const,
      neighborhoodName: topHood.name,
    },
    {
      id: `art_${state.day}_sec2`,
      headline: `COOK COUNTY REAL ESTATE LEDGER NOTES ACTIVE COMMERCIAL BIDS`,
      subhead: `Five established neighborhood syndicates remain quiet amid municipal tax reviews.`,
      body: `While Loop brokerage houses continue to dominate office leases, West Side warehouses and Pilsen grocers remain closely watched by local buyers.`,
      category: 'property' as const,
      neighborhoodName: 'The Loop',
    },
  ];

  return {
    editionNumber,
    day: state.day,
    dateLabel: formatChicagoDate(state.day),
    leadArticle,
    secondaryArticles,
  };
}

/**
 * Police investigation & legal progression driven strictly by real heat/evidence — never magical police omniscience.
 */
function processPoliceAndCourts(state: WorldState, rng: SeededRNG): void {
  // Open an investigation only if player generated real heat from underground activity
  const openCases = state.policeCases.filter(
    (c) => c.status === 'open_investigation' || c.status === 'warrant_issued' || c.status === 'arrested_awaiting_trial'
  );

  if (state.player.heat >= 24 && openCases.length === 0 && !state.prison.isImprisoned) {
    const chance = (state.player.heat - 20) / 140;
    if (rng.chance(chance)) {
      const detective = state.npcs['npc_detective_keller'];
      const hood = state.neighborhoods[state.player.currentNeighborhoodId];
      const newCase: PoliceCase = {
        id: `case_${state.day}_${state.policeCases.length + 1}`,
        caseNumber: `CPD-86-${(1040 + state.policeCases.length * 17).toString()}`,
        incidentTitle: 'Unlicensed Freight & Tax Evasion Inquiry',
        incidentDay: state.day,
        locationPropertyId: 'prop_west_loop_depot',
        locationName: hood?.name ?? 'West Loop',
        assignedDetectiveId: detective?.id ?? 'npc_detective_keller',
        assignedDetectiveName: detective ? `Det. ${detective.firstName} ${detective.lastName}` : 'Det. Raymond Keller',
        suspectId: 'player',
        evidenceStrength: Math.min(55, Math.round(state.player.heat * 0.75)),
        witnessCount: rng.int(1, 2),
        investigationProgress: 25,
        status: 'open_investigation',
        bailCents: 65000,
        bailPaid: false,
        trialDay: null,
        sentenceDays: 0,
        evidenceNotes: [
          `Day ${state.day}: Informant tip linked off-manifest cartons in ${hood?.name ?? 'West Loop'} to local buyer.`,
        ],
      };
      state.policeCases.unshift(newCase);
      state.notifications.unshift({
        id: `notif_case_${newCase.id}`,
        day: state.day,
        timeLabel: '9:00 AM',
        sender: 'Neighborhood Rumor',
        subject: 'Detectives Asking Questions About Recent Cargo',
        body: `Word reached you that ${newCase.assignedDetectiveName} opened inquiry ${newCase.caseNumber}. Lay low, retain defense counsel in the Loop, and avoid restricted cargo.`,
        category: 'legal',
        read: false,
        urgent: true,
      });
    }
  }

  // Advance active investigations
  for (const pc of state.policeCases) {
    if (pc.status === 'open_investigation') {
      const progressGain = state.player.heat > 15 ? rng.int(12, 24) : rng.int(3, 9);
      pc.investigationProgress = clamp(pc.investigationProgress + progressGain, 0, 100);
      if (state.player.heat > 30) {
        pc.evidenceStrength = clamp(pc.evidenceStrength + rng.int(6, 14), 0, 100);
        pc.evidenceNotes.push(`Day ${state.day}: Detective corroborated additional freight receipts.`);
      }

      if (pc.investigationProgress >= 100) {
        if (pc.evidenceStrength >= 48) {
          pc.status = 'warrant_issued';
          pc.bailCents = ensureIntCents(45000 + pc.evidenceStrength * 900);
          pc.trialDay = state.day + 3;
          state.notifications.unshift({
            id: `notif_warrant_${pc.id}_${state.day}`,
            day: state.day,
            timeLabel: '10:30 AM',
            sender: 'Cook County Clerk of Court',
            subject: `ARREST WARRANT ISSUED — ${pc.caseNumber}`,
            body: `A warrant has been issued under ${pc.caseNumber} (${pc.incidentTitle}). Retain a defense lawyer in People and post bail (${formatCents(pc.bailCents)}) or face trial on Day ${pc.trialDay}.`,
            category: 'legal',
            read: false,
            urgent: true,
          });
        } else {
          pc.status = 'dismissed';
          pc.evidenceNotes.push(`Day ${state.day}: Insufficient admissible evidence; prosecutor declined charges.`);
          state.notifications.unshift({
            id: `notif_dismiss_${pc.id}_${state.day}`,
            day: state.day,
            timeLabel: '2:00 PM',
            sender: 'Cook County Clerk of Court',
            subject: `Inquiry Closed — ${pc.caseNumber}`,
            body: `Case ${pc.caseNumber} was closed for lack of corroborating evidence.`,
            category: 'legal',
            read: false,
            urgent: false,
          });
        }
      }
    } else if (pc.status === 'warrant_issued' && pc.trialDay && state.day >= pc.trialDay) {
      resolveCourtTrial(state, pc, rng);
    } else if (pc.status === 'arrested_awaiting_trial' && pc.trialDay && state.day >= pc.trialDay) {
      resolveCourtTrial(state, pc, rng);
    }
  }
}

export function retainDefenseAttorney(
  state: WorldState,
  lawyerNpcId: string
): { ok: boolean; message: string } {
  const lawyer = state.npcs[lawyerNpcId];
  if (!lawyer || lawyer.roleCategory !== 'lawyer') {
    return { ok: false, message: 'Selected contact is not a licensed attorney.' };
  }
  const retainer = lawyer.id === 'npc_lawyer_goldstein' ? 45000 : 22000;
  const tx = executeTransfer(state, {
    sourceAccount: 'player_cash',
    destinationAccount: `npc:${lawyer.id}`,
    amountCents: retainer,
    category: 'legal_fee',
    associatedEntityId: lawyer.id,
    associatedEntityName: `${lawyer.firstName} ${lawyer.lastName}, Esq.`,
    description: `Legal defense retainer paid to ${lawyer.firstName} ${lawyer.lastName}`,
  });
  if (!tx.ok) return { ok: false, message: tx.reason ?? 'Insufficient cash for retainer.' };

  state.player.activeAttorneyNpcId = lawyer.id;
  lawyer.knownByPlayer = true;
  lawyer.relationshipToPlayer.familiarity = clamp(lawyer.relationshipToPlayer.familiarity + 18, 0, 100);
  lawyer.relationshipToPlayer.trust = clamp(lawyer.relationshipToPlayer.trust + 10, -100, 100);
  return {
    ok: true,
    message: `Retained ${lawyer.firstName} ${lawyer.lastName}, Esq. for ${formatCents(retainer)}.`,
  };
}

/**
 * Post Cook County bail on an active arrest warrant (uses cash + bank funds via balanced ledger).
 * Posting bail keeps the player out of pre-trial lockup and improves courtroom standing.
 */
export function postBail(
  state: WorldState,
  caseId: string
): { ok: boolean; message: string } {
  const pc = state.policeCases.find(
    (c) => c.id === caseId && (c.status === 'warrant_issued' || c.status === 'arrested_awaiting_trial')
  );
  if (!pc) return { ok: false, message: 'No active warrant or bail-eligible case found.' };
  if (pc.bailPaid) return { ok: false, message: `Bail has already been posted on ${pc.caseNumber}.` };

  const bail = ensureIntCents(pc.bailCents);
  const available = state.accounts.player_cash + state.accounts.player_bank;
  if (available < bail) {
    return {
      ok: false,
      message: `Insufficient cash & bank balance for ${formatCents(bail)} bail bond.`,
    };
  }

  const fromCash = Math.min(state.accounts.player_cash, bail);
  const fromBank = bail - fromCash;

  if (fromCash > 0) {
    executeTransfer(state, {
      sourceAccount: 'player_cash',
      destinationAccount: 'external_municipal_court',
      amountCents: fromCash,
      category: 'bail_bond',
      associatedEntityId: pc.id,
      associatedEntityName: 'Cook County Clerk of Court',
      contractOrEventId: pc.caseNumber,
      description: `Bail bond posted on ${pc.caseNumber} (cash)`,
    });
  }
  if (fromBank > 0) {
    executeTransfer(state, {
      sourceAccount: 'player_bank',
      destinationAccount: 'external_municipal_court',
      amountCents: fromBank,
      category: 'bail_bond',
      associatedEntityId: pc.id,
      associatedEntityName: 'Cook County Clerk of Court',
      contractOrEventId: pc.caseNumber,
      description: `Bail bond posted on ${pc.caseNumber} (bank)`,
    });
  }

  pc.bailPaid = true;
  pc.evidenceNotes.push(`Day ${state.day}: Defendant posted ${formatCents(bail)} appearance bond.`);
  state.player.stress = clamp(state.player.stress - 10, 0, 100);
  state.player.milestones.unshift({
    day: state.day,
    title: `Posted Bail — ${pc.caseNumber}`,
    detail: `Secured pre-trial release for ${formatCents(bail)} ahead of Day ${pc.trialDay ?? state.day} hearing.`,
  });

  return {
    ok: true,
    message: `Posted ${formatCents(bail)} bail on ${pc.caseNumber}. Courtroom standing improved ahead of trial.`,
  };
}

export function resolveCourtTrial(state: WorldState, pc: PoliceCase, rng: SeededRNG): void {
  const hasTopLawyer = state.player.activeAttorneyNpcId === 'npc_lawyer_goldstein';
  const hasLawyer = Boolean(state.player.activeAttorneyNpcId);
  const bailBonus = pc.bailPaid ? 14 : 0;
  const defenseStrength =
    (hasTopLawyer ? 34 : hasLawyer ? 22 : 6) +
    bailBonus +
    Math.round(state.player.skills.legal.value * 0.4) +
    Math.round(state.player.publicReputation * 0.2);

  const convictionScore = pc.evidenceStrength - defenseStrength + rng.int(-12, 12);

  if (convictionScore < 26) {
    pc.status = 'acquitted';
    pc.evidenceNotes.push(`Day ${state.day}: Acquitted before Judge Whittaker.`);
    state.player.heat = Math.max(0, state.player.heat - 20);
    state.notifications.unshift({
      id: `notif_acquit_${pc.id}`,
      day: state.day,
      timeLabel: '3:00 PM',
      sender: 'Cook County Criminal Court',
      subject: `ACQUITTED — ${pc.caseNumber}`,
      body: `The court found insufficient proof on ${pc.caseNumber}. You walk free, though Detective Keller remains watchful.`,
      category: 'legal',
      read: false,
      urgent: true,
    });
    return;
  }

  // Convicted — enter playable Cook County Penitentiary!
  pc.status = 'convicted';
  const baseSentence = clamp(Math.round((convictionScore - 15) / 10) + 3, 3, 10); // gameplay-scaled 3..10 days
  pc.sentenceDays = baseSentence;
  enterPrison(state, pc);
}

/**
 * Transitions the player into the playable Cook County Penitentiary secondary world.
 */
export function enterPrison(state: WorldState, pc: PoliceCase): void {
  pc.status = 'convicted';
  state.prison = {
    isImprisoned: true,
    caseId: pc.id,
    facilityName: 'Cook County Penitentiary',
    entryDay: state.day,
    sentenceDays: Math.max(2, pc.sentenceDays),
    daysServed: 0,
    goodBehaviorScore: 50,
    commissaryCents: Math.min(15000, state.accounts.player_cash),
    inmateRespect: Math.min(75, 20 + Math.round(state.player.streetReputation * 0.5)),
    guardStanding: 50,
    routinesCompletedToday: 0,
    requiredRoutinesPerDay: 2,
    paroleEligibleDay: state.day + Math.max(2, Math.ceil(pc.sentenceDays * 0.65)),
    paroleHearingPending: false,
    lastActivityNote: `Booked into Cell Block B under Case #${pc.caseNumber}. Complete daily routines to progress your sentence.`,
    activeArea: 'cell_block',
  };
  state.player.heat = Math.max(0, state.player.heat - 35);
  state.player.employment = null; // lost outside civilian shift job
  state.player.milestones.unshift({
    day: state.day,
    title: 'Incarcerated — Cook County Penitentiary',
    detail: `Sentenced to ${pc.sentenceDays} days on ${pc.caseNumber}.`,
  });
  state.notifications.unshift({
    id: `notif_prison_${state.day}`,
    day: state.day,
    timeLabel: '4:00 PM',
    sender: 'Illinois Dept. of Corrections',
    subject: `Commitment Order — ${pc.sentenceDays} Days`,
    body: `You have been remanded to Cook County Penitentiary for ${pc.sentenceDays} days. Complete daily prison routines, maintain conduct, and attend parole review. Chicago continues outside.`,
    category: 'legal',
    read: false,
    urgent: true,
  });
}

/**
 * Perform a meaningful activity inside Cook County Penitentiary.
 * Offline time alone never completes a prison sentence; active routines are required.
 */
export function performPrisonRoutine(
  state: WorldState,
  action: 'workshop' | 'yard' | 'library' | 'cafeteria' | 'visitation' | 'commissary' | 'parole_hearing'
): { ok: boolean; message: string; released?: boolean } {
  if (!state.prison.isImprisoned) {
    return { ok: false, message: 'You are not imprisoned.' };
  }
  const p: PrisonState = state.prison;

  if (action === 'parole_hearing') {
    if (p.daysServed < Math.max(2, Math.ceil(p.sentenceDays * 0.6))) {
      return { ok: false, message: 'Not yet eligible for parole review. Serve more of your sentence.' };
    }
    const lawyerBonus = state.player.activeAttorneyNpcId ? 20 : 0;
    const score = p.goodBehaviorScore + p.guardStanding * 0.4 + lawyerBonus;
    if (score >= 78) {
      releaseFromPrison(state, 'Parole granted for exemplary institutional conduct.');
      return { ok: true, message: 'Parole Board approved early release! You are back on the streets of Chicago.', released: true };
    }
    p.lastActivityNote = 'Parole Board deferred release. Maintain good conduct and complete workshop shifts.';
    return { ok: false, message: p.lastActivityNote };
  }

  if (action === 'commissary') {
    const cost = 800; // $8 commissary pack
    if (p.commissaryCents < cost) {
      return { ok: false, message: 'Insufficient commissary balance ($8 required). Work a Laundry/Workshop shift.' };
    }
    p.commissaryCents -= cost;
    state.player.stress = Math.max(0, state.player.stress - 14);
    state.player.health = Math.min(100, state.player.health + 8);
    p.activeArea = 'commissary';
    p.lastActivityNote = 'Purchased coffee, writing paper, and soap at the Commissary (-$8).';
    return { ok: true, message: p.lastActivityNote };
  }

  if (action === 'workshop') {
    p.activeArea = 'workshop';
    p.commissaryCents = ensureIntCents(p.commissaryCents + GAME_CONFIG.prisonWorkshopWageCents);
    p.goodBehaviorScore = clamp(p.goodBehaviorScore + 6, 0, 100);
    p.guardStanding = clamp(p.guardStanding + 4, 0, 100);
    state.player.fatigue = clamp(state.player.fatigue + 18, 0, 100);
    awardSkillExperience(state, 'discipline', 1.8);
    awardSkillExperience(state, 'mechanical', 1.2);
    p.routinesCompletedToday += 1;
    p.lastActivityNote = `Completed metal-shop shift. Earned ${formatCents(GAME_CONFIG.prisonWorkshopWageCents)} commissary pay.`;
  } else if (action === 'yard') {
    p.activeArea = 'yard';
    p.inmateRespect = clamp(p.inmateRespect + 5, 0, 100);
    state.player.health = clamp(state.player.health + 5, 0, 100);
    state.player.fatigue = clamp(state.player.fatigue + 14, 0, 100);
    awardSkillExperience(state, 'endurance', 1.9);
    p.routinesCompletedToday += 1;
    p.lastActivityNote = 'Exercised in the recreation yard and exchanged neighborhood news with inmates.';
  } else if (action === 'library') {
    p.activeArea = 'library';
    p.goodBehaviorScore = clamp(p.goodBehaviorScore + 5, 0, 100);
    state.player.stress = clamp(state.player.stress - 8, 0, 100);
    awardSkillExperience(state, 'legal', 2.0);
    awardSkillExperience(state, 'accounting', 1.4);
    const dante = state.npcs['npc_prison_inmate_dante'];
    if (dante) {
      dante.knownByPlayer = true;
      dante.relationshipToPlayer.familiarity = clamp(dante.relationshipToPlayer.familiarity + 8, 0, 100);
      dante.relationshipToPlayer.trust = clamp(dante.relationshipToPlayer.trust + 4, -100, 100);
    }
    p.routinesCompletedToday += 1;
    p.lastActivityNote = 'Studied Illinois statutes and accounting manuals with Old Dante in the library.';
  } else if (action === 'cafeteria') {
    p.activeArea = 'cafeteria';
    state.player.fatigue = clamp(state.player.fatigue - 10, 0, 100);
    p.inmateRespect = clamp(p.inmateRespect + 3, 0, 100);
    p.routinesCompletedToday += 1;
    p.lastActivityNote = 'Took evening meal in the mess hall and listened to South Side street updates.';
  } else if (action === 'visitation') {
    p.activeArea = 'visitation';
    state.player.stress = clamp(state.player.stress - 12, 0, 100);
    p.routinesCompletedToday += 1;
    p.lastActivityNote = 'Spoke through the visitation glass about outside business and legal status.';
  }

  // Completing required daily routines advances one prison day and simulates the outside Chicago world!
  if (p.routinesCompletedToday >= p.requiredRoutinesPerDay) {
    p.routinesCompletedToday = 0;
    p.daysServed += 1;
    advanceSimulationTime(state, 24 * 60); // outside world keeps living!

    if (p.daysServed >= p.sentenceDays) {
      releaseFromPrison(state, 'Sentence served in full.');
      return {
        ok: true,
        message: 'Sentence completed! The steel gates open onto California Avenue—you are free.',
        released: true,
      };
    }
  }

  return { ok: true, message: p.lastActivityNote, released: false };
}

function releaseFromPrison(state: WorldState, reason: string): void {
  const remainingCommissary = state.prison.commissaryCents;
  if (remainingCommissary > 0) {
    executeTransfer(state, {
      sourceAccount: 'external_labor_market',
      destinationAccount: 'player_cash',
      amountCents: remainingCommissary,
      category: 'prison_wage',
      associatedEntityId: 'prop_cook_penitentiary',
      associatedEntityName: 'Cook County Penitentiary',
      description: 'Prison commissary balance paid upon release',
    });
  }
  state.prison.isImprisoned = false;
  state.prison.caseId = null;
  state.prison.commissaryCents = 0;
  state.player.milestones.unshift({
    day: state.day,
    title: 'Released from Cook County Penitentiary',
    detail: reason,
  });
  state.notifications.unshift({
    id: `notif_release_${state.day}`,
    day: state.day,
    timeLabel: formatClockTime(state.hour, state.minute),
    sender: 'Cook County Penitentiary',
    subject: 'Discharge Certificate Issued',
    body: `${reason} Your outside accounts, properties, and Chicago relationships await.`,
    category: 'legal',
    read: false,
    urgent: true,
  });
}

/**
 * Process recurring daily bills, rent, debt interest, kick-up checks, market updates,
 * autonomous NPCs, police cases, and daily newspaper — guaranteed to run ONCE per day!
 */
function runSingleDayTick(
  state: WorldState,
  rng: SeededRNG,
  options?: { isOfflineCatchUp?: boolean }
): {
  businessProfitCents: number;
  payrollCents: number;
  rentCents: number;
  familyDevelopments: number;
} {
  // Reset daily practice counters for diminishing returns
  for (const skill of Object.values(state.player.skills)) {
    skill.practiceCountToday = 0;
  }

  // 1. Update dynamic supply & demand markets
  updateMarketPrices(state, rng);

  // 2. Process all owned & NPC businesses
  const bizRes = processDailyBusinesses(state, rng);

  // 3. Process player daily housing rent + living + upkeep using the SINGLE AUTHORITATIVE forecast
  let rentPaid = 0;
  if (!state.prison.isImprisoned) {
    const breakdown = getUpcomingObligationsBreakdown(state);
    const rentDue = breakdown.rentCents;
    const livingAndUpkeepDue = breakdown.livingCents + breakdown.upkeepCents;
    const totalDue = breakdown.nightlyTotalCents;

    const tierCfg = HOUSING_TIERS[state.player.housingTier ?? 'walkup_apartment'];
    if (tierCfg && tierCfg.dailyStressDelta !== 0) {
      state.player.stress = clamp(state.player.stress + tierCfg.dailyStressDelta, 0, 100);
    }

    // Settle nightly obligations from combined liquid funds (cash first, then bank) in deterministic order:
    // 1. Housing rent (external_landlords), 2. Living expenses & possession upkeep (external_consumer_sector).
    // Record arrears ONLY for the truly unpaid portion of each obligation.
    let rentArrears = null;
    let unpaidRentCents = 0;
    let unpaidLivingCents = 0;

    if (rentDue > 0) {
      const rentSettlement = settleObligationFromLiquidFunds(state, {
        amountCents: rentDue,
        destinationAccount: 'external_landlords',
        category: 'rent',
        associatedEntityId: state.player.residencePropertyId,
        associatedEntityName: 'Kowalczyk Realty',
        description: `Daily housing rent (${formatCents(rentDue)})`,
      });
      rentPaid += rentSettlement.paidCents;
      unpaidRentCents = rentSettlement.unpaidCents;
    }

    if (livingAndUpkeepDue > 0) {
      const livingSettlement = settleObligationFromLiquidFunds(state, {
        amountCents: livingAndUpkeepDue,
        destinationAccount: 'external_consumer_sector',
        category: 'bills',
        associatedEntityId: 'chicago_living',
        associatedEntityName: 'Chicago Living & Upkeep',
        description: `Daily living expenses (${formatCents(breakdown.livingCents)})${
          breakdown.upkeepCents > 0 ? ` & upkeep (${formatCents(breakdown.upkeepCents)})` : ''
        }`,
      });
      rentPaid += livingSettlement.paidCents;
      unpaidLivingCents = livingSettlement.unpaidCents;
    }

    if (unpaidRentCents === 0 && totalDue > 0) {
      state.player.missedRentDays = 0;
    }

    if (unpaidRentCents > 0 || unpaidLivingCents > 0) {
      if (unpaidRentCents > 0) {
        state.player.missedRentDays += 1;
        state.player.stress = clamp(state.player.stress + 8, 0, 100);
        rentArrears = recordOrConsolidateArrears(state, {
          debtorId: 'player',
          debtorName: `${state.player.firstName} ${state.player.lastName}`,
          creditorId: 'external_landlords',
          creditorName: 'Kowalczyk Realty',
          creditorAccountId: 'external_landlords',
          obligationType: 'rent_arrears',
          contractOrLeaseId: `lease_${state.player.residencePropertyId}`,
          amountCents: unpaidRentCents,
          interestBpsWeekly: 400,
          dueDay: state.day + 4,
          reason: `Consolidated residential rent arrears (${state.player.missedRentDays} missed days)`,
          termsSummary: 'Unsecured residential lease arrears (4%/wk)',
        });
      } else {
        state.player.stress = clamp(state.player.stress + 4, 0, 100);
      }

      if (unpaidLivingCents > 0) {
        recordOrConsolidateArrears(state, {
          debtorId: 'player',
          debtorName: `${state.player.firstName} ${state.player.lastName}`,
          creditorId: 'external_consumer_sector',
          creditorName: 'Neighborhood Utilities & Tab',
          creditorAccountId: 'external_consumer_sector',
          obligationType: 'living_arrears',
          contractOrLeaseId: 'living_tab_player',
          amountCents: unpaidLivingCents,
          interestBpsWeekly: 300,
          dueDay: state.day + 5,
          reason: `Consolidated unpaid living & upkeep tab`,
          termsSummary: 'Unsecured local merchant & utility arrears (3%/wk)',
        });
      }

      // Staged landlord eviction progression (configurable in GAME_CONFIG.evictionSchedule)
      const sched = GAME_CONFIG.evictionSchedule;
      const missed = state.player.missedRentDays;
      if (!state.pendingDecisions) state.pendingDecisions = [];

      if (rentArrears) {
        if (missed === sched.reminderDays) {
          rentArrears.enforcementStage = 'reminder';
          state.notifications.unshift({
            id: `notif_rent_reminder_${state.day}`,
            day: state.day,
            timeLabel: '8:30 AM',
            sender: 'Kowalczyk Realty',
            subject: 'Rent Reminder — Account Past Due',
            body: `Your residential rent balance is ${formatCents(rentArrears.remainingCents)}. Please settle promptly to avoid formal notice.`,
            category: 'financial',
            read: false,
            urgent: false,
          });
        } else if (missed === sched.formalNoticeDays) {
          rentArrears.enforcementStage = 'formal_notice';
          state.player.publicReputation = Math.max(0, state.player.publicReputation - 3);
          state.notifications.unshift({
            id: `notif_rent_formal_${state.day}`,
            day: state.day,
            timeLabel: '9:00 AM',
            sender: 'Kowalczyk Realty',
            subject: 'FORMAL NOTICE TO CURE RENT ARREARS',
            body: `You are ${missed} days behind (${formatCents(rentArrears.remainingCents)} owed). Pay down arrears or move to lower-cost housing before lease termination.`,
            category: 'financial',
            read: false,
            urgent: true,
          });
        } else if (missed === sched.paymentDemandDays) {
          rentArrears.enforcementStage = 'payment_demand';
          state.player.publicReputation = Math.max(0, state.player.publicReputation - 4);
          state.notifications.unshift({
            id: `notif_rent_demand_${state.day}`,
            day: state.day,
            timeLabel: '9:30 AM',
            sender: 'Kowalczyk Realty',
            subject: 'FINAL PAYMENT DEMAND BEFORE LEASE REVIEW',
            body: `Final demand for ${formatCents(rentArrears.remainingCents)}. Failure to cure within 4 days will trigger lease termination and relocation.`,
            category: 'financial',
            read: false,
            urgent: true,
          });
        } else if (missed === sched.negotiationWindowDays) {
          rentArrears.enforcementStage = 'negotiation_window';
          if (
            !state.pendingDecisions.some(
              (pd) => pd.category === 'housing_eviction' && !pd.resolved
            )
          ) {
            state.pendingDecisions.unshift({
              id: `dec_eviction_${state.day}`,
              dayCreated: state.day,
              deadlineDay: state.day + Math.max(1, sched.evictionDays - sched.negotiationWindowDays),
              category: 'housing_eviction',
              title: 'Lease Termination Notice — Action Required',
              summary: `Kowalczyk Realty demands payment on ${formatCents(rentArrears.remainingCents)} rent arrears. Settle debt, sell possessions for cash, or downsize to South Branch Boarding Room ($16/day) before eviction.`,
              relatedEntityId: rentArrears.id,
              resolved: false,
            });
          }
          state.notifications.unshift({
            id: `notif_rent_window_${state.day}`,
            day: state.day,
            timeLabel: '10:00 AM',
            sender: 'Kowalczyk Realty',
            subject: '48-HOUR EVICTION & NEGOTIATION WINDOW',
            body: `You have 48 hours to settle ${formatCents(rentArrears.remainingCents)}, liquidate possessions, or voluntarily downsize to the South Branch Boarding Room before eviction.`,
            category: 'financial',
            read: false,
            urgent: true,
          });
        } else if (
          missed >= sched.evictionDays &&
          !options?.isOfflineCatchUp &&
          (state.player.housingTier ?? 'walkup_apartment') !== 'boarding_room'
        ) {
          // Execute real staged lease termination & eviction (unpaid debt preserved; unrelated assets untouched)
          rentArrears.enforcementStage = 'terminated';
          rentArrears.status = 'defaulted';
          state.player.evictedCount = (state.player.evictedCount ?? 0) + 1;
          state.player.housingTier = 'boarding_room';
          const boarding = HOUSING_TIERS.boarding_room;
          state.player.dailyRentCents = boarding.fixedDailyRentCents ?? GAME_CONFIG.boardingRoomDailyRentCents;
          state.player.baseStorageCapacity = boarding.storageCapacity;
          state.player.publicReputation = Math.max(0, state.player.publicReputation - 8);
          state.player.stress = clamp(state.player.stress + 15, 0, 100);

          const resProp = state.properties[state.player.residencePropertyId];
          if (resProp) {
            resProp.occupancyPct = 0;
            resProp.name = boarding.name;
            resProp.dailyRentCents = state.player.dailyRentCents;
            resProp.description = `${boarding.description} (Relocated following lease termination.)`;
          }

          for (const pd of state.pendingDecisions) {
            if (pd.category === 'housing_eviction') pd.resolved = true;
          }

          state.player.milestones.unshift({
            day: state.day,
            title: 'Evicted — Lease Terminated',
            detail: `Removed from walk-up after ${missed} unpaid days (${formatCents(rentArrears.remainingCents)} arrears retained). Relocated to South Branch Boarding Room ($16/day).`,
          });
          state.notifications.unshift({
            id: `notif_evicted_${state.day}`,
            day: state.day,
            timeLabel: '12:00 PM',
            sender: 'Kowalczyk Realty',
            subject: 'LEASE TERMINATED — EVICTION EXECUTED',
            body: `Your apartment lease has been terminated for ${missed} days of non-payment. You have been relocated to the South Branch Boarding Room ($16/day, 6 storage units). Your ${formatCents(rentArrears.remainingCents)} arrears remain owed.`,
            category: 'financial',
            read: false,
            urgent: true,
          });
        }
      }
    }
  }

  // 4. Bank interest (integer cents from explicit external_bank_interest sector)
  if (state.accounts.player_bank >= 10000) {
    const interest = Math.floor((state.accounts.player_bank * GAME_CONFIG.bankDailyInterestBps) / 10000);
    if (interest > 0) {
      executeTransfer(state, {
        sourceAccount: 'external_bank_interest',
        destinationAccount: 'player_bank',
        amountCents: interest,
        category: 'bank_transfer',
        associatedEntityId: 'bank_first_chicago',
        associatedEntityName: 'First Continental Bank',
        description: 'Daily bank deposit interest',
      });
    }
  }

  // 5. Weekly check (every 7th day): Debt interest + Secured collateral enforcement + Kick-Up
  const currentWeek = Math.floor((state.day - 1) / 7) + 1;
  if (currentWeek > state.scheduled.lastWeeklyTickWeek) {
    state.scheduled.lastWeeklyTickWeek = currentWeek;

    for (const debt of state.debts) {
      if (debt.status === 'paid') continue;
      if (state.day > debt.dueDay) {
        debt.missedPayments += 1;
        const interest = Math.max(
          500,
          Math.round((debt.remainingCents * debt.interestBpsWeekly) / 10000)
        );
        debt.remainingCents = ensureIntCents(debt.remainingCents + interest);
        debt.accruedChargesCents = ensureIntCents((debt.accruedChargesCents ?? 0) + interest);

        // Secured debt collateral repossession ONLY on explicitly pledged collateralAssetId
        if (
          debt.obligationType === 'secured_loan' &&
          debt.collateralAssetId &&
          debt.missedPayments >= 3 &&
          debt.status !== 'defaulted'
        ) {
          debt.status = 'defaulted';
          debt.enforcementStage = 'defaulted';
          const pIdx = state.player.possessions.findIndex((p) => p.id === debt.collateralAssetId);
          if (pIdx !== -1) {
            const seized = state.player.possessions.splice(pIdx, 1)[0];
            const creditValue = Math.round(seized.purchaseValueCents * 0.65);
            debt.remainingCents = Math.max(0, ensureIntCents(debt.remainingCents - creditValue));
            debt.paymentsReceivedCents = ensureIntCents((debt.paymentsReceivedCents ?? 0) + creditValue);
            if (debt.remainingCents <= 0) debt.status = 'paid';
            state.notifications.unshift({
              id: `notif_repo_${debt.id}_${state.day}`,
              day: state.day,
              timeLabel: '11:00 AM',
              sender: debt.creditorName,
              subject: `COLLATERAL REPOSSESSED — ${seized.name}`,
              body: `Following default on secured note ${debt.contractOrLeaseId ?? debt.id}, pledged collateral ${seized.name} was repossessed and credited ${formatCents(creditValue)} against your balance.`,
              category: 'financial',
              read: false,
              urgent: true,
            });
          }
        }

        const creditor = state.npcs[debt.representativeNpcId ?? debt.creditorId];
        if (creditor) {
          creditor.relationshipToPlayer.trust = clamp(creditor.relationshipToPlayer.trust - 12, -100, 100);
          creditor.relationshipToPlayer.resentment = clamp(creditor.relationshipToPlayer.resentment + 15, 0, 100);
          creditor.relationshipToPlayer.lastChangeReason = 'Overdue debt remained unpaid.';
          addNPCMemory(creditor, {
            day: state.day,
            category: 'unpaid_debt',
            summary: `Missed payment on ${formatCents(debt.remainingCents)} debt.`,
            emotionalImpact: -18,
            importance: 75,
            confidence: 100,
            sourceNpcId: 'player',
            financialImpactCents: -debt.remainingCents,
          });
        }
      }
    }
    reconcilePlayerDebtAccount(state);

    // Evaluate weekly family kick-up obligation
    if (state.player.organizationId && state.player.weeklyKickUpCents > 0) {
      const shortfall = state.player.weeklyKickUpCents - state.player.kickUpPaidThisWeekCents;
      const org = state.organizations[state.player.organizationId];
      if (shortfall > 0 && org) {
        state.player.missedKickUpWeeks += 1;
        state.player.streetReputation = Math.max(0, state.player.streetReputation - 8);
        const boss = state.npcs[org.bossNpcId];
        if (boss) {
          boss.relationshipToPlayer.trust = clamp(boss.relationshipToPlayer.trust - 18, -100, 100);
          boss.relationshipToPlayer.resentment = clamp(boss.relationshipToPlayer.resentment + 20, 0, 100);
          addNPCMemory(boss, {
            day: state.day,
            category: 'unpaid_debt',
            summary: `Came up short ${formatCents(shortfall)} on weekly kick-up envelope.`,
            emotionalImpact: -24,
            importance: 85,
            confidence: 100,
            sourceNpcId: 'player',
            financialImpactCents: -shortfall,
          });
        }
        state.notifications.unshift({
          id: `notif_kickup_short_${state.day}`,
          day: state.day,
          timeLabel: '9:00 AM',
          sender: org.name,
          subject: 'SHORT ENVELOPE — WEEKLY KICK-UP',
          body: `You came up ${formatCents(shortfall)} short on your weekly envelope to ${org.name}. Leadership has noted the shortfall.`,
          category: 'organization',
          read: false,
          urgent: true,
        });
      } else if (org) {
        state.player.weeksPaidKickUp = (state.player.weeksPaidKickUp ?? 0) + 1;
        // Each full envelope makes good one earlier short week, so a miss never blocks promotion for life.
        state.player.missedKickUpWeeks = Math.max(0, state.player.missedKickUpWeeks - 1);
      }
      // Reset weekly counter for new week
      state.player.kickUpPaidThisWeekCents = 0;
    }
  }

  // 6. Natural heat decay, overnight rest recovery & expired contract/promise enforcement
  state.player.heat = Math.max(0, state.player.heat - GAME_CONFIG.heatDecayPerDay);
  state.player.fatigue = Math.max(0, state.player.fatigue - 22);
  state.player.stress = Math.max(0, state.player.stress - 4);
  processExpiredContractsAndPromises(state);

  // 7. Autonomous NPC decision engine
  const familyDevelopments = runAutonomousNPCDecisions(state, rng);
  dailyCircles(state);

  // 8. Police & Justice checks
  processPoliceAndCourts(state, rng);

  // 9. Publish daily edition of THE CHICAGO RECORD (once per day)
  if (state.scheduled.lastNewspaperDay < state.day) {
    state.scheduled.lastNewspaperDay = state.day;
    const edition = generateDailyNewspaper(state, rng);
    state.newspapers.unshift(edition);
    if (state.newspapers.length > GAME_CONFIG.maxNewspaperArchive) {
      state.newspapers.length = GAME_CONFIG.maxNewspaperArchive;
    }
  }

  // Bound notification list
  if (state.notifications.length > 60) {
    state.notifications.length = 60;
  }

  return {
    businessProfitCents: bizRes.playerProfitCents,
    payrollCents: bizRes.playerPayrollCents,
    rentCents: rentPaid,
    familyDevelopments,
  };
}

/**
 * Advances authoritative simulation time by `deltaGameMinutes` and executes all crossed
 * daily/weekly scheduled ticks in exact chronological order without duplicates.
 */
export function advanceSimulationTime(
  state: WorldState,
  deltaGameMinutes: number,
  options?: { isOfflineCatchUp?: boolean }
): {
  daysCrossed: number;
  businessProfitCents: number;
  payrollCents: number;
  rentCents: number;
  familyDevelopments: number;
} {
  const safeMinutes = Math.max(0, Math.floor(deltaGameMinutes));
  if (safeMinutes === 0) {
    return { daysCrossed: 0, businessProfitCents: 0, payrollCents: 0, rentCents: 0, familyDevelopments: 0 };
  }

  const rng = new SeededRNG(state.rngState);
  let totalBizProfit = 0;
  let totalPayroll = 0;
  let totalRent = 0;
  let totalFamilyDev = 0;
  let daysCrossed = 0;

  let remaining = safeMinutes;
  while (remaining > 0) {
    const minutesUntilMidnight = (24 - state.hour) * 60 - state.minute;
    const step = Math.min(remaining, Math.max(1, minutesUntilMidnight));
    remaining -= step;
    state.totalMinutesElapsed += step;

    const totalDayMins = state.hour * 60 + state.minute + step;
    const dayRoll = Math.floor(totalDayMins / 1440);
    const remMins = totalDayMins % 1440;
    state.hour = Math.floor(remMins / 60);
    state.minute = remMins % 60;

    if (dayRoll > 0) {
      state.day += dayRoll;
      daysCrossed += dayRoll;
      if (state.scheduled.lastDailyTickDay < state.day) {
        state.scheduled.lastDailyTickDay = state.day;
        const res = runSingleDayTick(state, rng, options);
        totalBizProfit += res.businessProfitCents;
        totalPayroll += res.payrollCents;
        totalRent += res.rentCents;
        totalFamilyDev += res.familyDevelopments;
      }
    }
  }

  state.rngState = rng.getState();
  return {
    daysCrossed,
    businessProfitCents: totalBizProfit,
    payrollCents: totalPayroll,
    rentCents: totalRent,
    familyDevelopments: totalFamilyDev,
  };
}

/**
 * Rest at the player's apartment to recover fatigue and stress cleanly.
 */
export function restAtApartment(state: WorldState, hours = 8): { ok: boolean; message: string } {
  if (state.prison.isImprisoned) {
    return { ok: false, message: 'Use Cook County Penitentiary routines while serving your sentence.' };
  }
  const safeHours = clamp(Math.round(hours), 2, 12);
  advanceSimulationTime(state, safeHours * 60);
  state.player.fatigue = Math.max(0, state.player.fatigue - safeHours * 9);
  state.player.stress = Math.max(0, state.player.stress - safeHours * 2);
  state.player.health = Math.min(100, state.player.health + 4);
  return {
    ok: true,
    message: `Rested ${safeHours} hours at ${state.properties[state.player.residencePropertyId]?.name ?? 'home'}. Fatigue lowered to ${state.player.fatigue}%.`,
  };
}

/**
 * Self-study or neighborhood training action (uses real time, fatigue, and diminishing returns).
 */
export function trainSkill(
  state: WorldState,
  skill: 'accounting' | 'negotiation' | 'legal' | 'endurance' | 'observation'
): { ok: boolean; message: string } {
  if (state.prison.isImprisoned) {
    return { ok: false, message: 'Use prison library or yard routines instead.' };
  }
  if (state.player.fatigue >= 85) {
    return { ok: false, message: 'Too fatigued to focus. Rest first.' };
  }
  advanceSimulationTime(state, 120); // 2 hours
  state.player.fatigue = clamp(state.player.fatigue + 12, 0, 100);
  const gained = awardSkillExperience(state, skill, 2.4);
  return {
    ok: true,
    message: `Spent 2 hours practicing ${skill}. Improved by +${gained.toFixed(1)} points.`,
  };
}

/**
 * Offline Catch-Up Processor (Section 28)
 * Default scale: 1 real hour = 1 in-game day (24 in-game mins per real min).
 * Never duplicates events; produces "WHILE YOU WERE AWAY" summary from real simulation data.
 */
export function processOfflineCatchUp(
  state: WorldState,
  nowEpochMs: number
): OfflineReturnSummary | null {
  const elapsedMs = nowEpochMs - state.lastRealTickEpochMs;
  state.lastRealTickEpochMs = nowEpochMs;

  // Ignore tiny gaps (< 2 real minutes)
  if (elapsedMs < 120_000) return null;

  // Do not let offline time automatically finish a prison sentence!
  if (state.prison.isImprisoned) {
    return null;
  }

  const realMinutes = elapsedMs / 60_000;
  const gameMinutesRaw = Math.floor(
    (realMinutes / Math.max(5, state.settings.realMinutesPerGameDay)) * 1440
  );
  const maxMinutes = GAME_CONFIG.maxOfflineCatchupDays * 1440;
  const clampedGameMinutes = Math.min(gameMinutesRaw, maxMinutes);

  if (clampedGameMinutes < 60) return null;

  const unreadBefore = state.notifications.filter((n) => !n.read).length;
  const res = advanceSimulationTime(state, clampedGameMinutes, { isOfflineCatchUp: true });
  const unreadAfter = state.notifications.filter((n) => !n.read).length;

  const elapsedDays = Math.floor(clampedGameMinutes / 1440);
  const elapsedHours = Math.floor((clampedGameMinutes % 1440) / 60);
  const unresolvedDecisions = (state.pendingDecisions ?? []).filter((pd) => !pd.resolved).length;
  const warrants = state.policeCases.filter((c) => c.status === 'warrant_issued').length;
  const upcoming = getUpcomingObligationsBreakdown(state);

  const summary: OfflineReturnSummary = {
    elapsedDays,
    elapsedHours,
    businessProfitCents: res.businessProfitCents,
    payrollCents: res.payrollCents,
    rentCents: res.rentCents,
    newMessagesCount: Math.max(0, unreadAfter - unreadBefore),
    familyDevelopments: res.familyDevelopments,
    pendingDecisions: warrants + unresolvedDecisions,
    highlights: [
      `Chicago moved forward to ${formatChicagoDate(state.day)}.`,
      `Upcoming obligations: ${formatCents(upcoming.totalCents)} (Rent ${formatCents(upcoming.rentCents)} + Living ${formatCents(upcoming.livingCents)}${
        upcoming.upkeepCents > 0 ? ` + Upkeep ${formatCents(upcoming.upkeepCents)}` : ''
      }).`,
      res.businessProfitCents !== 0
        ? `Owned businesses generated net ${formatCents(res.businessProfitCents)}.`
        : 'Markets and neighborhood demand continued shifting.',
    ],
  };

  // Short breaks, such as switching apps for a few minutes, should not interrupt play.
  if (elapsedDays >= 1) state.pendingReturnSummary = summary;
  return summary;
}

/**
 * Trigger a realistic test incident/arrest for Alpha testing or when player submits to a warrant.
 */
export function triggerTestPoliceCaseAndWarrant(state: WorldState): PoliceCase {
  const detective = state.npcs['npc_detective_keller'];
  const pc: PoliceCase = {
    id: `case_audit_${state.day}_${state.policeCases.length + 1}`,
    caseNumber: `CPD-86-${(2080 + state.policeCases.length * 13).toString()}`,
    incidentTitle: 'West Loop Unmanifested Cargo Citation',
    incidentDay: state.day,
    locationPropertyId: 'prop_west_loop_depot',
    locationName: 'West Loop',
    assignedDetectiveId: detective?.id ?? 'npc_detective_keller',
    assignedDetectiveName: detective ? `Det. ${detective.firstName} ${detective.lastName}` : 'Det. Raymond Keller',
    suspectId: 'player',
    evidenceStrength: 68,
    witnessCount: 2,
    investigationProgress: 100,
    status: 'warrant_issued',
    bailCents: 60000,
    bailPaid: false,
    trialDay: state.day + 1,
    sentenceDays: 3,
    evidenceNotes: [
      `Day ${state.day}: Dock ledger mismatch traced to buyer receipt.`,
    ],
  };
  state.policeCases.unshift(pc);
  return pc;
}

/**
 * Archive current character upon permanent death/retirement while preserving the entire Chicago world.
 */
export function archiveCurrentCharacter(state: WorldState, causeOfEnd: string): void {
  state.player.alive = false;
  state.archivedCharacters.unshift({
    name: `${state.player.firstName} ${state.player.lastName}`,
    backgroundId: state.player.backgroundId,
    daysLived: state.day,
    finalRank: state.player.rank,
    finalNetWorthCents: getPlayerNetWorthCents(state),
    causeOfEnd,
  });
}

/**
 * Non-Negotiable Principle #20: Start a new character inside the SAME living Chicago world.
 * Preserves current day, market price history, newspaper archive, family treasuries,
 * territory influence, and NPCs — archiving the outgoing life cleanly to the Hall of Records.
 */
export function continueNewCharacterInExistingWorld(
  state: WorldState,
  input: CharacterCreationInput,
  causeOfEnd = 'Retired from Chicago street life'
): void {
  const outgoingName = `${state.player.firstName} ${state.player.lastName}`;
  archiveCurrentCharacter(state, causeOfEnd);

  // Release outgoing player's commercial deeds back to the Chicago real estate market
  for (const prop of Object.values(state.properties)) {
    if (prop.ownerId === 'player') {
      prop.ownerId = 'city_chicago';
      prop.ownerName = `${outgoingName} Estate`;
      prop.forSale = true;
    }
  }
  for (const biz of Object.values(state.businesses)) {
    if (biz.ownerId === 'player') {
      biz.ownerId = 'city_chicago';
    }
  }

  // Reset personal familiarity/debts/cases for the fresh civilian while keeping NPCs' world history alive
  for (const npc of Object.values(state.npcs)) {
    npc.relationshipToPlayer = {
      familiarity: 0,
      trust: 0,
      respect: 0,
      friendship: 0,
      fear: 0,
      loyalty: 0,
      resentment: 0,
      suspicion: 5,
      financialDependence: 0,
      personalObligation: 0,
      lastInteractionDay: state.day,
      lastChangeReason: 'No direct history with this newcomer yet.',
    };
    npc.learnedDealsCount = 0;
    for(const memory of npc.memories)if(memory.sourceNpcId==="player")memory.reported=true;
    npc.failedDealsCount = 0;
  }

  const bg = BACKGROUNDS[input.backgroundId];
  const homeHood = state.neighborhoods[input.homeNeighborhoodId];
  const dailyRent = homeHood?.rentLevelCents ?? GAME_CONFIG.apartmentDailyRentBaseCents;

  // Reposition rented walk-up apartment to the newcomer's district
  const apt = state.properties['prop_player_apartment'];
  if (apt) {
    apt.name = HOUSING_TIERS.walkup_apartment.name;
    apt.neighborhoodId = input.homeNeighborhoodId;
    apt.address = `Apt 3B · ${homeHood?.name ?? 'West Loop'}`;
    apt.dailyRentCents = dailyRent;
    apt.occupancyPct = 100;
  }

  const startingJobProp = bg.startingJobPropertyId ? state.properties[bg.startingJobPropertyId] : null;
  const startingEmployment =
    startingJobProp?.jobOpening
      ? {
          propertyId: startingJobProp.id,
          employerNpcId: startingJobProp.managerNpcId ?? 'npc_accountant_hale',
          title: startingJobProp.jobOpening.title,
          shiftWageCents: startingJobProp.jobOpening.shiftWageCents,
          shiftHours: startingJobProp.jobOpening.shiftHours,
          fatigueCost: startingJobProp.jobOpening.fatigueCost,
          primarySkill: startingJobProp.jobOpening.primarySkill,
          shiftsCompleted: 0,
        }
      : null;

  const startingCash = ensureIntCents(bg.startingCashCents);
  state.player = {
    id: `player_${state.archivedCharacters.length + 1}`,
    firstName: input.firstName.trim(),
    lastName: input.lastName.trim(),
    nickname: input.nickname.trim(),
    gender: input.gender,
    age: input.age,
    birthYear: GAME_CONFIG.startYear + Math.floor(state.day / 365) - input.age,
    portraitId: input.portraitId,
    backgroundId: input.backgroundId,
    strengthTrait: input.strengthTrait,
    weaknessTrait: input.weaknessTrait,
    homeNeighborhoodId: input.homeNeighborhoodId,
    residencePropertyId: 'prop_player_apartment',
    housingTier: 'walkup_apartment',
    evictedCount: 0,
    currentNeighborhoodId: input.homeNeighborhoodId,
    organizationId: null,
    rank: 'Civilian',
    weeklyKickUpCents: 0,
    kickUpPaidThisWeekCents: 0,
    weeksPaidKickUp: 0,
    missedKickUpWeeks: 0,
    health: 100,
    fatigue: 12,
    stress: 12,
    streetReputation: input.backgroundId === 'family_connection' ? 10 : 3,
    publicReputation: input.backgroundId === 'bookkeeper' ? 18 : 10,
    heat: 0,
    baseStorageCapacity: GAME_CONFIG.basePlayerStorageUnits,
    skills: makeDefaultSkills(bg.skillBonuses),
    employment: startingEmployment,
    possessions: [],
    dailyRentCents: dailyRent,
    rentDueDay: state.day,
    missedRentDays: 0,
    activeAttorneyNpcId: null,
    milestones: [
      {
        day: state.day,
        title: `Entered Living Chicago (Day ${state.day})`,
        detail: `Succeeded ${outgoingName} in ${homeHood?.name ?? 'Chicago'} as ${bg.title}.`,
      },
    ],
    alive: true,
  };

  state.accounts = {
    player_cash: startingCash,
    player_bank: 0,
    player_business_funds: 0,
    player_receivables: 0,
    player_debts: ensureIntCents(bg.startingDebtCents),
  };
  state.inventory = [];
  state.debts =
    bg.startingDebtCents > 0
      ? [
          {
            id: `debt_succ_${state.day}`,
            creditorId: input.backgroundId === 'family_connection' ? 'npc_romano_broker' : 'external_wholesale_producers',
            creditorName: bg.startingDebtCreditor ?? 'Neighborhood Creditor',
            creditorAccountId:
              input.backgroundId === 'family_connection'
                ? 'npc:npc_romano_broker'
                : 'external_wholesale_producers',
            representativeNpcId:
              input.backgroundId === 'family_connection' ? 'npc_romano_broker' : null,
            debtorId: 'player',
            debtorName: `${state.player.firstName} ${state.player.lastName}`,
            obligationType: 'personal_loan',
            contractOrLeaseId: `loan_succ_${state.day}`,
            principalCents: bg.startingDebtCents,
            accruedChargesCents: 0,
            paymentsReceivedCents: 0,
            remainingCents: bg.startingDebtCents,
            interestBpsWeekly: 800,
            originalDueDay: state.day + 7,
            mostRecentDueDay: state.day + 7,
            dueDay: state.day + 7,
            nextReviewDay: state.day + 7,
            reason: 'Starting personal note',
            termsSummary: 'Unsecured personal starting note (8%/wk)',
            collateralAssetId: null,
            missedPayments: 0,
            enforcementStage: 'current',
            status: 'active',
          },
        ]
      : [];
  state.promises = [];
  state.contracts = [];
  state.policeCases = [];
  state.pendingDecisions = [];
  state.prison.isImprisoned = false;
  state.prison.caseId = null;

  // Re-baseline economic reconciliation cleanly after estate reset & successor arrival
  const freshSupply = computeTrackedWorldSupplyCents(state);
  state.economicFlowStats = {
    openingTrackedSupplyCents: freshSupply.totalCents,
    externalInflowsCents: 0,
    externalOutflowsCents: 0,
    inflowsBySector: {},
    outflowsBySector: {},
    totalTransactionsCount: 1,
    rejectedTransactionsCount: 0,
    processedTxIds: [`tx_succ_${state.day}`],
  };

  state.ledger.unshift({
    id: `tx_succ_${state.day}_${state.ledger.length + 1}`,
    txId: `tx_succ_${state.day}`,
    timestampMinutes: state.totalMinutesElapsed,
    day: state.day,
    sourceAccount: 'external_labor_market',
    destinationAccount: 'player_cash',
    amountCents: startingCash,
    category: 'initial_capital',
    associatedEntityId: state.player.id,
    associatedEntityName: `${state.player.firstName} ${state.player.lastName}`,
    description: `New life opening cash (${bg.title}) in ongoing Chicago`,
    status: 'completed',
    playerCashAfterCents: startingCash,
    playerBankAfterCents: 0,
  });

  state.notifications.unshift({
    id: `notif_succ_${state.day}`,
    day: state.day,
    timeLabel: formatClockTime(state.hour, state.minute),
    sender: 'The Chicago Record',
    subject: `${outgoingName} Steps Back — Chicago Moves On`,
    body: `Day ${state.day}: ${outgoingName} retired from active affairs. As ${state.player.firstName} ${state.player.lastName}, you enter the exact same Chicago—families, markets, and past headlines remain intact.`,
    category: 'world',
    read: false,
    urgent: false,
  });
}

// Register authoritative clock advancer for negotiated trades (avoids circular module imports)
registerTimeAdvancer((state, mins) => {
  advanceSimulationTime(state, mins);
});
