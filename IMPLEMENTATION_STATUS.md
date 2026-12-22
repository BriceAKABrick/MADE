## Alpha 0.2.0 update

Persistence and NPC corrections tested. 95 tests passing. Social graph pending.

# MADE — Alpha 0.1 Implementation Status

**Setting:** Chicago, Illinois — 1986  
**Current Build:** Alpha 0.1.4 — Mobile Experience Update (Save Schema `v3`, non-destructively migrated from `v1`, `v2`, and prior `v3` saves)  
**Platform Build:** Responsive Web Application (Verified Portrait Mobile `360x800`–`430x932` + Desktop Executive Desk `1280x800`)

---

## Completed & Verified Stages

### Stage 1 — Foundation, Visual Identity & Mobile Experience (`Alpha 0.1.4` Complete)
- Vintage 1986 Chicago design system (dark leather `#24140F`, espresso `#160D0A`, burgundy `#651D20`, aged paper `#E7D2AB`, brass gold `#B99254`, lake blue `#34505B`, editorial serif + typewriter typography).
- Title Screen (`NEW LIFE`, `CONTINUE`, `SETTINGS`, touch-aware mobile copy), Character Creation dossier with 6 balanced backgrounds and 12 neighborhoods, persistent Top Header with wrapping brass status strip, 4-tab Brass Bottom Navigation (`CITY`, `LEDGER`, `PEOPLE`, `LIFE`, `>=56px` height), multi-line wrapping feedback banner, dynamic `100dvh` + `env(safe-area-inset-*)` layout, `>=44px` primary touch targets across all screens, atomic `localStorage` persistence with backup recovery, and procedural Web Audio SFX.
- Explicit **Local Profile Only** labeling with full JSON save export/import and `v1/v2 -> v3` non-destructive schema migration (`migrateWorldState`).

### Stage 2 — Chicago World & Touch/Pinch Street Atlas (`Alpha 0.1.4` Complete)
- Custom illustrated interactive 1986 Chicago Street Atlas (`src/core/mapMath.ts` + `CityMapScreen.tsx`) with 12 neighborhoods, 5 Italian-American families with dynamic territory influence overlays, exact SVG-space 1-finger pan & 2-finger pinch-to-zoom, mobile double-tap zoom, desktop cursor-centered wheel zoom, zoom-adaptive `>=44px` marker hitboxes, overlap disambiguation picker, searchable `Places` drawer, toggleable legend (`Key`), and in-container mobile Property Dossier bottom sheets.
- Deterministic seeded world generation (`Mulberry32`) with persistent NPCs, properties, businesses, and initial history.

### Stage 3 — Playable Economic Loop & Alpha 0.1.3 / 0.1.3a Economic Reliability (Complete & Reconciled)
- **Central Transaction Engine (`src/core/money.ts`):** All money transfers route atomically through `executeTransfer()` using integer cents, explicit real accounts (`player_cash`, `player_bank`, `biz:*`, `npc:*`, `org:*`, `market:*`, `external_*`), `txId` idempotency (`processedTxIds`), and exact world-wide reconciliation (`reconciliationDifferenceCents === 0`).
- **Unified Obligations & Combined Liquid Settlement (`getUpcomingObligationsBreakdown`, `settleObligationFromLiquidFunds`):** Identical itemized nightly forecasts across CityMap, Ledger, People, Life, Inbox, and midnight ticks, settling obligations from `player_cash` first and `player_bank` second with arrears created strictly for unpaid shortfalls.
- **Realistic Commodity Market & Physical Conservation:** 8 commodities with calibrated dynamic supply/demand pricing (`0` days pinned at ceiling across 365-day multi-seed runs), separate Ask/Bid spreads (`+8.5%` / `-8.5%`), finite Exchange stock & buyer budgets, physical `merchandiseStock` backing property wholesale offers, pre-payment buyer storage capacity enforcement (zero silent stock loss), strict `offerId` / `offerVersion` binding across both direct and negotiated trades, single handling-time consumption, and pre-confirmation Trade Previews.
- **True Creditor Ownership, Funded Employers & Atomic Contracts:** Trade credit, org-backed loans, and external arrears track explicit `creditorAccountId` and `representativeNpcId` so repayments and extension fees credit the real funding entity; named employers and contract issuers fund payouts from real accounts with zero silent external subsidies, and contracts settle funds before mutating player inventory or stats.
- **Business Accounting & Insolvency:** Real daily rent paid to real landlords, strictly separated business operating accounts (`contributeBusinessCapital` / `withdrawBusinessFunds`), and persistent insolvency closures (`insolvent_closed`) with job/offer removal and player layoffs.
- **Debt Consolidation & Recovery:** Recurring arrears consolidate into single structured accounts (`grace -> formal_notice -> final_warning -> evicted`), distinct loans remain separate, secured defaults repossess only pledged collateral, offline catch-up holds evictions in `PendingDecision`, and players recover legitimately via `sellPossession`, `changeHousingTier`, shifts, and partial debt repayments.
- **Zero Production Cheats:** All public money/time/prison debug cheats removed completely from production UI.

### Stage 4 — People, Intelligence & Organizations (Core Complete; Deep Graph Deferred)
- Persistent NPC profiles with 16 personality traits, directional relationships (descriptive labels only), episodic memories, and hierarchy access gating.
- Reusable Negotiation Desk supporting wholesale trades, credit lines, and **debt due-date extensions**.
- Autonomous daily NPC decision engine with zero arbitrary money creation and active treasury management across all 5 families (including Moretti and Bellini).
- Multi-tier family advancement (`Civilian -> Associate -> Soldier -> Caporegime`) grounded in street standing, sponsor trust, deal history, and sustained clean weekly kick-up weeks (`weeksPaidKickUp`).

### Stage 5 — Consequences & Living World (Core Complete; Expansion Deferred)
- Heat-driven CPD investigations, warrants, **Cook County Bail Bonds (`postBail`)**, defense counsel retainers, and Cook County trials.
- Playable Cook County Penitentiary routines while outside Chicago continues uninterrupted.
- *The Chicago Record* daily newspaper archive, envelope inbox, *"WHILE YOU WERE AWAY"* offline progression summaries with eviction protection, and **Persistent World Succession** (`archivedCharacters`).

### Stage 6 — Expanded Life & Underground Operations (In Progress — Deferred Past Alpha 0.1.3)
- **Completed:** Neighborhood Contracts & Promises (`src/core/contracts.ts`), Chicago Dealers Possessions & Vehicles (`buyPossession` / `sellPossession`), Housing Lease tiers (`changeHousingTier`), Caporegime tier, and `v1/v2 -> v3` save migration.
- **Deferred to Future Milestones:** Deep NPC-to-NPC social graph, criminal rackets & Caporegime crew assignments, autonomous family wars/truces, deeper city-wide police/RICO & prison content, optional Cloud Sync, and Capacitor/native Android packaging.

---

## Automated Verification Coverage
- **Unit & Integration Test Suite (`src/core/simulation.test.ts` + `src/core/mapMath.test.ts`):** **68 / 68 passing** deterministic `node:test` suites (61 unchanged Alpha 0.1.3a simulation & economic reliability tests + 7 new Alpha 0.1.4 SVG map coordinate/gesture/hitbox unit tests).
- **Multi-Seed Economic Stress Harness (`src/core/auditStressTest.ts`):** Verified across seeds `19861014`, `19860501`, `19861225` over `1, 7, 30, 90, 365` days + 14-day offline catch-up + 8-stage early-game playthrough — exact `$0.00` reconciliation difference at every checkpoint, `0` price-ceiling pinning days, separate `active`/`defaulted`/`total outstanding` debt reporting, flat `~161 KB` save size, and active treasuries across all 5 families.
- **Build, Lint & Multi-Viewport Browser Verification:** `npm run build` (Vite), `tsc --noEmit`, and live headless Chromium verification across `360x800`, `390x844`, `412x915`, `430x932`, and `1280x800` pass with zero errors and zero horizontal overflow. See `ALPHA_0_1_4_MOBILE_REPORT.md`, `ALPHA_0_1_3A_RELIABILITY_REPORT.md`, and `ALPHA_0_1_3_ECONOMY_REPORT.md` for complete verification tables.
