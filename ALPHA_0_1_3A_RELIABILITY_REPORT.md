# MADE — Alpha 0.1.3a Economic Reliability Patch Report

**Build Version:** `Alpha 0.1.3a` (Save Schema `v3`, fully backward-compatible with `v1`, `v2`, and prior `v3` saves)  
**Baseline Commit Reviewed:** `8b9fb453c00dcbf85044e69f7c6dd30e22aec8f9` (`Alpha 0.1.3`)  
**Verification Date:** December 21, 2026  

---

## 1. Exact Source Files Changed

### Core Simulation & Accounting
- `src/core/types.ts` — Extended `DebtRecord` (`creditorAccountId`, `representativeNpcId`, `associatedTransactionId`), `TradeOffer` (`stockSource`), `Property` (`merchandiseStock`), `NegotiationSession` (`offerId`, `offerVersion`, `counterpartyAccountId`, `tradeDirection`, `expiresDay`, `settlementTxId`, `settled`, `handlingMinutes`), and `PurchaseForecast` (`bankBalanceCents`, `combinedLiquidCents`, `projectedCombinedLiquidCents`).
- `src/core/config.ts` — Updated `appVersionLabel` to `'Alpha 0.1.3a'` (retained `saveVersion: 3`).
- `src/core/money.ts` — Added `registerTimeAdvancer` / `advanceTradeClockMinutes`, fixed `resolveOwnerAccountId` to preserve explicit external/prefixed account IDs, added `resolveCreditorEntityFromAccount`, `resolveDebtCreditorAccountId`, `settleObligationFromLiquidFunds` (cash-first, bank-second combined settlement), `getPropertyMerchandiseUnits`, `syncPropertyStorageUsed`, `getPropertyAvailableReceiveCapacity`; updated `recordOrConsolidateArrears`, `buildPurchaseForecast`, and `buildTradePreview` (pre-execution buyer storage capacity check).
- `src/core/worldGen.ts` — Seeded physical `prop.merchandiseStock` and `offer.stockSource = 'property_merchandise'` on initial `sell_to_player` offers, synchronized `prop.storageUsed`, and populated `creditorAccountId` / `representativeNpcId` on initial background debts.
- `src/core/economy.ts` — Unified property offer validation in `buyCommodity` and `sellCommodity` (`expectedOfferId`, `expectedOfferVersion`, `allowNegotiatedPriceOverride`, `requirePropertyOffer`, zero Spot Market fallback for properties, physical stock conservation, pre-payment buyer storage validation without `Math.min` truncation, exact business/org creditor attribution on credit sales); removed silent `external_labor_market` fallback for insolvent named employers in `workCurrentShift`; routed `repayDebt` through `resolveDebtCreditorAccountId` while preserving contact relationship updates via `representativeNpcId ?? creditorId`.
- `src/core/npcEngine.ts` — Bound `startNegotiation` strictly to real live property offers (`offerId`, `offerVersion`, `counterpartyAccountId`, `tradeDirection`, `expiresDay`, stable `settlementTxId`); hardened `evaluateNegotiationMove` with anti-replay protection (`settled` + `processedTxIds`), shared `buyCommodity`/`sellCommodity` settlement, single handling-time clock advance (`advanceTradeClockMinutes`), true `org:*`/`npc:*` credit ownership, and representative-aware debt extension fee routing; updated `runAutonomousNPCDecisions` so wholesale offers draw from real physical stock and buy offers respect free storage capacity.
- `src/core/contracts.ts` — Added `resolveContractPayerAccount` enforcing real issuer funding (`org:*`, owned `biz:*`, or `npc:*`) with zero silent fallback to `external_consumer_sector`, added funding availability gating in `getAvailableContractForNpc`, and reordered `completeContract` so all validation and idempotent `executeTransfer` (`txId: contract_settle_<id>`) succeed before mutating inventory, fatigue, stress, skills, reputation, contract, or promise state.
- `src/core/persistence.ts` — Extended `migrateWorldState` to backfill `prop.merchandiseStock` / `offer.stockSource` and deterministically backfill `debt.creditorAccountId` / `representativeNpcId` without inventing or rewriting legacy ownership.
- `src/core/simulation.ts` — Switched nightly housing rent and living/upkeep settlement in `runSingleDayTick` to `settleObligationFromLiquidFunds` (cash first, bank second, arrears only for unpaid shortfall), updated overdue debt contact lookup to `debt.representativeNpcId ?? debt.creditorId`, populated creditor metadata on succession starting debts, and registered `advanceSimulationTime` via `registerTimeAdvancer`.

### UI Integration, Tests & Stress Harness
- `src/App.tsx` — Passed `expectedOfferId` on direct property offers, prevented fabricated unbacked trade negotiations in `handleStartTradeNegotiation`, matched `representativeNpcId` in `handleStartDebtExtension`, and ensured negotiated trades do not double-advance time.
- `src/components/PeopleScreen.tsx` — Matched `d.creditorId === selectedNpc.id || d.representativeNpcId === selectedNpc.id` so representative brokers still surface active debt extension actions.
- `src/components/TitleScreen.tsx` — Bound visible version label to `GAME_CONFIG.appVersionLabel` (`Alpha 0.1.3a`).
- `src/core/simulation.test.ts` — Retained all 40 existing tests intact and added 21 new Alpha 0.1.3a regression tests (`61 / 61` passing).
- `src/core/auditStressTest.ts` — Separated `activeDebtCount`, `defaultedDebtCount`, and `totalOutstandingDebtCount` in multi-seed and offline reports, and updated playthrough Step 4 to trade against real active property offers.

---

## 2. Before-and-After Reproduction Results for All 5 Defects

| Defect | Before (`Alpha 0.1.3`) | After (`Alpha 0.1.3a`) | Verified By |
| :--- | :--- | :--- | :--- |
| **1. Negotiated Trade Validation** | Opening a negotiation on Moretti Imports' 6-unit olive oil offer, exhausting all 6 units via direct purchase, and accepting the negotiation still purchased an extra phantom unit for `$78` (via Spot Market fallback) and skipped/duplicated handling time. | Exhausted, expired, or replaced offers (`offerId` / `offerVersion` mismatch) are rejected immediately via shared validation in `buyCommodity` / `sellCommodity`; the negotiation closes as `'rejected'`, zero units or cash move, handling time advances `0` minutes on rejection and **exactly once** on valid settlement, and duplicate/replayed settlement is blocked via `settled` + `settlementTxId`. | Tests `41`, `42`, `43`, `44`, `45`, `46` |
| **2. Property Inventory Conservation** | Selling 4 units of produce to `Halsted Corner Grocer` at full storage (`24/24`) paid the player, removed all 4 units from player inventory, and silently clamped `biz.inputStock` via `Math.min(24, 24 + 4)` — destroying 4 physical units. | `buildTradePreview` and `sellCommodity` validate `getPropertyAvailableReceiveCapacity` **before** any payment or inventory mutation. At `24/24`, the sale is rejected with zero cash paid and all 4 player units intact. At `20/24`, delivering 4 units arrives at exact `24/24`. Property `sell_to_player` offers draw from and decrement real `merchandiseStock` / `inputStock`. | Tests `47`, `48`, `49` |
| **3. Debt Counterparty Ownership** | Buying produce on credit from `Fulton Cold Storage` via broker `Sal Bellomo` recorded `creditorId: 'npc_romano_broker'`, routing repayments into Sal's personal pocket cash instead of Fulton Cold Storage's operating account. | Trade credit records `creditorId: 'biz_fulton_warehouse'`, `creditorAccountId: 'biz:biz_fulton_warehouse'`, and `representativeNpcId: 'npc_romano_broker'`. Repayments and debt extension fees credit `biz:biz_fulton_warehouse` while Sal's personal cash remains untouched (and Sal still tracks broker relationship/memory). Same strict ownership applies to `org:*` loans and explicit `external_*` accounts. | Tests `50`, `51`, `52`, `59` |
| **4. Unfunded Employers & Contracts** | Insolvent named employers (`Halsted Corner Grocer` at `$0` business + `$0` owner cash) silently fell back to `external_labor_market`; unfunded named contract issuers fell back to `external_consumer_sector` and/or mutated player inventory and fatigue before payment succeeded. | Named employers must fund payroll from real business/owner/org accounts (zero silent `external_labor_market` subsidy). Named contract issuers must fund payouts from real org/business/NPC accounts (zero silent `external_consumer_sector` subsidy). `completeContract` validates and executes `executeTransfer` **before** deducting inventory, adding fatigue/stress, awarding skills, or updating contract/promise status. | Tests `53`, `54`, `55` |
| **5. Combined Cash & Bank Settlement** | With `$40` cash + `$40` bank (`$80` liquid) against `$64` nightly obligations, midnight settlement checked cash and bank separately, paid `$0`, and created `$64` of false arrears. | `settleObligationFromLiquidFunds` draws from `player_cash` first and `player_bank` second (`$40` + `$40` pays `$64`, leaving `$16` liquid and `$0` arrears; `$20` + `$20` pays `$40` toward rent, recording only `$6` rent arrears + `$18` living arrears = `$24` total). Partial rent payments credit `external_landlords` for the paid portion and create arrears only for the unpaid remainder. | Tests `56`, `57`, `58` |

---

## 3. Automated Test Suite Results (`61 / 61 PASS`)

Executed via `npx --yes tsx --test src/core/simulation.test.ts` (**61 passed, 0 failed**, ~`929 ms`):

### Retained Alpha 0.1.0–0.1.3 Tests (`1–40`) — All `40 / 40` PASS
1. `1. seeded world generation is deterministic and uses integer cents` — **PASS**
2. `2. buy and sell commodity updates inventory, cash, storage, and balanced ledger` — **PASS**
3. `3. cannot exceed physical storage capacity` — **PASS**
4. `4. employment shifts pay exact wages, add fatigue, and improve skills with diminishing returns` — **PASS**
5. `5. negotiation evaluates counteroffers, records NPC memory, and can reject insulting lowballs` — **PASS**
6. `6. rank progression requires relationship and reputation milestones, not instant promotion` — **PASS**
7. `7. time progression advances days once per calendar day without duplicate rent billing` — **PASS**
8. `8. offline catch-up produces real summary and preserves prison sentences` — **PASS**
9. `9. v1 save migration upgrades cleanly to v3 without losing balances or NPC memory` — **PASS**
10. `10. possessions expand physical storage capacity and match midnight obligation forecasts to the cent` — **PASS**
11. `11. posting bail deducts exact integer cents, marks warrant bailPaid, and records bail_bond ledger entry` — **PASS**
12. `12. neighborhood contracts deliver real inventory for payout and record broken promises if missed` — **PASS**
13. `13. debt extension negotiation extends due day and Caporegime promotion requires sustained kick-up` — **PASS**
14. `14. persistent world succession archives outgoing character while preserving ongoing Chicago state` — **PASS**
15. `15. central transaction engine enforces integer cents and rejects zero/negative/fractional amounts` — **PASS**
16. `16. duplicate txId idempotency guard blocks replay without altering balances or external flows` — **PASS**
17. `17. unfunded transfer rejection leaves payer and recipient balances completely unchanged` — **PASS**
18. `18. multi-day world simulation reconciles to exact $0.00 difference across all tracked entities` — **PASS**
19. `19. NPC autonomous saving decisions never create arbitrary cash from nothing` — **PASS**
20. `20. Moretti and Bellini family treasuries are active and no longer frozen over 30 days` — **PASS**
21. `21. Spot Market finite inventory depletion blocks buying beyond availableSupply` — **PASS**
22. `22. Spot Market finite buyer budget blocks selling beyond purchasingBudgetCents without deleting inventory` — **PASS**
23. `23. Bid/Ask spread prevents instant Spot Market round-trip profit and warns in TradePreview` — **PASS**
24. `24. stale property offer rejection blocks outdated offerVersion, changed price, and expired offers` — **PASS**
25. `25. trade handling time differentiates same-district vs cross-district and trades are blocked in prison` — **PASS**
26. `26. dynamic commodity pricing prevents produce and olive_oil from permanently pinning at 3.0x ceiling` — **PASS**
27. `27. business dailyRentCents is deducted each day and transferred to the real landlord account` — **PASS**
28. `28. business funds stay strictly separate from personal cash and shortfalls never auto-spend personal cash` — **PASS**
29. `29. explicit contributeBusinessCapital and withdrawBusinessFunds balance with zero reconciliation drift` — **PASS**
30. `30. sustained business insolvency closes business permanently, lays off player, and clears occupancy & offers` — **PASS**
31. `31. recurring rent arrears consolidate into a single DebtRecord over 30+ unpaid days` — **PASS**
32. `32. distinct private loans remain separate debt records and are never merged into rent arrears` — **PASS**
33. `33. staged eviction moves player to boarding room while preserving arrears and leaving unrelated assets untouched` — **PASS**
34. `34. secured loan default repossesses only the explicitly pledged collateral asset` — **PASS**
35. `35. sellPossession and changeHousingTier enable legitimate financial recovery` — **PASS**
36. `36. unified obligations parity across breakdown, forecast, and midnight settlement` — **PASS**
37. `37. offline catch-up single-bills each day, reconciles to $0.00, and pauses automatic eviction termination` — **PASS**
38. `38. v2 -> v3 save migration consolidates 35 legacy rent rows with exact cent preservation` — **PASS**
39. `39. property purchase credits real seller account and settles prior operating funds cleanly` — **PASS**
40. `40. production UI contains zero public developer cheats in Modals.tsx and App.tsx` — **PASS**

### New Alpha 0.1.3a Regression Tests (`41–61`) — All `21 / 21` PASS
41. `41. exhausted property offer cannot settle through an existing active negotiation (Moretti Imports olive oil)` — **PASS**
42. `42. replaced property offer (new offerId or offerVersion) invalidates an active negotiation` — **PASS**
43. `43. valid negotiated counteroffer price settles cleanly at the agreed negotiated unit price` — **PASS**
44. `44. negotiated purchase consumes handling time exactly once` — **PASS**
45. `45. negotiated sale consumes handling time exactly once` — **PASS**
46. `46. completed negotiation cannot settle twice even if stale session object is replayed` — **PASS**
47. `47. selling to a business with full storage (Halsted Corner Grocer 24/24) rejects before payment or stock loss` — **PASS**
48. `48. delivery fitting available business storage capacity (20/24 + 4) transfers exact quantity with zero loss` — **PASS**
49. `49. property wholesale sell_to_player offers deplete real physical merchandiseStock and never fabricate phantom units` — **PASS**
50. `50. trade-credit repayments reach the business that supplied the goods (Fulton Cold Storage, NOT Sal Bellomo)` — **PASS**
51. `51. organization-backed loan repayments reach the exact organization treasury, not broker personal cash` — **PASS**
52. `52. explicit external creditor accounts (landlords, consumer sector, labor market) receive their own repayments` — **PASS**
53. `53. unfunded named employers cannot trigger unexplained external_labor_market wage subsidies` — **PASS**
54. `54. unfunded named contract issuers cannot trigger unrelated external_consumer_sector payouts` — **PASS**
55. `55. failed contract settlement preserves player inventory, fatigue, stress, skills, reputation, contract, and promise state` — **PASS**
56. `56. $40 cash + $40 bank successfully pays $64 nightly obligations leaving $16 liquid and $0 arrears` — **PASS**
57. `57. $20 cash + $20 bank pays $40 and records ONLY the unpaid $24 of nightly obligations` — **PASS**
58. `58. partial rent payments record only the unpaid rent arrears and increment missed-rent progression` — **PASS**
59. `59. debt extension fee negotiated via representative broker routes to the actual business creditor account` — **PASS**
60. `60. updated debt records and v1/v2/v3 saves survive migrateWorldState round-trip with exact creditor ownership` — **PASS**
61. `61. end-to-end reliability suite across trades, credit, contracts, employment, repayment, and combined bills reconciles to exact $0.00` — **PASS**

---

## 4. Save Migration Behavior (`v1`, `v2`, `v3`, and `0.1.3a` Debt/Stock Fields)

`migrateWorldState()` in `src/core/persistence.ts` remains fully non-destructive and backward-compatible across `v1`, `v2`, and `v3` saves (`GAME_CONFIG.saveVersion = 3`):
- **Legacy `v1` & `v2` saves:** Consolidate duplicate legacy recurring rent/living rows while preserving exact total `remainingCents`, normalize `system_landlord` to `external_landlords` / `external_consumer_sector`, initialize `housingTier`, `economicFlowStats`, and `processedTxIds`, and calibrate opening supply so reconciliation begins cleanly at `$0.00`.
- **Debt Ownership Backfill (Pre-0.1.3a `v3` & Legacy Saves):** Existing debts missing `creditorAccountId` deterministically backfill via `resolveDebtCreditorAccountId()` (`biz:*`, `org:*`, `npc:*`, or explicit `external_*`) without rewriting or inventing historical ownership. Existing `creditorAccountId` and `representativeNpcId` fields round-trip unchanged.
- **Property Wholesale Stock Backfill:** Pre-0.1.3a properties missing `merchandiseStock` initialize `{}` and, if a live `sell_to_player` offer is present, determine `stockSource` (`'business_input'` vs `'property_merchandise'`) and ensure `merchandiseStock[commodityId]` backs at least `offer.quantityAvailable`, then synchronize `storageUsed`.

---

## 5. Updated 3-Seed 365-Day Stress Test Results

Executed via `npx --yes tsx src/core/auditStressTest.ts` across all three baseline seeds (`19860501`, `19861014`, `19861225`).  
Note: `Active Debts`, `Defaulted Debts`, and `Total Outstanding Debts` are reported separately (idle player is evicted to boarding room after missed rent, leaving `1` defaulted rent arrears record + `1` active living arrears record = `2` total outstanding records).

### Seed `19860501`
| Interval | Day | Recon Diff | Tracked Supply | Active Debts | Defaulted Debts | Total Outstanding | Debt Total | Housing (Evictions) | Biz Open | Pinned Commodities | Moretti / Bellini Treasury | Produce / Olive Oil | JSON Size |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- | ---: | ---: | :--- | :--- | ---: |
| `+1d` | 2 | `$0.00` | `$2,845,155.94` | 0 | 0 | 0 | `$0.00` | `walkup_apartment` (0) | 7/7 | 0 | `$485,062` / `$740,000` | `$44.78` / `$84.67` | `102.4 KB` |
| `+7d` | 8 | `$0.00` | `$2,854,628.07` | 0 | 0 | 0 | `$0.00` | `walkup_apartment` (0) | 7/7 | 0 | `$485,575` / `$740,000` | `$49.74` / `$96.12` | `116.7 KB` |
| `+30d` | 31 | `$0.00` | `$2,887,809.74` | 1 | 1 | 2 | `$1,028.35` | `boarding_room` (1) | 7/7 | 0 | `$488,278` / `$740,700` | `$54.08` / `$99.97` | `149.3 KB` |
| `+90d` | 91 | `$0.00` | `$2,998,416.85` | 1 | 1 | 2 | `$3,711.01` | `boarding_room` (1) | 7/7 | 0 | `$493,018` / `$741,740` | `$52.02` / `$104.01` | `159.4 KB` |
| `+365d` | 366 | `$0.00` | `$3,519,000.72` | 1 | 1 | 2 | `$35,286.86` | `boarding_room` (1) | 7/7 | 0 | `$509,438` / `$745,305` | `$52.27` / `$100.49` | `161.6 KB` |

### Seed `19861014`
| Interval | Day | Recon Diff | Tracked Supply | Active Debts | Defaulted Debts | Total Outstanding | Debt Total | Housing (Evictions) | Biz Open | Pinned Commodities | Moretti / Bellini Treasury | Produce / Olive Oil | JSON Size |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- | ---: | ---: | :--- | :--- | ---: |
| `+1d` | 2 | `$0.00` | `$2,845,202.47` | 0 | 0 | 0 | `$0.00` | `walkup_apartment` (0) | 7/7 | 0 | `$485,062` / `$740,000` | `$45.35` / `$84.68` | `102.4 KB` |
| `+7d` | 8 | `$0.00` | `$2,856,434.48` | 0 | 0 | 0 | `$0.00` | `walkup_apartment` (0) | 7/7 | 0 | `$485,434` / `$740,350` | `$50.71` / `$91.87` | `115.1 KB` |
| `+30d` | 31 | `$0.00` | `$2,886,967.44` | 1 | 1 | 2 | `$1,028.35` | `boarding_room` (1) | 7/7 | 0 | `$486,982` / `$741,050` | `$52.24` / `$101.66` | `148.1 KB` |
| `+90d` | 91 | `$0.00` | `$2,995,208.45` | 1 | 1 | 2 | `$3,711.01` | `boarding_room` (1) | 7/7 | 0 | `$490,980` / `$742,520` | `$52.81` / `$102.17` | `161.7 KB` |
| `+365d` | 366 | `$0.00` | `$3,521,659.84` | 1 | 1 | 2 | `$35,286.86` | `boarding_room` (1) | 7/7 | 0 | `$510,793` / `$740,774` | `$52.40` / `$100.17` | `161.8 KB` |

### Seed `19861225`
| Interval | Day | Recon Diff | Tracked Supply | Active Debts | Defaulted Debts | Total Outstanding | Debt Total | Housing (Evictions) | Biz Open | Pinned Commodities | Moretti / Bellini Treasury | Produce / Olive Oil | JSON Size |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- | ---: | ---: | :--- | :--- | ---: |
| `+1d` | 2 | `$0.00` | `$2,844,732.20` | 0 | 0 | 0 | `$0.00` | `walkup_apartment` (0) | 7/7 | 0 | `$485,161` / `$740,000` | `$45.02` / `$84.40` | `102.6 KB` |
| `+7d` | 8 | `$0.00` | `$2,855,016.55` | 0 | 0 | 0 | `$0.00` | `walkup_apartment` (0) | 7/7 | 0 | `$485,533` / `$740,700` | `$49.64` / `$92.11` | `115.8 KB` |
| `+30d` | 31 | `$0.00` | `$2,889,366.69` | 1 | 1 | 2 | `$1,028.35` | `boarding_room` (1) | 7/7 | 0 | `$487,478` / `$741,400` | `$53.13` / `$101.45` | `148.4 KB` |
| `+90d` | 91 | `$0.00` | `$2,999,274.18` | 1 | 1 | 2 | `$3,711.01` | `boarding_room` (1) | 7/7 | 0 | `$493,498` / `$743,943` | `$53.43` / `$101.95` | `161.7 KB` |
| `+365d` | 366 | `$0.00` | `$3,521,598.90` | 1 | 1 | 2 | `$35,286.86` | `boarding_room` (1) | 7/7 | 0 | `$511,598` / `$744,396` | `$51.78` / `$100.44` | `161.3 KB` |

### 14-Day Offline Catch-Up Validation
- `elapsedDays`: `14` (`Day 1 -> Day 15`)
- `housingTierAfterOffline`: `'walkup_apartment'` (automatic eviction properly held)
- `pendingDecisionsCount`: `1` (actionable eviction notice preserved)
- `activeDebtCount`: `2` | `defaultedDebtCount`: `0` | `totalOutstandingDebtCount`: `2` (`$947.87` total)
- `reconciliationDiffCents`: `0` (`$0.00`)

---

## 6. Remaining Known Economic Limitations (Intentionally Deferred Past Alpha 0.1.3a)

As documented in Section 9 of the Alpha 0.1.3a specification, two deeper accounting design improvements are acknowledged and tracked without expanding this patch's scope:

1. **Business Profit Reporting & Inventory Cost Accounting (COGS):**  
   `processDailyBusinesses()` currently reports daily business profit on a cash-flow basis (`dailyRevenue - dailyPayroll - dailyMaintenance - dailyRent`) without deducting per-unit historical inventory acquisition cost (Cost of Goods Sold) when stock is consumed. Proper weighted-average or FIFO COGS tracking for business inventory is scheduled for a future accounting pass.
2. **Character Succession Estate Settlement vs. Reconciliation Re-Baselining:**  
   `continueNewCharacterInExistingWorld()` currently archives the outgoing character, releases player-owned deeds to the Chicago estate market, initializes the successor's opening cash/debts, and re-baselines `economicFlowStats.openingTrackedSupplyCents`. A future update will replace re-baselining with an explicit, ledger-tracked estate settlement flow (probate/liquidation, creditor payoff, inheritance/tax transfers, and successor funding).

---

## 7. Verification & Regression Status

- **Unit & Regression Suite:** `61 / 61` passing (`npx --yes tsx --test src/core/simulation.test.ts`).
- **Multi-Seed 365-Day Stress Test:** `0c` reconciliation drift across all 3 seeds and all checkpoints; `0` pinned commodities; all 7 businesses open and solvent; all 5 family treasuries active.
- **TypeScript & Production Build:** `tsc --noEmit` (`0` errors) and `npm run build` (Vite production bundle) succeeded cleanly.
- **Live Browser Verification:** Verified Title Screen (`Alpha 0.1.3a · Local Profile`) and live Chicago Street Atlas (`?autostart=1`) in headless Chromium (`1280x800`) with `0` console errors and `0` warnings.
- **Newly Discovered Regressions:** **None.**
