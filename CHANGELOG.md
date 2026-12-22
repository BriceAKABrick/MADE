## Alpha 0.2.0 update

Fixed four NPC test references, added eight regression tests, protected save recovery and improved trading, goals and hiring.

# Changelog — MADE (Chicago, 1986)

All notable changes to **MADE** are documented in this file.

## [Alpha 0.2.6] — Return Summary Fix (2026-12-22)

### Fixed
- **"While You Were Away" no longer keeps reopening (`src/App.tsx`):** Closing it with the X or Escape now counts as seen. Before, only "Dismiss" did, so it came back on the next clock tick or action.

### Changed
- **Shorter breaks no longer open it (`src/core/simulation.ts`):** It appears only after a full game day away (one real hour). Time still passes and bills are still charged during shorter breaks.

---

## [Alpha 0.2.5] — Promotion Rules & Tutorial (2026-12-22)

### Added
- **First-days tutorial (`src/core/tutorial.ts`, `src/components/TutorialGuide.tsx`):** Four steps: work a shift, buy goods, talk to a contact, take an assignment. Steps count in any order. Players can hide it, and Settings can show it again.
- **Promotion checklist (`src/components/PeopleScreen.tsx`):** A family contact's page lists what they need before backing your next rank, and what is done.
- **Tests (`src/core/progression.test.ts`):** Five tests for promotions, short weeks, tutorial order and older saves.

### Fixed
- **Deals now count toward promotion (`src/core/npcEngine.ts`):** Associate needs 2 family deals, Soldier 6 and Caporegime 12. These limits were in `config.ts` but never checked. Negotiated deals and completed assignments count; direct "Pay Cash" purchases do not.
- **Soldier needs 2 paid weeks:** Also in `config.ts` but never checked.
- **One short weekly envelope no longer blocks promotion forever (`src/core/simulation.ts`):** Each later full week makes good one short week.

### Changed
- Test 13 in `simulation.test.ts` now gives the player 12 family deals, because Caporegime requires them.
- Saves from before 0.2.5 still load. Players past day 7, or already in a family, are not shown the tutorial. Ranks already earned are kept.

---

## [Alpha 0.1.4] — Mobile Experience Update

### Added
- **SVG Map Coordinate & Multi-Touch Gesture Engine (`src/core/mapMath.ts`, `src/core/mapMath.test.ts`):** Pure `1000x1000` `xMidYMid meet` coordinate conversion, viewport-scaled 1-finger panning, true 2-finger pinch-to-zoom centered on midpoint with seamless 2->1 finger release, mobile double-tap zoom, desktop cursor-centered wheel zoom, edge-safe pan clamping, zoom-adaptive `>=44px` marker hitboxes, overlap disambiguation picker (`map-cluster-picker`), and 7 deterministic unit tests (`68 / 68` total passing tests).
- **Portrait-Friendly Cook County Penitentiary Schematic (`src/components/PrisonScreen.tsx`):** Dedicated 2-column mobile architectural blueprint (`sm:hidden`) displaying all 7 prison wings with legible `12px` labels, active room indicator, and direct tap-to-act controls while preserving the horizontal SVG blueprint on wider screens.
- **Accessible Map Legend & Search Drawer (`src/components/CityMapScreen.tsx`):** Added toggleable marker legend (`Key`), `44x44px` `+`/`−`/Center/Reset buttons with live zoom readout, and an auto-closing `Places (N)` / Search Results drawer.
- **Documentation:** Added `ALPHA_0_1_4_MOBILE_REPORT.md` documenting multi-viewport Chromium verification across `360x800`, `390x844`, `412x915`, `430x932`, and `1280x800`.

### Fixed
- **Mobile Viewport & Safe-Area Foundation (`src/index.css`, `src/App.tsx`, `TopHeader.tsx`, `BottomNav.tsx`, `TitleScreen.tsx`, `CharacterCreation.tsx`, `Modals.tsx`):** Switched rigid `h-screen` containers to `100dvh`, added `env(safe-area-inset-*)` padding, eliminated horizontal page overflow across all screens, upgraded all primary interactive controls across every screen to `>=44px` touch targets, and replaced single-line truncated feedback toasts with a multi-line wrapping feedback banner and `44x44px` Dismiss control.
- **Mobile Property Dossier Bottom Sheet (`src/components/CityMapScreen.tsx`):** Replaced fixed-pixel `bottom-[56px]` positioning with an in-container dynamic bottom sheet (`max-h-[74%]`) guaranteed never to cover `BottomNav`, added sticky header + independent body scroll, and synchronized offer reviewing quantities reactively on offer updates/exhaustion.
- **Mobile Copy & Header Wrapping (`TitleScreen.tsx`, `TopHeader.tsx`):** Added touch-specific hint copy on mobile (`sm:hidden`) and responsive brass status-strip wrapping so long ranks, prison labels, and balances remain legible at `360px` width.

---

## [Alpha 0.1.3a] — Economic Reliability Patch

### Fixed
- **Negotiated Trade Validation & Anti-Replay (`src/core/npcEngine.ts`, `src/core/economy.ts`, `src/App.tsx`):** Bound negotiated property trades to live `offerId`, `offerVersion`, `counterpartyAccountId`, and `expiresDay` via shared validation in `buyCommodity()` / `sellCommodity()`, eliminated silent Spot Market fallback on exhausted/replaced property offers, enforced single handling-time clock consumption via `advanceTradeClockMinutes()`, and prevented duplicate settlement with stable `settlementTxId` + `settled` guards.
- **Property Inventory Conservation (`src/core/economy.ts`, `src/core/money.ts`, `src/core/npcEngine.ts`):** Added pre-payment buyer storage capacity checks (`getPropertyAvailableReceiveCapacity`) in both `buildTradePreview()` and `sellCommodity()` (eliminating silent `Math.min` stock destruction on full businesses like `Halsted Corner Grocer` `24/24`) and backed `sell_to_player` wholesale offers with real physical stock (`prop.merchandiseStock` / `biz.inputStock`).
- **Debt Counterparty Ownership (`src/core/money.ts`, `src/core/economy.ts`, `src/core/npcEngine.ts`, `src/components/PeopleScreen.tsx`):** Recorded explicit `creditorAccountId` (`biz:*`, `org:*`, `npc:*`, `external_*`) and `representativeNpcId` on `DebtRecord` so business trade-credit repayments and extension fees (e.g., `Fulton Cold Storage` via `Sal Bellomo`) and organization-backed loan repayments route directly to the true funding entity instead of broker personal cash.
- **Unfunded Employer Payroll & Contract Atomicity (`src/core/economy.ts`, `src/core/contracts.ts`):** Removed silent `external_labor_market` subsidies for insolvent named employers and silent `external_consumer_sector` subsidies for unfunded named contract issuers; reordered `completeContract()` so funding validation and idempotent `executeTransfer()` succeed before mutating inventory, fatigue, stress, skills, reputation, contract, or promise state.
- **Combined Cash & Bank Nightly Bill Settlement (`src/core/money.ts`, `src/core/simulation.ts`):** Added `settleObligationFromLiquidFunds()` so midnight housing rent and living/upkeep obligations draw from `player_cash` first and `player_bank` second, applying partial payments and recording arrears strictly for the unpaid shortfall.

### Added
- **21 New Regression Tests (`src/core/simulation.test.ts`):** Expanded automated test coverage from `40` to `61 / 61` passing tests covering all five reliability fixes, save migration round-trips, and end-to-end `$0.00` reconciliation.
- **Explicit Debt Status Breakdown in Stress Harness (`src/core/auditStressTest.ts`) & Patch Report (`ALPHA_0_1_3A_RELIABILITY_REPORT.md`):** Separated `activeDebtCount`, `defaultedDebtCount`, and `totalOutstandingDebtCount` across all 3 seeds over 365 days and documented deferred COGS and succession estate-settlement limitations.

---

## [Alpha 0.1.3] — Economic Integrity

### Added
- **Central Financial Transaction Engine (`src/core/money.ts`):** Atomic integer-cent `executeTransfer()` across all tracked and external-sector accounts with unique `txId` idempotency (`processedTxIds`), strict non-integer/negative rejection, and `reconcileWorldEconomy()` proving `$0.00` world-wide conservation drift.
- **Spot Market Realism (`src/core/economy.ts`, `src/components/LedgerScreen.tsx`):** Separate Ask (`+8.5%`) and Bid (`-8.5%`) quotes, finite Exchange inventory (`availableSupply`), finite Exchange buyer cash budgets (`purchasingBudgetCents`), physical handling time (`20–35 min`), stale property offer validation (`offerVersion`, `expiresDay`), prison trade blocks, and pre-confirmation Trade Previews with instant-liquidation spread warnings.
- **Business Capital Separation & Insolvency Closure:** Real daily commercial rent billed to real landlords, explicit `contributeBusinessCapital()` / `withdrawBusinessFunds()` controls, and persistent `insolvent_closed` business shutdowns with occupancy zeroing, offer/job removal, and player layoff notices.
- **Debt Consolidation, Staged Eviction & Recovery Mechanics:** Consolidated recurring arrears (`recordOrConsolidateArrears`), distinct private/secured loan records, explicit collateral repossession on secured default, staged landlord eviction (`grace -> formal_notice -> final_warning -> evicted`), `PendingDecision` offline eviction protection, `sellPossession()`, `changeHousingTier()` (`$16 / $46 / $68`), and partial debt repayments (`$50 / 25% / Full`).
- **Non-Destructive Save Migration (`v1/v2 -> v3`) & Verification Suite:** Automatic consolidation of legacy duplicate recurring debt rows with exact cent preservation, expanded automated test suite (`40 / 40` passing tests), and multi-seed 365-day stress + early-game playthrough harness (`src/core/auditStressTest.ts`).
- **Documentation:** Added `ALPHA_0_1_3_ECONOMY_REPORT.md`, `ECONOMY_BALANCE.md`, and `DATABASE_SCHEMA.md`.

### Fixed
- **Eliminated Arbitrary NPC Money Creation & Family Rut (`src/core/npcEngine.ts`):** Removed fake `save_cash` cash fabrication (`+$286,763.24` 1-year inflation in Alpha 0.1.2) and broke deterministic Moretti/Bellini utility stalls so all 5 family treasuries are economically active.
- **Eliminated Commodity Ceiling Pinning:** Added price-responsive replenishment and demand dampening so `produce` and `olive_oil` fluctuate cleanly (`0` limit days over 365 days across all 3 seeds, down from permanent `3.0x` ceiling pinning).
- **Unified Nightly Obligations Parity:** Synchronized CityMap Dossier, Ledger Accounts, People Negotiation Desk, Life Record, Inbox, and midnight ticks on `getUpcomingObligationsBreakdown()` (`Rent $46 + Living $18 = $64`).
- **Mobile Ledger Tabs:** Fixed hidden horizontal overflow on portrait phones via responsive 2x2 tab grid (`grid-cols-2 sm:flex`).

### Removed
- **Public Production Developer Cheats:** Permanently removed `+$5,000 Test Capital`, `+1 / +7 Days`, `Test Warrant & Prison`, and `Open Alpha Simulation Audit Tools` from production UI (`Modals.tsx`, `App.tsx`).

---

## [Alpha 0.1.2] — Comprehensive Gameplay & Architecture Audit

### Added
- Completed exhaustive technical, economic, persistence, and gameplay audit documented in `ALPHA_0_1_2_AUDIT.md`, establishing honest baseline metrics and the Alpha 0.1.3 economic remediation roadmap.

---

## [Alpha 0.1.1] — Stage 5 Completion & Stage 6 Kickoff

### Fixed
- **Bail Bond Loop (Stage 5):** Implemented `postBail()` in `src/core/simulation.ts` and added a `Post Bail Bond` control in `LifeScreen` for active Cook County warrants. Posting bail uses balanced integer-cent ledger deductions (`bail_bond`), prevents duplicate payments, reduces stress, and improves courtroom standing.
- **Financial Forecast Parity:** Fixed `getUpcomingObligations()` in `src/core/money.ts` to include daily living expenses ($18/day) and owned possessions' daily upkeep alongside apartment rent, matching `runSingleDayTick()` to the exact cent.
- **Backward-Compatible Save Migration:** Added `migrateWorldState()` in `src/core/persistence.ts` and bumped `GAME_CONFIG.saveVersion` to `2`, allowing existing `v1` local saves and JSON exports to load seamlessly without losing balances, inventory, or NPC memories.

### Added
- **Neighborhood Contracts & Promises (`src/core/contracts.ts`):** Brokers, business owners, family members, and attorneys now offer grounded contracts (`deliver_commodity`, `collect_marker`, `audit_books`) linked to real inventory, fatigue, integer-cent payouts (`contract_payout`), and tracked `PromiseRecord` deadlines. Missing a deadline marks the promise `broken` and creates permanent negative NPC memories.
- **Chicago Dealers — Possessions & Vehicles (`src/core/economy.ts`, `LifeScreen.tsx`):** Added purchasable attire, storage lockers, vehicles (`1980 Oldsmobile Cutlass`, `1981 Ford Econoline Cargo Van`), and timepieces (`possession_purchase`). Owned storage upgrades and vehicles expand live cargo capacity and carry real daily upkeep.
- **Debt Extension Negotiation (`src/core/npcEngine.ts`, `PeopleScreen.tsx`):** Players owing active markers to NPC creditors can sit down at the Negotiation Desk to negotiate a 7-day due-date extension.
- **Caporegime Promotion Tier (`src/core/npcEngine.ts`):** Made Soldiers with sustained clean weekly kick-up envelopes (`weeksPaidKickUp >= 4`), high street standing, and sponsor trust can be elevated to Caporegime, expanding family neighborhood influence.
- **Persistent World Succession (`src/core/simulation.ts`, `CharacterCreation.tsx`, `LifeScreen.tsx`):** Implemented Non-Negotiable Principle #20 — retiring a character archives their life to the Chicago Hall of Records (`archivedCharacters`), returns owned deeds to the Chicago estate market, and spawns a successor into the same ongoing world without resetting Day, families, or archives.
- **Expanded Ledger Filters & Unit Tests:** Added `contract_payout`, `possession_purchase`, and `bail_bond` to the Ledger filter; expanded `src/core/simulation.test.ts` from 8 to 14 deterministic test suites.

---

## [Alpha 0.1.0] — Initial Playable Release (Stages 1–5 Core)

### Added
- Vintage 1986 Chicago UI architecture (Title Screen, Character Creation, 4-tab Brass Navigation, Top Header, Settings & Save Export/Import, Web Audio SFX).
- Interactive illustrated 1986 Chicago Street Atlas with 12 neighborhoods, 5 criminal families, territory overlays, and Property Dossier sheets.
- Integer-cent double-entry financial ledger, 8 supply/demand commodities, physical storage limits, employment shifts, bank transfers, debt repayment, and 3 purchasable business types.
- Persistent NPC intelligence with 16 personality traits, episodic memories, hierarchy access gating, Negotiation Desk, Associate/Soldier advancement, and weekly kick-up envelopes.
- Heat-driven CPD investigations, warrants, defense attorneys, Cook County trials, playable Cook County Penitentiary routines, *The Chicago Record* daily newspaper, and offline catch-up summaries.
