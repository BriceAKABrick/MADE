/**
 * LEDGER SCREEN — Physical Vintage Accounting Book on Dark Leather Desk
 * Separate accounts, itemized nightly obligations (single source of truth),
 * balanced double-entry journal, finite bid/ask commodity market with previews,
 * separated business operating accounts, consolidated debts, and banking.
 */

import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Landmark,
  Package,
  Scale,
  Store,
} from 'lucide-react';
import {
  buildTradePreview,
  formatCents,
  formatSignedCents,
  getMarketBuyQuoteCents,
  getMarketSellQuoteCents,
  getPlayerNetWorthCents,
  getPlayerStorageSummary,
  getUpcomingObligationsBreakdown,
} from '../core/money';
import type { CommodityId, TransactionCategory, WorldState } from '../core/types';
import { formatChicagoDate } from '../core/worldGen';

type LedgerSection = 'overview' | 'transactions' | 'market' | 'businesses';

interface LedgerScreenProps {
  world: WorldState;
  onBankTransfer: (direction: 'deposit' | 'withdraw', amountCents: number) => void;
  onRepayDebt: (debtId: string, amountCents: number) => void;
  onPayKickUp: (amountCents: number) => void;
  onMarketBuy: (commodityId: CommodityId, qty: number) => void;
  onMarketSell: (commodityId: CommodityId, qty: number) => void;
  onRestockBusiness: (businessId: string, units: number, useMarketCash: boolean) => void;
  onContributeBusinessCapital: (
    businessId: string,
    amountCents: number,
    source: 'player_cash' | 'player_bank'
  ) => void;
  onWithdrawBusinessFunds: (amountCents: number, dest: 'player_cash' | 'player_bank') => void;
}

export function LedgerScreen({
  world,
  onBankTransfer,
  onRepayDebt,
  onPayKickUp,
  onMarketBuy,
  onMarketSell,
  onRestockBusiness,
  onContributeBusinessCapital,
  onWithdrawBusinessFunds,
}: LedgerScreenProps) {
  const [section, setSection] = useState<LedgerSection>('overview');
  const [bankAmountStr, setBankAmountStr] = useState('100');
  const [txFilter, setTxFilter] = useState<'all' | TransactionCategory>('all');
  const [txSearch, setTxSearch] = useState('');
  const [previewComm, setPreviewComm] = useState<{
    commodityId: CommodityId;
    side: 'buy' | 'sell';
    quantity: number;
  } | null>(null);

  const netWorth = getPlayerNetWorthCents(world);
  const storage = getPlayerStorageSummary(world);
  const obligations = getUpcomingObligationsBreakdown(world);
  const activeDebts = world.debts.filter((d) => d.status === 'active');
  const ownedBusinesses = Object.values(world.businesses).filter((b) => b.ownerId === 'player');

  const kickUpRemaining = Math.max(
    0,
    world.player.weeklyKickUpCents - world.player.kickUpPaidThisWeekCents
  );

  // Real financial summary computed directly from balanced ledger entries
  const dailySummary = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    for (const e of world.ledger) {
      if (e.day !== world.day) continue;
      if (
        e.destinationAccount === 'player_cash' ||
        e.destinationAccount === 'player_bank' ||
        e.destinationAccount === 'player_business_funds'
      ) {
        if (!e.sourceAccount.startsWith('player_')) inflow += e.amountCents;
      }
      if (
        e.sourceAccount === 'player_cash' ||
        e.sourceAccount === 'player_bank' ||
        e.sourceAccount === 'player_business_funds'
      ) {
        if (!e.destinationAccount.startsWith('player_')) outflow += e.amountCents;
      }
    }
    return { inflow, outflow, net: inflow - outflow };
  }, [world.ledger, world.day]);

  const filteredLedger = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return world.ledger.filter((entry) => {
      if (txFilter !== 'all' && entry.category !== txFilter) return false;
      if (q) {
        return (
          entry.description.toLowerCase().includes(q) ||
          entry.associatedEntityName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [world.ledger, txFilter, txSearch]);

  const activeTradePreview = useMemo(() => {
    if (!previewComm) return null;
    const comm = world.market[previewComm.commodityId];
    if (!comm) return null;
    const unitPriceCents =
      previewComm.side === 'buy'
        ? getMarketSellQuoteCents(world, previewComm.commodityId)
        : getMarketBuyQuoteCents(world, previewComm.commodityId);
    return buildTradePreview(world, {
      side: previewComm.side,
      commodityId: previewComm.commodityId,
      quantity: previewComm.quantity,
      unitPriceCents,
      counterpartyAccountId: `market:${comm.id}`,
      propertyId: 'spot_market',
    });
  }, [world, previewComm]);

  const parseDollarsToCents = (raw: string): number => {
    const cleaned = raw.replace(/[^0-9.]/g, '');
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num <= 0) return 0;
    return Math.round(num * 100);
  };

  const formatAccountLabel = (id: string): string => {
    if (id.startsWith('player_')) return id.replace('player_', '');
    if (id.startsWith('external_')) return id.replace('external_', 'ext:');
    if (id.startsWith('market:')) return `mkt:${id.slice(7)}`;
    if (id.startsWith('org:')) return `org:${id.slice(4)}`;
    if (id.startsWith('biz:')) return `biz:${id.slice(4)}`;
    if (id.startsWith('npc:')) return `npc:${id.slice(4)}`;
    return id.replace('system_', '');
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto vintage-leather p-3 sm:p-5">
      <div className="max-w-6xl mx-auto vintage-paper border border-[#877C69] shadow-[0_12px_36px_rgba(0,0,0,0.55)] overflow-hidden">
        {/* Accounting Book Header Spine */}
        <div className="border-b-2 border-[#261B16] px-4 sm:px-6 pt-4 pb-3 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="font-typewriter text-[11px] uppercase tracking-[0.2em] text-[#651D20]">
              Personal & Commercial Books · {formatChicagoDate(world.day)}
            </p>
            <h1 className="font-display text-2xl font-bold text-[#261B16] mt-0.5">
              General Accounting Ledger
            </h1>
          </div>
          <div className="text-left sm:text-right font-typewriter">
            <span className="text-[10px] uppercase tracking-wider text-[#261B16]/70 block">
              Audited Net Worth
            </span>
            <span className="text-xl font-semibold text-[#261B16] tabular-nums">
              {formatCents(netWorth)}
            </span>
          </div>
        </div>

        {/* Sub-Navigation Tabs — 2x2 Grid on Mobile so all 4 tabs are always visible without hidden overflow */}
        <div className="border-b border-[#261B16]/25 bg-[#DFC89D]/65 px-2 sm:px-6 grid grid-cols-2 sm:flex items-center gap-1">
          {(
            [
              ['overview', 'Accounts'],
              ['transactions', `Journal (${world.ledger.length})`],
              ['market', `Market (${storage.usedUnits}/${storage.capacityUnits})`],
              ['businesses', `Businesses (${ownedBusinesses.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSection(key)}
              className={`min-h-[44px] px-2.5 sm:px-3.5 py-2 font-typewriter text-[11px] sm:text-xs uppercase tracking-wider border-b-2 transition-colors duration-150 text-center ${
                section === key
                  ? 'border-[#651D20] text-[#651D20] font-semibold bg-[#F2E3C5]/75'
                  : 'border-transparent text-[#261B16]/75 hover:text-[#261B16]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* SECTION 1: ACCOUNTS, BANKING, DEBTS & OBLIGATIONS */}
        {section === 'overview' && (
          <div className="p-4 sm:p-6 space-y-6">
            {/* Separate Financial Accounts Table */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              {[
                { label: 'Cash on Hand', val: world.accounts.player_cash, tone: 'text-[#261B16]', sub: 'Personal pocket' },
                { label: 'Bank Balance', val: world.accounts.player_bank, tone: 'text-[#34505B]', sub: 'First Continental' },
                { label: 'Business Funds', val: world.accounts.player_business_funds, tone: 'text-[#414B2A]', sub: 'Separate commercial' },
                {
                  label: 'Receivables',
                  val: world.accounts.player_receivables,
                  tone: 'text-[#261B16]',
                  sub: world.accounts.player_receivables > 0 ? 'Owed to you' : 'No active markers',
                },
                { label: 'Outstanding Debts', val: -world.accounts.player_debts, tone: 'text-[#8B211F]', sub: `${activeDebts.length} active` },
              ].map((acct) => (
                <div
                  key={acct.label}
                  className="bg-[#F2E3C5] border border-[#261B16]/30 p-3"
                >
                  <span className="font-typewriter text-[10px] uppercase tracking-wider text-[#261B16]/70 block">
                    {acct.label}
                  </span>
                  <span className={`font-typewriter text-lg font-semibold tabular-nums mt-0.5 block ${acct.tone}`}>
                    {formatCents(acct.val)}
                  </span>
                  <span className="font-typewriter text-[10px] text-[#261B16]/60 block">
                    {acct.sub}
                  </span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Left Column: Itemized Daily Obligations & Banking Desk */}
              <div className="space-y-5">
                <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-4">
                  <h2 className="font-display text-base font-bold text-[#261B16] border-b border-[#261B16]/20 pb-2 mb-3 flex items-center gap-2">
                    <Scale className="w-4 h-4 text-[#651D20]" />
                    Today’s Statement & Itemized Nightly Obligations
                  </h2>
                  <div className="space-y-1.5 font-typewriter text-xs">
                    <div className="flex justify-between">
                      <span>Day {world.day} Inflows</span>
                      <span className="text-[#414B2A] tabular-nums">+{formatCents(dailySummary.inflow)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Day {world.day} Outflows</span>
                      <span className="text-[#8B211F] tabular-nums">-{formatCents(dailySummary.outflow)}</span>
                    </div>
                    <div className="flex justify-between border-t border-[#261B16]/20 pt-1.5 font-semibold">
                      <span>Net Today</span>
                      <span className={`tabular-nums ${dailySummary.net >= 0 ? 'text-[#414B2A]' : 'text-[#8B211F]'}`}>
                        {formatSignedCents(dailySummary.net)}
                      </span>
                    </div>

                    {/* Unified Authoritative Obligation Breakdown */}
                    <div className="border-t border-[#261B16]/25 pt-2 mt-2 space-y-1">
                      <span className="text-[10px] uppercase tracking-wider text-[#651D20] block">
                        Due Tonight at Midnight ({obligations.items.length} item{obligations.items.length === 1 ? '' : 's'})
                      </span>
                      {obligations.items.map((item, idx) => (
                        <div key={`${item.category}_${idx}`} className="flex justify-between text-[11px] text-[#261B16]/85">
                          <span>{item.label}</span>
                          <span className="tabular-nums text-[#8B211F]">-{formatCents(item.amountCents)}</span>
                        </div>
                      ))}
                      <div className="flex justify-between pt-1 text-[#8B211F] font-semibold">
                        <span>Total Due Tonight</span>
                        <span className="tabular-nums">-{formatCents(obligations.totalCents)}</span>
                      </div>
                    </div>

                    <div className="flex justify-between border-t border-[#261B16]/25 pt-1.5 font-semibold">
                      <span>Projected Cash After Midnight</span>
                      <span
                        className={`tabular-nums ${
                          world.accounts.player_cash - obligations.totalCents < 0
                            ? 'text-[#8B211F]'
                            : 'text-[#414B2A]'
                        }`}
                      >
                        {formatCents(world.accounts.player_cash - obligations.totalCents)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* First Continental Bank Transfer Desk */}
                <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-4 space-y-3">
                  <h2 className="font-display text-base font-bold text-[#261B16] flex items-center gap-2">
                    <Landmark className="w-4 h-4 text-[#34505B]" />
                    First Continental Bank of Chicago
                  </h2>
                  <p className="text-xs text-[#261B16]/75">
                    Savings earn 2.5% annual interest and can backstop nightly rent or deed purchases.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor="bank-amt" className="sr-only">
                      Transfer amount in dollars
                    </label>
                    <div className="relative flex-1 min-w-[110px]">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 font-typewriter text-xs text-[#261B16]/70">
                        $
                      </span>
                      <input
                        id="bank-amt"
                        type="number"
                        inputMode="decimal"
                        min={1}
                        step={10}
                        value={bankAmountStr}
                        onChange={(e) => setBankAmountStr(e.target.value)}
                        className="w-full min-h-[44px] pl-6 pr-2.5 bg-[#E7D2AB] border border-[#261B16]/40 font-typewriter text-sm text-[#261B16] tabular-nums"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => onBankTransfer('deposit', parseDollarsToCents(bankAmountStr))}
                      className="min-h-[44px] px-4 bg-[#34505B] hover:bg-[#283E47] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                    >
                      Deposit
                    </button>
                    <button
                      type="button"
                      onClick={() => onBankTransfer('withdraw', parseDollarsToCents(bankAmountStr))}
                      className="min-h-[44px] px-4 bg-[#24140F] hover:bg-[#3A2118] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                    >
                      Withdraw
                    </button>
                  </div>
                </div>
              </div>

              {/* Right Column: Family Kick-Up & Consolidated Debts */}
              <div className="space-y-5">
                {world.player.organizationId && (
                  <div className="bg-[#F2E3C5] border border-[#651D20]/60 p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-base font-bold text-[#651D20]">
                        Weekly Family Envelope
                      </h2>
                      <span className="font-typewriter text-xs text-[#261B16] tabular-nums">
                        {formatCents(world.player.kickUpPaidThisWeekCents)} /{' '}
                        {formatCents(world.player.weeklyKickUpCents)}
                      </span>
                    </div>
                    <p className="text-xs text-[#261B16]/80">
                      {world.organizations[world.player.organizationId]?.name} expects tribute every 7th day. Shortfalls damage trust with leadership.
                    </p>
                    {kickUpRemaining > 0 ? (
                      <button
                        type="button"
                        onClick={() => onPayKickUp(kickUpRemaining)}
                        className="w-full min-h-[44px] bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                      >
                        Deliver Remaining Envelope ({formatCents(kickUpRemaining)})
                      </button>
                    ) : (
                      <p className="font-typewriter text-xs text-[#414B2A] font-semibold">
                        This week’s envelope is paid in full.
                      </p>
                    )}
                  </div>
                )}

                <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-4 space-y-3">
                  <h2 className="font-display text-base font-bold text-[#261B16] border-b border-[#261B16]/20 pb-2">
                    Active Debts & Arrears ({activeDebts.length})
                  </h2>
                  {activeDebts.length === 0 ? (
                    <p className="text-xs text-[#261B16]/70 italic">
                      No outstanding debts recorded in your ledger.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {activeDebts.map((debt) => (
                        <div
                          key={debt.id}
                          className="border border-[#261B16]/25 bg-[#E7D2AB]/65 p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="font-serif-body text-xs font-bold text-[#261B16] block">
                                {debt.creditorName}
                                {debt.enforcementStage && debt.enforcementStage !== 'current' && (
                                  <span className="ml-2 px-1.5 py-0.5 bg-[#8B211F] text-[#F2E3C5] font-typewriter text-[9px] uppercase">
                                    {debt.enforcementStage.replace(/_/g, ' ')}
                                  </span>
                                )}
                              </span>
                              <span className="font-typewriter text-[11px] text-[#261B16]/80 block">
                                {debt.reason}
                              </span>
                              <span className="font-typewriter text-[10px] text-[#261B16]/65 block">
                                {debt.termsSummary ?? 'Note'} · Due Day {debt.dueDay}
                                {debt.interestBpsWeekly > 0
                                  ? ` · ${(debt.interestBpsWeekly / 100).toFixed(1)}%/wk`
                                  : ''}
                                {debt.collateralAssetId ? ` · Collateral pledged` : ''}
                              </span>
                            </div>
                            <span className="font-typewriter text-sm font-semibold text-[#8B211F] tabular-nums shrink-0">
                              {formatCents(debt.remainingCents)}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onRepayDebt(debt.id, Math.min(debt.remainingCents, 5000))
                              }
                              className="min-h-[44px] px-3 bg-[#24140F] hover:bg-[#3A2118] text-[#F2E3C5] font-typewriter text-[11px] uppercase"
                            >
                              Pay {formatCents(Math.min(debt.remainingCents, 5000))}
                            </button>
                            {debt.remainingCents > 5000 && (
                              <button
                                type="button"
                                onClick={() =>
                                  onRepayDebt(
                                    debt.id,
                                    Math.min(debt.remainingCents, Math.max(10000, Math.round(debt.remainingCents * 0.25)))
                                  )
                                }
                                className="min-h-[44px] px-3 bg-[#34505B] hover:bg-[#283E47] text-[#F2E3C5] font-typewriter text-[11px] uppercase"
                              >
                                Pay {formatCents(Math.min(debt.remainingCents, Math.max(10000, Math.round(debt.remainingCents * 0.25))))}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onRepayDebt(debt.id, debt.remainingCents)}
                              className="min-h-[44px] px-3 bg-[#414B2A] hover:bg-[#333C20] text-[#F2E3C5] font-typewriter text-[11px] uppercase"
                            >
                              Settle Full
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SECTION 2: BALANCED DOUBLE-ENTRY TRANSACTION JOURNAL */}
        {section === 'transactions' && (
          <div className="p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
                placeholder="Filter by party or description..."
                aria-label="Filter journal entries"
                className="flex-1 min-w-[160px] min-h-[44px] px-3 bg-[#F2E3C5] border border-[#261B16]/40 font-typewriter text-xs text-[#261B16]"
              />
              <select
                value={txFilter}
                onChange={(e) => setTxFilter(e.target.value as 'all' | TransactionCategory)}
                aria-label="Filter transaction category"
                className="min-h-[44px] px-3 bg-[#F2E3C5] border border-[#261B16]/40 font-typewriter text-xs text-[#261B16]"
              >
                <option value="all">All Categories</option>
                <option value="employment">Employment</option>
                <option value="trade_purchase">Trade Purchases</option>
                <option value="trade_sale">Trade Sales</option>
                <option value="rent">Rent & Lease</option>
                <option value="bills">Living & Upkeep</option>
                <option value="business_revenue">Business Revenue</option>
                <option value="business_rent">Business Rent</option>
                <option value="business_capital_contribution">Business Capital</option>
                <option value="payroll">Payroll & Costs</option>
                <option value="bank_transfer">Bank Transfers</option>
                <option value="debt_repayment">Debt Repayments</option>
                <option value="kick_up">Family Kick-Up</option>
                <option value="contract_payout">Contract Payouts</option>
                <option value="possession_purchase">Vehicles & Possessions</option>
                <option value="possession_sale">Possession Sales</option>
                <option value="bail_bond">Bail Bonds & Legal</option>
              </select>
            </div>

            <div className="overflow-x-auto border border-[#261B16]/35 bg-[#F2E3C5] ledger-ruled">
              <table className="w-full text-left border-collapse font-typewriter text-xs">
                <thead>
                  <tr className="border-b-2 border-[#261B16] bg-[#E7D2AB] text-[10px] uppercase tracking-wider text-[#261B16]">
                    <th className="py-2.5 px-3">Day</th>
                    <th className="py-2.5 px-3">Description / Counterparty</th>
                    <th className="py-2.5 px-3 hidden sm:table-cell">Accounts</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                    <th className="py-2.5 px-3 text-right">Cash Bal.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#261B16]/15">
                  {filteredLedger.slice(0, 60).map((entry) => {
                    const isCreditToPlayer = entry.destinationAccount.startsWith('player_');
                    const isInternal =
                      entry.sourceAccount.startsWith('player_') &&
                      entry.destinationAccount.startsWith('player_');
                    return (
                      <tr key={entry.id} className="hover:bg-[#261B16]/5">
                        <td className="py-2 px-3 tabular-nums whitespace-nowrap">D{entry.day}</td>
                        <td className="py-2 px-3">
                          <div className="font-serif-body text-[#261B16]">{entry.description}</div>
                          <div className="text-[10px] text-[#261B16]/65">{entry.associatedEntityName}</div>
                        </td>
                        <td className="py-2 px-3 hidden sm:table-cell text-[10px] text-[#261B16]/70">
                          {formatAccountLabel(entry.sourceAccount)} →{' '}
                          {formatAccountLabel(entry.destinationAccount)}
                        </td>
                        <td
                          className={`py-2 px-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                            isInternal
                              ? 'text-[#34505B]'
                              : isCreditToPlayer
                                ? 'text-[#414B2A]'
                                : 'text-[#8B211F]'
                          }`}
                        >
                          {isInternal ? '' : isCreditToPlayer ? '+' : '-'}
                          {formatCents(entry.amountCents)}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap text-[#261B16]/85">
                          {formatCents(entry.playerCashAfterCents)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SECTION 3: LIVE 8-COMMODITY FINITE BID/ASK MARKET & PHYSICAL INVENTORY */}
        {section === 'market' && (
          <div className="p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F2E3C5] border border-[#261B16]/30 px-4 py-3 font-typewriter text-xs">
              <span className="flex items-center gap-2 font-semibold text-[#261B16]">
                <Package className="w-4 h-4 text-[#651D20]" />
                Physical Storage Used: {storage.usedUnits} / {storage.capacityUnits} units
              </span>
              <span className="text-[#261B16]/75">
                Spot Exchange quotes separate Ask (Buy) & Bid (Sell) prices with finite stock, buyer budgets, and handling time.
              </span>
            </div>

            {/* Pre-Confirmation Trade Preview Panel */}
            {previewComm && activeTradePreview && (
              <div className="bg-[#24140F] text-[#F2E3C5] border-2 border-[#D2B47A] p-4 space-y-3 font-typewriter text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#B99254]/35 pb-2">
                  <div>
                    <span className="text-[10px] uppercase tracking-widest text-[#D2B47A] block">
                      Pre-Confirmation Trade Preview · {activeTradePreview.handlingMinutes} min handling
                    </span>
                    <strong className="font-display text-base">
                      {previewComm.side === 'buy' ? 'Buy' : 'Sell'} {previewComm.quantity}{' '}
                      {world.market[previewComm.commodityId].unitLabel}(s) of{' '}
                      {world.market[previewComm.commodityId].name}
                    </strong>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Decrease market quantity"
                      onClick={() =>
                        setPreviewComm({
                          ...previewComm,
                          quantity: Math.max(1, previewComm.quantity - 1),
                        })
                      }
                      className="min-w-[44px] min-h-[44px] border border-[#B99254]/60 bg-[#361E16] hover:bg-[#4A291F] text-base font-semibold"
                    >
                      −
                    </button>
                    <span className="min-w-[36px] text-center tabular-nums text-sm font-semibold">
                      {previewComm.quantity}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase market quantity"
                      onClick={() =>
                        setPreviewComm({
                          ...previewComm,
                          quantity: Math.min(20, previewComm.quantity + 1),
                        })
                      }
                      className="min-w-[44px] min-h-[44px] border border-[#B99254]/60 bg-[#361E16] hover:bg-[#4A291F] text-base font-semibold"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <span className="text-[10px] text-[#D2B47A] block uppercase">Unit Quote</span>
                    <span className="tabular-nums font-semibold">
                      {formatCents(activeTradePreview.unitPriceCents)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[#D2B47A] block uppercase">Total Value</span>
                    <span className="tabular-nums font-semibold">
                      {formatCents(activeTradePreview.totalAmountCents)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[#D2B47A] block uppercase">Est. Net vs Spot/Cost</span>
                    <span
                      className={`tabular-nums font-semibold ${
                        activeTradePreview.estimatedNetProfitCents < 0
                          ? 'text-[#E88B88]'
                          : 'text-[#B5D19B]'
                      }`}
                    >
                      {formatSignedCents(activeTradePreview.estimatedNetProfitCents)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[#D2B47A] block uppercase">
                      {previewComm.side === 'buy' ? 'Exchange Stock' : 'Exchange Budget'}
                    </span>
                    <span className="tabular-nums font-semibold">
                      {previewComm.side === 'buy'
                        ? `${activeTradePreview.counterpartyAvailableUnits} units`
                        : formatCents(activeTradePreview.counterpartyBudgetCents ?? 0)}
                    </span>
                  </div>
                </div>

                {activeTradePreview.blockingReason && (
                  <div className="text-[11px] text-[#F2B8B5] bg-[#651D20]/65 border border-[#8B211F] p-2">
                    <strong>Blocked:</strong> {activeTradePreview.blockingReason}
                  </div>
                )}

                {activeTradePreview.warnings.length > 0 && (
                  <div className="space-y-1 text-[11px] text-[#F2B8B5] bg-[#651D20]/45 border border-[#8B211F] p-2">
                    {activeTradePreview.warnings.map((w, i) => (
                      <p key={i}>{w}</p>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!activeTradePreview.canExecute}
                    onClick={() => {
                      if (previewComm.side === 'buy') {
                        onMarketBuy(previewComm.commodityId, previewComm.quantity);
                      } else {
                        onMarketSell(previewComm.commodityId, previewComm.quantity);
                      }
                      setPreviewComm(null);
                    }}
                    className="min-h-[44px] px-4 bg-[#414B2A] hover:bg-[#333C20] disabled:opacity-40 text-[#F2E3C5] uppercase"
                  >
                    Confirm {previewComm.side === 'buy' ? 'Purchase' : 'Sale'} (
                    {formatCents(activeTradePreview.totalAmountCents)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewComm(null)}
                    className="min-h-[44px] px-4 bg-[#361E16] hover:bg-[#4A291F] border border-[#B99254]/50 text-[#E7D2AB] uppercase"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {Object.values(world.market).map((comm) => {
                const ownedQty = world.inventory
                  .filter((l) => l.commodityId === comm.id)
                  .reduce((s, l) => s + l.quantity, 0);
                const diff = comm.currentPriceCents - comm.previousPriceCents;
                const up = diff >= 0;
                const askCents = getMarketSellQuoteCents(world, comm.id);
                const bidCents = getMarketBuyQuoteCents(world, comm.id);

                return (
                  <div
                    key={comm.id}
                    className="bg-[#F2E3C5] border border-[#261B16]/30 p-3.5 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-typewriter text-[10px] uppercase tracking-wider text-[#651D20]">
                          {comm.category} · {comm.unitStorageSize} storage/{comm.unitLabel}
                          {comm.isRestricted ? ' · Restricted' : ''}
                        </span>
                        <h3 className="font-display font-bold text-base text-[#261B16]">
                          {comm.name}
                        </h3>
                      </div>
                      <div className="text-right font-typewriter">
                        <span className="text-sm font-semibold text-[#261B16] tabular-nums block">
                          Mid {formatCents(comm.currentPriceCents)}
                        </span>
                        <span
                          className={`text-[11px] inline-flex items-center gap-0.5 tabular-nums ${
                            up ? 'text-[#414B2A]' : 'text-[#8B211F]'
                          }`}
                        >
                          {up ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                          {diff === 0 ? 'Steady' : formatSignedCents(diff)}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-typewriter text-[11px] text-[#261B16]/85 border-y border-[#261B16]/15 py-1.5">
                      <span>
                        Ask (Buy): <strong className="text-[#8B211F] tabular-nums">{formatCents(askCents)}</strong>
                      </span>
                      <span>
                        Bid (Sell): <strong className="text-[#414B2A] tabular-nums">{formatCents(bidCents)}</strong>
                      </span>
                      <span>
                        Exchange Stock: <strong className="tabular-nums">{comm.availableSupply}</strong>
                      </span>
                      <span>
                        Buyer Budget: <strong className="tabular-nums">{formatCents(comm.purchasingBudgetCents ?? 0)}</strong>
                      </span>
                      <span className="col-span-2 text-[#261B16]">
                        Your Cargo: <strong className="tabular-nums">{ownedQty} {comm.unitLabel}(s)</strong>
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={comm.availableSupply <= 0}
                        onClick={() =>
                          setPreviewComm({ commodityId: comm.id, side: 'buy', quantity: 1 })
                        }
                        className="min-h-[44px] px-2 bg-[#24140F] hover:bg-[#3A2118] disabled:opacity-40 text-[#F2E3C5] font-typewriter text-[11px] uppercase"
                      >
                        Buy ({formatCents(askCents)})
                      </button>
                      <button
                        type="button"
                        disabled={ownedQty <= 0 || (comm.purchasingBudgetCents ?? 0) < bidCents}
                        onClick={() =>
                          setPreviewComm({ commodityId: comm.id, side: 'sell', quantity: 1 })
                        }
                        className="min-h-[44px] px-2 bg-[#414B2A] hover:bg-[#333C20] disabled:opacity-40 text-[#F2E3C5] font-typewriter text-[11px] uppercase"
                      >
                        Sell ({formatCents(bidCents)})
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SECTION 4: OWNED BUSINESSES & SEPARATED OPERATING ACCOUNTS */}
        {section === 'businesses' && (
          <div className="p-4 sm:p-6 space-y-5">
            <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="font-typewriter text-[10px] uppercase text-[#261B16]/70 block">
                  Combined Business Operating Accounts (Strictly Separate From Personal Cash)
                </span>
                <span className="font-typewriter text-xl font-semibold text-[#414B2A] tabular-nums">
                  {formatCents(world.accounts.player_business_funds)}
                </span>
              </div>
              {world.accounts.player_business_funds > 0 && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onWithdrawBusinessFunds(world.accounts.player_business_funds, 'player_cash')
                    }
                    className="min-h-[44px] px-3.5 bg-[#24140F] hover:bg-[#3A2118] text-[#F2E3C5] font-typewriter text-xs uppercase"
                  >
                    Draw to Cash
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onWithdrawBusinessFunds(world.accounts.player_business_funds, 'player_bank')
                    }
                    className="min-h-[44px] px-3.5 bg-[#34505B] hover:bg-[#283E47] text-[#F2E3C5] font-typewriter text-xs uppercase"
                  >
                    Transfer to Bank
                  </button>
                </div>
              )}
            </div>

            {ownedBusinesses.length === 0 ? (
              <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-6 text-center space-y-2">
                <Store className="w-7 h-7 text-[#651D20] mx-auto" />
                <h3 className="font-display text-lg font-bold text-[#261B16]">
                  No Commercial Deeds Owned Yet
                </h3>
                <p className="text-xs text-[#261B16]/80 max-w-md mx-auto">
                  Filter the City map by “For Sale” to inspect affordable neighborhood grocery stores (from $8,400), brick freight warehouses, and Italian dining rooms.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {ownedBusinesses.map((biz) => {
                  const comm = world.market[biz.inputCommodityId];
                  const askCents = getMarketSellQuoteCents(world, comm.id);
                  const isClosed = biz.closureStatus !== 'open' || !biz.isOpen;

                  return (
                    <div
                      key={biz.id}
                      className={`bg-[#F2E3C5] border p-4 space-y-3 ${
                        isClosed ? 'border-[#8B211F] opacity-90' : 'border-[#261B16]/35'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 border-b border-[#261B16]/20 pb-2">
                        <div>
                          <span className="font-typewriter text-[10px] uppercase text-[#651D20]">
                            {biz.businessType.replace(/_/g, ' ')} ·{' '}
                            {world.neighborhoods[biz.neighborhoodId]?.name}
                          </span>
                          <h3 className="font-display text-lg font-bold text-[#261B16]">{biz.name}</h3>
                        </div>
                        <span
                          className={`font-typewriter text-xs font-semibold px-2 py-0.5 ${
                            isClosed
                              ? 'bg-[#8B211F] text-[#F2E3C5] uppercase'
                              : 'text-[#414B2A]'
                          }`}
                        >
                          {isClosed ? 'Closed (Insolvent)' : `Rep ${biz.reputation}/100`}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 font-typewriter text-xs">
                        <div>
                          <span className="text-[#261B16]/65 block text-[10px] uppercase">Business Account</span>
                          <span
                            className={`font-semibold tabular-nums ${
                              biz.operatingFundsCents < 0 ? 'text-[#8B211F]' : 'text-[#414B2A]'
                            }`}
                          >
                            {formatCents(biz.operatingFundsCents)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#261B16]/65 block text-[10px] uppercase">Supply Stock</span>
                          <span
                            className={`font-semibold tabular-nums ${
                              biz.inputStock < biz.inputUnitsPerDay ? 'text-[#8B211F]' : 'text-[#261B16]'
                            }`}
                          >
                            {biz.inputStock} / {biz.storageCapacity} ({comm.unitLabel}s)
                          </span>
                        </div>
                        <div>
                          <span className="text-[#261B16]/65 block text-[10px] uppercase">Daily Operating Costs</span>
                          <span className="font-semibold text-[#8B211F] tabular-nums">
                            -{formatCents(biz.dailyPayrollCents + biz.dailyMaintenanceCents + biz.dailyRentCents)}/day
                          </span>
                          <span className="text-[10px] text-[#261B16]/65 block">
                            (Incl. {formatCents(biz.dailyRentCents)} rent/carry)
                          </span>
                        </div>
                        <div>
                          <span className="text-[#261B16]/65 block text-[10px] uppercase">Last Day Net</span>
                          <span
                            className={`font-semibold tabular-nums ${
                              biz.lastDailyProfitCents >= 0 ? 'text-[#414B2A]' : 'text-[#8B211F]'
                            }`}
                          >
                            {formatSignedCents(biz.lastDailyProfitCents)}
                          </span>
                        </div>
                      </div>

                      {!isClosed ? (
                        <div className="space-y-2 pt-1">
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => onRestockBusiness(biz.id, 4, false)}
                              className="min-h-[44px] px-2.5 bg-[#E7D2AB] hover:bg-[#DFC495] border border-[#261B16]/40 text-[#261B16] font-typewriter text-[11px] uppercase"
                            >
                              Supply 4 Cargo
                            </button>
                            <button
                              type="button"
                              onClick={() => onRestockBusiness(biz.id, 4, true)}
                              className="min-h-[44px] px-2.5 bg-[#414B2A] hover:bg-[#333C20] text-[#F2E3C5] font-typewriter text-[11px] uppercase"
                            >
                              Order 4 ({formatCents(askCents * 4)})
                            </button>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => onContributeBusinessCapital(biz.id, 25000, 'player_cash')}
                              className="min-h-[44px] px-2.5 bg-[#24140F] hover:bg-[#3A2118] text-[#D2B47A] font-typewriter text-[10px] uppercase"
                            >
                              Contribute $250 Cash
                            </button>
                            <button
                              type="button"
                              onClick={() => onContributeBusinessCapital(biz.id, 50000, 'player_bank')}
                              className="min-h-[44px] px-2.5 bg-[#34505B] hover:bg-[#283E47] text-[#F2E3C5] font-typewriter text-[10px] uppercase"
                            >
                              Contribute $500 Bank
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="font-typewriter text-[11px] text-[#8B211F] border-t border-[#8B211F]/30 pt-2">
                          Closed due to sustained insolvency on Day {biz.closedDay ?? world.day}. Unpaid obligations remain in your active debt ledger.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
