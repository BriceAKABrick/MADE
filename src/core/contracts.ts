/**
 * Neighborhood Contracts, Syndicate Assignments & Promises Engine
 * Connects NPCs, real inventory/commodities, time/fatigue, double-entry ledger payouts,
 * episodic memories, and strict deadline consequences (PromiseRecord).
 */

import { awardSkillExperience } from './economy';
import {
  ensureIntCents,
  executeTransfer,
  formatCents,
  getAccountBalanceCents,
  getPropertyAvailableReceiveCapacity,
  syncPropertyStorageUsed,
} from './money';
import { addNPCMemory, canAccessNPC } from './npcEngine';
import { noteTutorialAction } from './tutorial';
import type { ActiveContract, CommodityId, FinancialAccountId, WorldState } from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Resolves the authoritative funding account for a contract issuer.
 * Named simulated issuers (NPCs, their organizations, or their owned businesses) MUST fund
 * payouts from their real accounts — NEVER silently substitute unrelated external_consumer_sector money.
 */
function resolveContractPayerAccount(
  state: WorldState,
  issuerNpcId: string,
  organizationId: string | null,
  rewardCents: number
): FinancialAccountId | null {
  const npc = state.npcs[issuerNpcId];
  const org = organizationId ? state.organizations[organizationId] : null;
  const workProp = npc?.workPropertyId ? state.properties[npc.workPropertyId] : null;
  const linkedBiz =
    workProp?.businessId && state.businesses[workProp.businessId]
      ? state.businesses[workProp.businessId]
      : null;
  const issuerControlledBiz =
    linkedBiz &&
    linkedBiz.isOpen &&
    (linkedBiz.ownerId === npc?.id || linkedBiz.managerNpcId === npc?.id)
      ? linkedBiz
      : null;

  if (org && getAccountBalanceCents(state, `org:${org.id}`) >= rewardCents) {
    return `org:${org.id}`;
  }
  if (
    issuerControlledBiz &&
    getAccountBalanceCents(state, `biz:${issuerControlledBiz.id}`) >= rewardCents
  ) {
    return `biz:${issuerControlledBiz.id}`;
  }
  if (npc && getAccountBalanceCents(state, `npc:${npc.id}`) >= rewardCents) {
    return `npc:${npc.id}`;
  }

  // Named simulated issuer exists but none of their real accounts can fund the contract
  if (npc || org) {
    return null;
  }

  // Only truly untracked external civic clients may draw from external_consumer_sector
  return 'external_consumer_sector';
}

export interface ContractProposal {
  issuerNpcId: string;
  issuerName: string;
  organizationId: string | null;
  kind: ActiveContract['kind'];
  title: string;
  description: string;
  commodityId?: CommodityId;
  requiredQty?: number;
  rewardCents: number;
  heatImpact: number;
  streetRepReward: number;
  publicRepReward: number;
  trustReward: number;
  durationDays: number;
}

/**
 * Deterministically builds a grounded contract proposal from an NPC based on their real
 * occupation, neighborhood, and current live market prices.
 */
export function getAvailableContractForNpc(
  state: WorldState,
  npcId: string
): ContractProposal | null {
  const npc = state.npcs[npcId];
  if (!npc || npc.status !== 'active') return null;

  const access = canAccessNPC(state, npc);
  if (!access.allowed) return null;

  // Don't offer a second simultaneous active contract from the same NPC
  const alreadyHasFromNpc = state.contracts.some(
    (c) => c.issuerNpcId === npcId && c.status === 'active'
  );
  if (alreadyHasFromNpc) return null;

  const issuerName = `${npc.firstName} ${npc.lastName}`;
  const hoodName = state.neighborhoods[npc.neighborhoodId]?.name ?? 'Chicago';

  let proposal: ContractProposal | null = null;

  if (npc.roleCategory === 'broker' || npc.roleCategory === 'business_owner') {
    // Grounded commodity delivery contract priced at a realistic 25-32% premium over live spot
    const commOptions: CommodityId[] =
      npc.roleCategory === 'broker'
        ? ['olive_oil', 'spirits', 'untaxed_cigarettes']
        : ['produce', 'olive_oil', 'auto_parts'];
    const commId = commOptions[(state.day + npc.age) % commOptions.length];
    const comm = state.market[commId];
    const qty = commId === 'untaxed_cigarettes' ? 2 : 3;
    const isRestricted = comm.isRestricted;
    const rewardCents = ensureIntCents(comm.currentPriceCents * qty * (isRestricted ? 1.38 : 1.28));

    proposal = {
      issuerNpcId: npc.id,
      issuerName,
      organizationId: npc.organizationId,
      kind: 'deliver_commodity',
      title: `Deliver ${qty} ${comm.unitLabel}(s) of ${comm.name}`,
      description: `${issuerName} needs ${qty} ${comm.unitLabel}(s) of ${comm.name} delivered in ${hoodName} before Day ${state.day + 3}.`,
      commodityId: commId,
      requiredQty: qty,
      rewardCents,
      heatImpact: isRestricted ? 6 : 0,
      streetRepReward: isRestricted ? 4 : 1,
      publicRepReward: isRestricted ? 0 : 3,
      trustReward: 10,
      durationDays: 3,
    };
  } else if (npc.roleCategory === 'family_member') {
    const isHigh = npc.rank === 'Boss' || npc.rank === 'Underboss' || npc.rank === 'Caporegime';
    const rewardCents = isHigh ? 48000 : 28000;
    proposal = {
      issuerNpcId: npc.id,
      issuerName,
      organizationId: npc.organizationId,
      kind: 'collect_marker',
      title: `Settle ${hoodName} Wholesale Marker`,
      description: `Collect a delinquent wholesale balance in ${hoodName} for ${issuerName} and return the envelope intact (4h, +18 fatigue).`,
      rewardCents,
      heatImpact: 5,
      streetRepReward: isHigh ? 6 : 4,
      publicRepReward: 0,
      trustReward: 12,
      durationDays: 2,
    };
  } else if (npc.roleCategory === 'lawyer') {
    proposal = {
      issuerNpcId: npc.id,
      issuerName,
      organizationId: null,
      kind: 'audit_books',
      title: `Audit Commercial Lease Filings`,
      description: `Review commercial deeds and city tax receipts at ${hoodName} chambers for ${issuerName} (4h, builds accounting & legal).`,
      rewardCents: 24000,
      heatImpact: 0,
      streetRepReward: 0,
      publicRepReward: 4,
      trustReward: 9,
      durationDays: 3,
    };
  }

  if (!proposal) return null;
  // Do not propose contracts the issuer cannot currently fund
  if (!resolveContractPayerAccount(state, proposal.issuerNpcId, proposal.organizationId, proposal.rewardCents)) {
    return null;
  }
  return proposal;
}

/**
 * Accept a contract from an NPC, creating a tracked ActiveContract and PromiseRecord.
 */
export function acceptContractFromNpc(
  state: WorldState,
  npcId: string
): { ok: boolean; message: string; contract?: ActiveContract } {
  if (state.prison.isImprisoned) {
    return { ok: false, message: 'Cannot accept outside contracts while imprisoned.' };
  }

  const activeCount = state.contracts.filter((c) => c.status === 'active').length;
  if (activeCount >= 3) {
    return { ok: false, message: 'You already hold 3 active commitments. Complete one before taking more.' };
  }

  const proposal = getAvailableContractForNpc(state, npcId);
  if (!proposal) {
    return { ok: false, message: 'No open assignment available from this contact right now.' };
  }

  const dueDay = state.day + proposal.durationDays;
  const promiseId = `prom_${state.day}_${state.promises.length + 1}`;
  const contractId = `ctr_${state.day}_${state.contracts.length + 1}`;

  state.promises.unshift({
    id: promiseId,
    npcId: proposal.issuerNpcId,
    description: proposal.title,
    dueDay,
    status: 'open',
    createdDay: state.day,
  });

  const contract: ActiveContract = {
    id: contractId,
    promiseId,
    issuerNpcId: proposal.issuerNpcId,
    issuerName: proposal.issuerName,
    organizationId: proposal.organizationId,
    kind: proposal.kind,
    title: proposal.title,
    description: proposal.description,
    commodityId: proposal.commodityId,
    requiredQty: proposal.requiredQty,
    rewardCents: proposal.rewardCents,
    heatImpact: proposal.heatImpact,
    streetRepReward: proposal.streetRepReward,
    publicRepReward: proposal.publicRepReward,
    trustReward: proposal.trustReward,
    acceptedDay: state.day,
    dueDay,
    status: 'active',
  };

  state.contracts.unshift(contract);
  const npc = state.npcs[npcId];
  if (npc) {
    npc.knownByPlayer = true;
    npc.relationshipToPlayer.familiarity = clamp(npc.relationshipToPlayer.familiarity + 4, 0, 100);
    npc.relationshipToPlayer.lastInteractionDay = state.day;
    npc.relationshipToPlayer.lastChangeReason = `Entrusted you with: ${proposal.title}.`;
  }

  noteTutorialAction(state, 'take_assignment');

  return {
    ok: true,
    message: `Accepted "${proposal.title}" from ${proposal.issuerName} (Due Day ${dueDay}, pays ${formatCents(proposal.rewardCents)}).`,
    contract,
  };
}

/**
 * Fulfill an active contract using real inventory / time / fatigue and settle integer-cent payout.
 */
export function completeContract(
  state: WorldState,
  contractId: string
): { ok: boolean; message: string; hoursSpent: number } {
  if (state.prison.isImprisoned) {
    return { ok: false, message: 'Cannot complete outside contracts from prison.', hoursSpent: 0 };
  }

  const contract = state.contracts.find((c) => c.id === contractId && c.status === 'active');
  if (!contract) {
    return { ok: false, message: 'Active contract not found.', hoursSpent: 0 };
  }

  let hoursSpent = 2;

  // 1. Validate ALL preconditions BEFORE mutating inventory, fatigue, skills, reputation, or promises!
  if (contract.kind === 'deliver_commodity' && contract.commodityId && contract.requiredQty) {
    const comm = state.market[contract.commodityId];
    if (!comm) {
      return { ok: false, message: 'Contract commodity is invalid.', hoursSpent: 0 };
    }
    const owned = state.inventory
      .filter((l) => l.commodityId === contract.commodityId)
      .reduce((sum, l) => sum + l.quantity, 0);

    if (owned < contract.requiredQty) {
      return {
        ok: false,
        message: `Requires ${contract.requiredQty} ${comm.unitLabel}(s) of ${comm.name} in storage (you hold ${owned}).`,
        hoursSpent: 0,
      };
    }
  } else if (contract.kind === 'collect_marker') {
    if (state.player.fatigue >= 82) {
      return {
        ok: false,
        message: 'Too fatigued to handle a collection run safely. Rest first.',
        hoursSpent: 0,
      };
    }
    hoursSpent = 4;
  } else {
    if (state.player.fatigue >= 84) {
      return {
        ok: false,
        message: 'Too tired to audit filings accurately. Rest first.',
        hoursSpent: 0,
      };
    }
    hoursSpent = 4;
  }

  // 2. Verify real issuer funding account (NO silent external_consumer_sector fallback for named issuers!)
  const payerAccount = resolveContractPayerAccount(
    state,
    contract.issuerNpcId,
    contract.organizationId,
    contract.rewardCents
  );
  if (!payerAccount) {
    return {
      ok: false,
      message: `${contract.issuerName} lacks funds to settle the ${formatCents(contract.rewardCents)} contract payout right now. Your goods and energy were untouched.`,
      hoursSpent: 0,
    };
  }

  // 3. Execute atomic payment FIRST; if payment fails, ZERO player state is mutated!
  const tx = executeTransfer(state, {
    txId: `contract_settle_${contract.id}`,
    sourceAccount: payerAccount,
    destinationAccount: 'player_cash',
    amountCents: contract.rewardCents,
    category: 'contract_payout',
    associatedEntityId: contract.issuerNpcId,
    associatedEntityName: contract.issuerName,
    contractOrEventId: contract.id,
    description: `Contract settled: ${contract.title}`,
  });
  if (!tx.ok) {
    return {
      ok: false,
      message: tx.reason ?? 'Contract issuer could not fund payout.',
      hoursSpent: 0,
    };
  }

  // 4. Only after verified settlement: transfer inventory, apply fatigue/skills/reputation, and close contract
  if (contract.kind === 'deliver_commodity' && contract.commodityId && contract.requiredQty) {
    const comm = state.market[contract.commodityId];
    let rem = contract.requiredQty;
    for (let i = state.inventory.length - 1; i >= 0 && rem > 0; i--) {
      if (state.inventory[i].commodityId !== contract.commodityId) continue;
      const take = Math.min(state.inventory[i].quantity, rem);
      state.inventory[i].quantity -= take;
      rem -= take;
      if (state.inventory[i].quantity <= 0) state.inventory.splice(i, 1);
    }

    // Store delivered goods in issuer's property/business storage if room exists, else finite market
    const issuerNpc = state.npcs[contract.issuerNpcId];
    const destProp = issuerNpc?.workPropertyId ? state.properties[issuerNpc.workPropertyId] : null;
    const destBiz = destProp?.businessId ? state.businesses[destProp.businessId] : null;
    if (
      destProp &&
      getPropertyAvailableReceiveCapacity(state, destProp, contract.commodityId) >=
        contract.requiredQty
    ) {
      if (destBiz && destBiz.inputCommodityId === contract.commodityId) {
        destBiz.inputStock += contract.requiredQty;
      } else {
        if (!destProp.merchandiseStock) destProp.merchandiseStock = {};
        destProp.merchandiseStock[contract.commodityId] =
          (destProp.merchandiseStock[contract.commodityId] ?? 0) + contract.requiredQty;
      }
      syncPropertyStorageUsed(state, destProp);
    } else {
      comm.availableSupply = Math.min(
        comm.storageCapacity ?? 360,
        comm.availableSupply + contract.requiredQty
      );
    }

    awardSkillExperience(state, 'organization', 1.6);
    awardSkillExperience(state, 'negotiation', 1.2);
  } else if (contract.kind === 'collect_marker') {
    state.player.fatigue = clamp(state.player.fatigue + 18, 0, 100);
    state.player.stress = clamp(state.player.stress + 8, 0, 100);
    awardSkillExperience(state, 'negotiation', 1.8);
    awardSkillExperience(state, 'observation', 1.4);
  } else {
    state.player.fatigue = clamp(state.player.fatigue + 14, 0, 100);
    awardSkillExperience(state, 'accounting', 2.0);
    awardSkillExperience(state, 'legal', 1.6);
  }

  contract.status = 'completed';
  const prom = state.promises.find((p) => p.id === contract.promiseId);
  if (prom) prom.status = 'kept';

  state.player.heat = clamp(state.player.heat + contract.heatImpact, 0, 100);
  state.player.streetReputation = clamp(state.player.streetReputation + contract.streetRepReward, 0, 100);
  state.player.publicReputation = clamp(state.player.publicReputation + contract.publicRepReward, 0, 100);

  const npc = state.npcs[contract.issuerNpcId];
  if (npc) {
    npc.learnedDealsCount += 1;
    npc.partnerReliabilityEstimate = clamp(npc.partnerReliabilityEstimate + 8, 0, 100);
    npc.relationshipToPlayer.familiarity = clamp(npc.relationshipToPlayer.familiarity + 8, 0, 100);
    npc.relationshipToPlayer.trust = clamp(npc.relationshipToPlayer.trust + contract.trustReward, -100, 100);
    npc.relationshipToPlayer.respect = clamp(npc.relationshipToPlayer.respect + 6, -100, 100);
    npc.relationshipToPlayer.lastInteractionDay = state.day;
    npc.relationshipToPlayer.lastChangeReason = `Delivered on "${contract.title}" before deadline.`;
    addNPCMemory(npc, {
      day: state.day,
      category: 'favor',
      summary: `Kept word on "${contract.title}" (${formatCents(contract.rewardCents)}).`,
      emotionalImpact: 14,
      importance: 60,
      confidence: 100,
      sourceNpcId: 'player',
      financialImpactCents: contract.rewardCents,
    });
  }

  return {
    ok: true,
    message: `Completed "${contract.title}" for ${contract.issuerName}! Paid ${formatCents(contract.rewardCents)}.`,
    hoursSpent,
  };
}

/**
 * Daily deadline checker called during runSingleDayTick().
 * Broken commitments produce permanent NPC memories, trust collapse, and Inbox notices.
 */
export function processExpiredContractsAndPromises(state: WorldState): void {
  for (const contract of state.contracts) {
    if (contract.status !== 'active') continue;
    if (state.day > contract.dueDay) {
      contract.status = 'failed';
      const prom = state.promises.find((p) => p.id === contract.promiseId);
      if (prom) prom.status = 'broken';

      state.player.streetReputation = Math.max(0, state.player.streetReputation - 5);
      const npc = state.npcs[contract.issuerNpcId];
      if (npc) {
        npc.failedDealsCount += 1;
        npc.partnerReliabilityEstimate = clamp(npc.partnerReliabilityEstimate - 14, 0, 100);
        npc.relationshipToPlayer.trust = clamp(npc.relationshipToPlayer.trust - 16, -100, 100);
        npc.relationshipToPlayer.respect = clamp(npc.relationshipToPlayer.respect - 10, -100, 100);
        npc.relationshipToPlayer.resentment = clamp(npc.relationshipToPlayer.resentment + 18, 0, 100);
        npc.relationshipToPlayer.lastInteractionDay = state.day;
        npc.relationshipToPlayer.lastChangeReason = `Missed deadline on "${contract.title}".`;
        addNPCMemory(npc, {
          day: state.day,
          category: 'broken_promise',
          summary: `Broke word and missed Day ${contract.dueDay} deadline for "${contract.title}".`,
          emotionalImpact: -22,
          importance: 78,
          confidence: 100,
          sourceNpcId: 'player',
          financialImpactCents: 0,
        });
      }

      state.notifications.unshift({
        id: `notif_broken_${contract.id}_${state.day}`,
        day: state.day,
        timeLabel: '8:00 AM',
        sender: contract.issuerName,
        subject: `BROKEN COMMITMENT — ${contract.title}`,
        body: `You missed the Day ${contract.dueDay} deadline for "${contract.title}". ${contract.issuerName} has noted the breach and trust has fallen.`,
        category: 'personal',
        read: false,
        urgent: true,
      });
    }
  }
}
