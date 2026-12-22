# Changelog — MADE (Chicago, 1986)

All notable changes to **MADE** are documented in this file.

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
