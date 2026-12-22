## Alpha 0.2.0 update

NPCs clear aging inventory, stop buying equipment at capacity and evaluate funded vacancies. See the 0.2.0 report for activity and limitations.

# MADE — Economy Balance & Calibration (`Alpha 0.1.3a`)

## 1. Accounting & Monetary Conservation Rules
- All currency values are stored and calculated as **integer cents** (`100` = `$1.00`). Floating-point dollar arithmetic is forbidden in simulation state.
- Every transfer executes atomically via `executeTransfer()` in `src/core/money.ts` with a unique `txId` guarded by `processedTxIds`.
- World money reconciliation holds exact zero drift (`reconciliationDifferenceCents === 0`):
  `CurrentTrackedSupply - (OpeningTrackedSupply + ExternalInflows - ExternalOutflows) === 0`.

## 2. Commodity Market Model (`src/core/config.ts`, `src/core/economy.ts`)
- **8 Commodities:** `produce`, `olive_oil`, `lumber`, `auto_parts`, `spirits`, `tailoring_cloth`, `untaxed_cigarettes`, `watch_lots`.
- **Bid / Ask Spread:**
  - Exchange Ask (player buys from Spot): `Math.round(currentPriceCents * 1.085)` (`+8.5%`)
  - Exchange Bid (player sells to Spot): `Math.round(currentPriceCents * 0.915)` (`-8.5%`)
  - Eliminates risk-free Spot Market round-trip flipping; profits require district arbitrage, broker negotiation, contracts, or genuine price movement.
- **Finite Inventory & Buyer Budgets:**
  - Every commodity tracks finite `availableSupply` (capped at `storageCapacity`) and finite `purchasingBudgetCents` (`market:<commodityId>`).
  - External producers replenish inventory daily using price-responsive replenishment; high prices stimulate deliveries and cool demand, preventing permanent `3.0x` ceiling pinning.
- **Physical Stock Conservation & Negotiation Binding (`Alpha 0.1.3a`):**
  - Property `sell_to_player` offers draw from physical `merchandiseStock` / `biz.inputStock` and never fall back to Spot Market inventory when exhausted, expired, or replaced (`offerId` + `offerVersion` validated across both direct and negotiated trades).
  - Property `buy_from_player` deliveries reject before payment or stock removal whenever buyer storage lacks room for the full delivery quantity.
- **Physical Trade Handling Time:**
  - Same-district exchange/property trade: `20` simulation minutes (consumed **exactly once** on both direct and negotiated settlements).
  - Cross-district trade: `35` simulation minutes.

## 3. Daily Living Costs & Housing Tiers
| Housing Tier | Name | Daily Rent | Notes |
| :--- | :--- | ---: | :--- |
| `boarding_room` | South Branch Boarding Room | `$16.00` | Downsize recovery option & post-eviction fallback |
| `walkup_apartment` | Third-Floor Walk-Up Apt | `$46.00` | Default starting lease |
| `comfortable_flat` | Renovated Two-Flat Suite | `$68.00` | Prestige housing upgrade |

- **Daily Living Expense:** `$18.00/day` (`GAME_CONFIG.dailyLivingExpenseCents = 1800`) for food & transit.
- **Possession Upkeep:** Itemized daily maintenance (`$0–$14/day` depending on owned items/vehicles).
- **Default Starting Nightly Obligations:** `$46` Rent + `$18` Living = **`$64.00/night`** (unified across CityMap, Ledger, People, Life, Inbox, and midnight tick via `getUpcomingObligationsBreakdown`). Nightly obligations settle from `player_cash` first and `player_bank` second (`settleObligationFromLiquidFunds`), applying partial payments and recording arrears only for the unpaid remainder.

## 4. Business Operating Accounting & Employer Funding
- **Strict Fund Separation:** Business operating balances live in `biz.operatingFundsCents` (`biz:<id>`). Player personal cash/bank is never auto-spent to cover business shortfalls; owners transfer funds explicitly via `contributeBusinessCapital` / `withdrawBusinessFunds`.
- **Funded Payroll & Contracts (`Alpha 0.1.3a`):** Named employers (`biz:*`, `org:*`, `npc:*`) and named contract issuers must fund wages and contract payouts from their real accounts with zero silent external-sector subsidies.
- **Daily Operating Costs:** Real inventory consumption, `dailyPayrollCents`, `dailyMaintenanceCents`, and `dailyRentCents` (transferred directly to the real landlord account). *(Note: daily business profit is currently cash-basis; historical inventory COGS accounting is scheduled for a future pass.)*
- **Insolvency Closure:** Sustained operating arrears (`insolventDays >= 5`) permanently close the business (`closureStatus = 'insolvent_closed'`, `isOpen = false`), vacate occupancy (`0`), remove job/trade offers, lay off an employed player, and preserve unpaid arrears.

## 5. Debt Consolidation, Creditor Ownership, Eviction & Recovery
- **True Creditor Ownership (`Alpha 0.1.3a`):** Every `DebtRecord` tracks `creditorAccountId` (`biz:*`, `org:*`, `npc:*`, or explicit `external_*`) and optional `representativeNpcId` so trade-credit repayments, org loan repayments, and debt extension fees route directly to the true funding entity rather than a representative broker's personal cash.
- Recurring missed obligations of the same `obligationType` + creditor consolidate into a single active `DebtRecord`; separate private/syndicate loans stay distinct.
- **Landlord Escalation Stages:** `grace` (days 1–2) -> `formal_notice` (days 3–5) -> `final_warning` (days 6–8) -> `evicted` (day 9+, downsizing to `boarding_room` while preserving arrears).
- **Offline Protection:** During offline catch-up, eviction termination is paused and recorded as a `PendingDecision` requiring player response.
- **Secured Collateral:** Defaulting on a secured loan repossesses only the explicitly pledged `collateralAssetId`.
- **Recovery Levers:** `sellPossession()` resale liquidity, `changeHousingTier()` rent reduction, legitimate shifts, and partial debt repayments (`$50`, `25%`, `Full`).
