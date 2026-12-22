# MADE — Economy Balance & Calibration (`Alpha 0.1.3`)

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
- **Physical Trade Handling Time:**
  - Same-district exchange/property trade: `20` simulation minutes.
  - Cross-district trade: `35` simulation minutes.

## 3. Daily Living Costs & Housing Tiers
| Housing Tier | Name | Daily Rent | Notes |
| :--- | :--- | ---: | :--- |
| `boarding_room` | South Branch Boarding Room | `$16.00` | Downsize recovery option & post-eviction fallback |
| `walkup_apartment` | Third-Floor Walk-Up Apt | `$46.00` | Default starting lease |
| `comfortable_flat` | Renovated Two-Flat Suite | `$68.00` | Prestige housing upgrade |

- **Daily Living Expense:** `$18.00/day` (`GAME_CONFIG.dailyLivingExpenseCents = 1800`) for food & transit.
- **Possession Upkeep:** Itemized daily maintenance (`$0–$14/day` depending on owned items/vehicles).
- **Default Starting Nightly Obligations:** `$46` Rent + `$18` Living = **`$64.00/night`** (unified across CityMap, Ledger, People, Life, Inbox, and midnight tick via `getUpcomingObligationsBreakdown`).

## 4. Business Operating Accounting
- **Strict Fund Separation:** Business operating balances live in `biz.operatingFundsCents` (`biz:<id>`). Player personal cash/bank is never auto-spent to cover business shortfalls; owners transfer funds explicitly via `contributeBusinessCapital` / `withdrawBusinessFunds`.
- **Daily Operating Costs:** Real inventory consumption, `dailyPayrollCents`, `dailyMaintenanceCents`, and `dailyRentCents` (transferred directly to the real landlord account).
- **Insolvency Closure:** Sustained operating arrears (`insolventDays >= 5`) permanently close the business (`closureStatus = 'insolvent_closed'`, `isOpen = false`), vacate occupancy (`0`), remove job/trade offers, lay off an employed player, and preserve unpaid arrears.

## 5. Debt Consolidation, Eviction & Recovery
- Recurring missed obligations of the same `obligationType` + creditor consolidate into a single active `DebtRecord`; separate private/syndicate loans stay distinct.
- **Landlord Escalation Stages:** `grace` (days 1–2) -> `formal_notice` (days 3–5) -> `final_warning` (days 6–8) -> `evicted` (day 9+, downsizing to `boarding_room` while preserving arrears).
- **Offline Protection:** During offline catch-up, eviction termination is paused and recorded as a `PendingDecision` requiring player response.
- **Secured Collateral:** Defaulting on a secured loan repossesses only the explicitly pledged `collateralAssetId`.
- **Recovery Levers:** `sellPossession()` resale liquidity, `changeHousingTier()` rent reduction, legitimate shifts, and partial debt repayments (`$50`, `25%`, `Full`).
