# MADE — ALPHA 0.1.2
## Comprehensive Gameplay & Architecture Audit

- **Audit Date:** December 21, 2026 (Audit Baseline: Alpha 0.1.1 / Tag `0.1.2` Diagnostic Audit)
- **Target Project:** MADE — Chicago, Illinois (1986)
- **Audit Scope:** Full forensic source-code inspection, isolated 1-to-365-day deterministic world simulation stress testing (`src/core/auditStressTest.ts`, seed `19861014`, 0 player actions), live multi-viewport mobile browser testing (`360x800`, `390x844`, `412x915`, `430x932` via Playwright Chromium), and honest feature/depth scoring.
- **Audit Rules Honored:** Visual identity preserved, no existing features deleted, no user saves reset, no frameworks migrated, no unexecuted claims.

---

## 1. Current Technical Architecture

### 1.1 Exact Stack Inventory
| Layer | Current Implementation | Code Evidence |
|---|---|---|
| **Programming Languages** | TypeScript (`^7.0.2`), HTML5, CSS3. Zero Kotlin, Java, Swift, or SQL. | `package.json`, `tsconfig.json`, `src/**/*.ts(x)` |
| **Frontend Framework** | React `^19.0.1` + `react-dom` `^19.0.1`, bundled by Vite `^8.3.0`, styled with Tailwind CSS v4 (`@tailwindcss/vite` `^4.3.3`), icons from `lucide-react` `^0.546.0` + inline SVG (`src/components/VintageArt.tsx`). | `package.json`, `vite.config.ts`, `src/main.tsx` |
| **Backend Framework** | **None active.** Pure client-side SPA. `express` (`^4.21.2`) and `dotenv` (`^17.2.3`) are listed in `package.json` from the project template but have **zero imports or server entry files**. Dev script runs `"vite --port=3000 --host=0.0.0.0"`. | `package.json`, root directory listing |
| **Database Technology** | **None (Browser `window.localStorage` JSON blob).** No SQLite, IndexedDB, Postgres, or Firestore. Entire `WorldState` is serialized via `JSON.stringify` into `localStorage`. | `src/core/persistence.ts:13-14` |
| **Authentication System** | **None.** Local single-profile only. Explicitly labeled in UI: `"Local Profile Only (Offline Storage — Cloud Sync Not Configured)"`. | `src/components/Modals.tsx:252-265` |
| **Save System** | Primary key `made_chicago_1986_save_v1` + single recovery backup key `made_chicago_1986_backup_v1` (`src/core/persistence.ts:13-14`). Includes structural validation (`isValidWorldState`), schema migration (`v1 -> v2` in `migrateWorldState`), and manual JSON Export/Import. | `src/core/persistence.ts:1-139` |
| **Cloud Synchronization** | **None.** No backend API, no Firebase/Supabase/OAuth sync, no conflict resolution. | `src/components/Modals.tsx:252-265` |
| **Simulation Engine** | Pure TypeScript deterministic state engine (`Mulberry32` PRNG in `src/core/rng.ts`, integer-cent accounting in `src/core/money.ts`). Runs 100% locally on the browser main JS thread. Live progression ticks every 15 real seconds via `window.setInterval` (`src/App.tsx:180-195`). | `src/core/simulation.ts`, `economy.ts`, `npcEngine.ts`, `contracts.ts` |
| **Deployment Platform** | Static Web SPA served on port `3000` (Vite dev / static `dist/` build). | `package.json`, `vite.config.ts` |
| **Local vs. Remote Execution** | **100% local** in the client browser runtime. | `src/App.tsx`, `src/core/*` |
| **Internet Connection Required?** | **No** after initial bundle load — **except** external Google Fonts (`Playfair Display`, `Newsreader`, `IBM Plex Mono`, `Special Elite` in `index.html`), which degrade to system fallbacks if offline. Generated PNG art lives locally in `public/assets/`. | `index.html`, `src/core/config.ts` |
| **External AI APIs Required?** | **None.** `@google/genai` (`^2.4.0`) is installed in `package.json` but **never imported anywhere in `src/`**. All NPC dialogue, newspaper copy, and decisions are deterministic local TypeScript logic. | `src/` codebase search |
| **Does Closing the App Stop Simulation?** | **Yes.** Because execution is browser-client-only (no server worker, no native background service), closing the browser tab or app immediately halts simulation ticks. | `src/App.tsx:180-195` |
| **Offline Progression Calculation** | On reload/reopen, `processOfflineCatchUp(next, Date.now())` (`src/core/simulation.ts:840-890`) computes `elapsedMs = now - state.lastRealTickEpochMs`. Gaps `< 2 minutes` are ignored. Otherwise elapsed real minutes are converted via `settings.realMinutesPerGameDay` (default `60` real min = `1` game day), capped at `14` game days (`MAX_OFFLINE_CATCHUP_DAYS`), and simulated chronologically via `advanceSimulationTime()`, generating an `OfflineReturnSummary` (`"WHILE YOU WERE AWAY"`). Offline catch-up is **paused while imprisoned** (`state.prison.isImprisoned`). | `src/core/simulation.ts:840-890`, `src/core/config.ts` |

### 1.2 Native Android vs. Web Application & Capacitor APK Compatibility
**Verdict:** MADE is currently a **browser-based React/Vite Single-Page Web Application**, **not** a native Android application (no Android Gradle project, no Kotlin/Java Activity, no WebView wrapper, no APK build pipeline).

**Capacitor Android APK Compatibility Evaluation (~80–85% Ready):**
Because the simulation engine is 100% client-side TypeScript, has zero backend dependencies, uses a portrait-first layout, and builds to a static `dist/` folder via Vite, wrapping it with **Capacitor (`@capacitor/core`, `@capacitor/android`)** is architecturally viable without rewriting the codebase. However, **four concrete platform blockers must be resolved** before shipping an Android APK:
1. **`localStorage` Quota & Eviction Risk (`src/core/persistence.ts`):** Android WebView `localStorage` is capped around ~5 MB and can be evicted under OS storage pressure. As proven in our 365-day stress test, a single save already grows from `93.3 KB -> 271.0 KB` in one year due to unbounded `world.debts` accumulation, and storing both primary + backup doubles usage. Must migrate persistence to `@capacitor-community/sqlite` or `@capacitor/filesystem`.
2. **File Export/Import Uses Browser Blob Download (`src/components/Modals.tsx:273-279`):** `URL.createObjectURL` + synthetic `<a download>` fails silently inside Android Capacitor WebViews. Must bridge via `@capacitor/filesystem` + `@capacitor/share`.
3. **Android Lifecycle, Hardware Back Button & Safe Areas:** No `@capacitor/app` `appStateChange` listener (to trigger `processOfflineCatchUp` when resuming from background without a page reload), no hardware `backButton` listener (to close modals/dossiers instead of killing the app), and no `viewport-fit=cover` / `env(safe-area-inset-top/bottom)` padding for modern Android camera cutouts and gesture nav bars.
4. **Touch Gestures & Web Audio Autoplay:** `CityMapScreen.tsx:107-140` implements only single-pointer drag-pan and mouse wheel zoom — **no two-finger pinch-to-zoom**. Web Audio (`src/core/audio.ts`) requires an explicit user gesture unlock (already handled on button tap, but must suspend cleanly on Android `pause` events).

---

## 2. Complete Feature Inventory

Classifications follow strict criteria: `COMPLETE` (fully functional, persistent, tested, integrated), `PARTIAL` (functional, missing key behavior/depth), `SUPERFICIAL` (visual/basic math without real underlying simulation), `MISSING` (does not exist), `BROKEN` (fails under normal gameplay).

| Feature (Master Spec) | Status | Current Implementation | Source Files | Current Limitations | System Connections | Persistence | Recommended Improvement |
|---|---|---|---|---|---|---|---|
| **Title Screen & New/Continue Flow** | `COMPLETE` | Rainy 1986 window splash, Continue Save, New Life, Settings, audio unlock, autosave detection. | `TitleScreen.tsx`, `App.tsx`, `persistence.ts` | Shows desktop keyboard copy (`"Enter / Space Start · Click"`) on mobile; version label stuck on `"Alpha 0.1"`. | Persistence, Audio, Character Creation | `localStorage` | Replace desktop hints with touch copy; sync version tag. |
| **Character Creation** | `COMPLETE` | Name, nickname, gender, 6 backgrounds, 6 traits, 6 weaknesses, 4 starting neighborhoods, portrait picker, starting stats/cash/job. | `CharacterCreation.tsx`, `config.ts`, `worldGen.ts` | Portrait options limited to 3 shared photos + silhouettes; player shares portrait with Salvatore Bellomo. | WorldGen, Skills, Starting Job, Cash | Full in `WorldState.player` | Generate unique player portrait set decoupled from NPCs. |
| **Persistent World Clock & Offline Catch-Up** | `PARTIAL` | 15s live ticks + chronological offline catch-up up to 14 days with `"While You Were Away"` summary. | `simulation.ts:741-890`, `App.tsx:180-195` | Neither player nor NPCs ever age across 365 days; closing tab stops live clock; no Capacitor app-resume hook. | Economy, Businesses, Debts, Police, Newspaper | `totalMinutesElapsed`, `lastRealTickEpochMs` | Implement calendar birthdays/aging and Capacitor resume catch-up. |
| **Interactive 1986 Chicago City Map** | `PARTIAL` | 12 district polygons, 23 properties, pan/zoom/reset, search, 4 filter chips, 3 overlays (Families, Markets, Police), bottom-sheet Property Dossier. | `CityMapScreen.tsx`, `worldGen.ts` | No two-finger pinch-to-zoom; property dots are tiny (`~12–16px`) at 1.0x zoom; district influence overlays mostly static for Moretti/Bellini. | Properties, Trade Offers, Jobs, Families, Police | Reads `neighborhoods` & `properties` | Add pinch-to-zoom, enlarge hit targets (`>= 44px`), tie district metrics to real simulation. |
| **Double-Entry Financial Ledger & Accounting** | `PARTIAL` | Integer-cent ledger (`recordTransfer`), 5 account balances, audited net worth, daily inflows/outflows, transaction journal, bank deposit/withdraw. | `economy.ts:1-145`, `money.ts`, `LedgerScreen.tsx` | Counterparty accounts are abstract (`'system_economy'`); `player_receivables` is dead (always `$0`); journal caps at 400 rows; Ledger tabs overflow off-screen with no scroll cue on all phones. | Trade, Jobs, Property, Debts, Businesses, Bail | `accounts`, `ledger` (capped 400) | Wire real counterparty transfers, add scrollable tab indicator, remove or wire `player_receivables`. |
| **Purchase Forecast / Affordability Preview** | `PARTIAL` | Shows Cash on Hand, Upcoming Obligations, Cost, Projected Balance, Storage Room, and solvency warnings before trade/property/possession purchase. | `economy.ts:147-180`, `CityMapScreen.tsx`, `LifeScreen.tsx` | `PeopleScreen.tsx:169-174` (Negotiation Desk) and `PropertyDossier` (`CityMapScreen`) show only `dailyRentCents` (`$46`), omitting `$18` living expenses (`$64` true obligation). | Ledger, Storage, Debts | Computed live | Use `getUpcomingObligations(world).totalCents` consistently everywhere. |
| **Commodity Markets & Trading** | `PARTIAL` | 8 commodities with supply/demand elasticity, smoothing, price history sparklines, property offers, and Ledger Spot Market. | `economy.ts:182-375`, `LedgerScreen.tsx`, `CityMapScreen.tsx` | **Severe exploits & bugs:** infinite Spot Market liquidity allows 0-minute risk-free arbitrage against property offers; `produce` & `olive_oil` permanently pin at `3.0x` ceiling by Day 91 due to NPC restock loop. | Businesses, Storage, Heat, Ledger | `market`, `inventory`, `properties.*.activeOffer` | Cap Spot Market depth, add travel/time cost to trades, balance restock supply/demand restoration. |
| **Property Ownership & Management** | `PARTIAL` | 23 properties (7 for sale); players can buy properties, gain storage capacity, and auto-open attached business types. | `economy.ts:460-540`, `CityMapScreen.tsx` | Purchase price vanishes into `'system_economy'` instead of paying seller; no selling properties, no renting out units to tenants, no upgrades/repairs, NPCs never buy/sell properties. | Ledger, Businesses, Storage, Map | `properties` | Credit seller NPC/Org on purchase; allow resale, leasing, and NPC real-estate deals. |
| **Business Operations & Supply Chains** | `PARTIAL` | 7 seeded businesses (`grocery_store`, `warehouse`, `restaurant`) + player-founded businesses; consume daily commodity inputs, pay payroll/maintenance, restock, and genuinely close on bankruptcy (`operatingFundsCents < -$500`). | `economy.ts:835-975`, `LedgerScreen.tsx` | **`biz.dailyRentCents` is stored on every business but NEVER deducted** (`economy.ts:913`); player cannot adjust prices, hire/fire specific NPCs, or choose suppliers; no business-to-business supply contracts. | Market Prices, Ledger, Newspaper | `businesses` | Deduct `dailyRentCents` (or waive if owner owns property), add staffing/pricing/supplier levers. |
| **Employment & Work Shifts** | `PARTIAL` | Job openings at properties; players can take a job, work shifts (`+wage`, `+fatigue`, `+time`, `+skill XP`), and negotiate a raise. | `simulation.ts:390-450`, `LifeScreen.tsx`, `CityMapScreen.tsx` | Wages come from `'system_employer'` faucet (never deducted from employer business payroll); cannot be fired for absence; NPCs never hold/change jobs. | Ledger, Fatigue, Skills, Negotiation | `player.employment` | Tie shift wages to actual employer `business.operatingFundsCents`; add attendance/firing rules. |
| **Debt, Credit & Collections** | `PARTIAL` | Weekly compounding interest (`interestBpsWeekly`), partial/full repayment, credit requests via NPC negotiation, debt extension negotiation, overdue penalties (`streetRep`, NPC resentment/trust). | `economy.ts:615-735`, `npcEngine.ts:470-620` | **Bug:** Insolvent idle player spawns 1 new `DebtRecord` every single day (`355` rows = `$107,799` by Day 366), bloating saves `3x`; repaid debt does not credit creditor NPC; no enforcer beatdowns or asset seizure. | Ledger, NPC Memory, Reputation | `debts` (unbounded!) | Consolidate recurring unpaid rent into 1 landlord arrears ledger; credit creditor NPC on repayment. |
| **Negotiation Desk & Multi-Round Bargaining** | `PARTIAL` | Interactive 3-round bargaining (`trade_buy`, `trade_sell`, `credit_request`, `work_raise`, `family_intro`, `favor_ask`, `debt_extension`) driven by NPC traits, relationship, and past memories. | `npcEngine.ts:150-650`, `PeopleScreen.tsx` | Only works Player <-> NPC (never NPC <-> NPC); `favor_ask` and `family_intro` have shallow mechanical payoff; financial box omits `$18` living cost. | NPC Memory, Relationships, Economy, Contracts | Transient UI session -> writes persistent state | Add counter-terms (installments, favors, collateral) and fix obligation preview. |
| **NPC Memory, Traits & Relationships (Player-Facing)** | `PARTIAL` | 33 unique NPCs with 16-trait `NPCPersonality`, 10-dimension `DirectionalRelationship`, bounded episodic `memories` (24), and `learnedDealsCount` / `failedDealsCount` affecting future negotiations. | `npcEngine.ts:1-145`, `types.ts:367-478`, `PeopleScreen.tsx` | **Zero NPC-to-NPC relationships**; NPC `goals` are seeded and **never read or advanced**; NPC gossip/rumor propagation does not exist. | Negotiation, Contracts, Families | `npcs` | Add NPC-to-NPC relationship graph, goal-driven planner, and rumor spread. |
| **Autonomous Living-World NPC Simulation** | `SUPERFICIAL` | 6 random active NPCs/day run a 3-branch utility check (`tradeUtility`, `saveUtility`, `familyUtility`) that conjures `$40–$480` cash and occasionally adds `+1` district influence. | `npcEngine.ts:708-782` | Deterministic rut freezes Moretti & Bellini for 365 days; 0 NPC trades, 0 property purchases, 0 jobs, 0 arrests, 0 deaths, 0 marriages/friendships/rivalries/betrayals. | Family Treasuries (Romano/Vitale/Caruso only), Neighborhood Influence | `npcs`, `organizations`, `simulationLog` | Replace faucet with real scheduled NPC actions against real counterparties, businesses, and goals. |
| **Criminal Families & Organization Hierarchy** | `SUPERFICIAL` | 5 named Chicago families (Moretti, Romano, Vitale, Caruso, Bellini) with lore, colors, treasuries, weekly kick-up tiers, and player rank ladder (`Civilian -> Associate -> Soldier -> Caporegime`). | `worldGen.ts`, `economy.ts:775-833`, `simulation.ts:465-525` | Families have 0 expenses/payrolls, 0 wars/alliances (`org.relations` static 365d), 0 NPC promotions/recruitment/betrayals, cannot collapse; player cannot become Underboss/Consigliere/Boss or found a family. | Kick-Up, Contracts, Map Overlay | `organizations`, `player.rank` | Give families real revenue/expense ledgers, territory conflicts, dynamic diplomacy, and full hierarchy parity. |
| **Contracts & Street Jobs** | `PARTIAL` | 4 contract types (`deliver_commodity`, `collect_marker`, `audit_books`, `escort_shipment`) issued by NPCs with deadlines, rewards, heat, rep, and broken-promise penalties. | `contracts.ts`, `PeopleScreen.tsx`, `LifeScreen.tsx` | Small procedural template pool; `collect_marker` / `escort_shipment` resolve via simple button press + stat check rather than multi-step world interactions. | Promises, Inventory, Heat, NPC Trust, Ledger | `contracts`, `promises` | Tie `collect_marker` to real indebted NPCs and `escort_shipment` to real map transit/heat risk. |
| **Police Investigations, Warrants, Courts & Bail** | `SUPERFICIAL` | High player `heat >= 24` spawns a `PoliceCase` assigned to Det. Keller; builds evidence daily -> warrant -> arrest -> bail/lawyer -> court verdict -> fine or Cook County Penitentiary sentence. | `simulation.ts:150-385`, `Modals.tsx` | **100% player-only** (0 NPCs or families ever investigated/arrested in 365 days); always assigns `npc_detective_keller`; bail money vanishes into system; no appeals, informants, or witness tampering. | Heat, Lawyers, Ledger, Prison, Newspaper | `policeCases` | Make police investigate all high-heat NPCs/families; implement real detective case queues and informants. |
| **Prison Gameplay (Cook County Penitentiary)** | `PARTIAL` | Dedicated secondary screen with 7 routines (`workshop`, `yard`, `library`, `cafeteria`, `visitation`, `commissary`, `parole_hearing`), 2 routines/day advancing outside world, parole eligibility, commissary & conduct meters. | `PrisonScreen.tsx`, `simulation.ts:528-680` | Only 1 inmate (`Old Dante`) and 1 guard (`Walter Miller`); no contraband market, gang factions, fights, escape/bribery, or solitary events; floor plan SVG text is microscopically illegible on phones. | Skills, Commissary, Outside World Tick, Parole | `prison` | Add dynamic inmate roster (from NPC arrests), prison factions/contraband, and legible mobile floor plan. |
| **Newspaper (*The Chicago Record*) & Inbox** | `PARTIAL` | Daily/event-driven broadsheet editions (`newspapers`) and categorized inbox messages (`notifications`) with unread badges. | `simulation.ts:682-739`, `Modals.tsx` | Articles pull from small deterministic templates; inbox accumulates unread items with no bulk-clear or category filter. | Businesses, Police, Market, Families | `newspapers` (capped), `notifications` | Expand event-driven reporting to real NPC/family/market milestones; add Inbox filters. |
| **Skills, Health, Fatigue, Stress & Possessions** | `PARTIAL` | 12 skills with daily diminishing practice returns (`practiceCountToday`), health/fatigue/stress meters, rest action, and 6 purchasable possessions (suit, watch, sedan, lockbox, etc.) granting status/storage bonuses with daily upkeep. | `simulation.ts`, `LifeScreen.tsx`, `config.ts` | Health cannot drop to death in normal idle/work loops (no illness/hospital/violence); possessions degrade condition nowhere; no resale market for possessions. | Negotiation, Storage, Daily Obligations, Work | `player.skills`, `player.possessions` | Connect health/stress to medical/hospital consequences, possession wear/resale, and combat/enforcement risk. |
| **Background Citizen Population** | `MISSING` | `neighborhood.population` is a static integer summing to `5,300` across 12 districts. Zero simulated citizens exist. | `worldGen.ts`, `types.ts:266` | Never changes over 365 days; does not dynamically respond to crime, unemployment, or business openings. | Only loosely weights business revenue | Static integer | Introduce aggregate demographic cohort simulation (workers, households, shoppers) tied to district economy. |
| **Inter-Family Wars, Diplomacy & Betrayal** | `MISSING` | `org.relations` map exists in `types.ts:498` and is seeded in `worldGen.ts`, then **never mutated anywhere in the codebase**. | `types.ts:498`, `worldGen.ts` | 0 territory flips, 0 sit-downs, 0 turf wars, 0 alliances, 0 informant betrayals. | None active | Static record | Build weekly family strategy AI modifying `org.relations`, territory raids, and alliance pacts. |
| **NPC Life Cycle (Aging, Households, Death, Succession)** | `MISSING` | `npc.age`, `player.age`, and `status: 'deceased'` exist in `types.ts` but **zero code ever increments age or triggers death/succession**. | `types.ts:203,446,476` | Day 1 age = Day 366 age (`30 -> 30`, `39 -> 39`); no families/spouses/children; no leadership succession. | `archivedCharacters` array unused in live play | Static fields | Add annual birthday ticks, health/violence mortality, and Boss/Underboss succession rules. |

---

## 3. NPC Intelligence Evaluation (Highest Priority)

### 3.1 Direct Answers to All 25 Audit Questions (Backed by Code)
1. **How many persistent NPCs exist?** **33** exact named NPCs (`worldGen.ts`), contradicting comments in docs/code claiming `"32+"` or `"36"`:
   - `family_member`: 16 | `business_owner`: 6 | `broker`: 3 | `lawyer`: 2 | `detective`: 2 | `federal_agent`: 1 | `judge`: 1 | `inmate`: 1 | `guard`: 1.
   - Affiliation breakdown: Moretti (5, including imprisoned Dante Lombardi), Romano (4), Vitale (3), Caruso (3), Bellini (3), Unaffiliated (15).
2. **How many background citizens exist?** **0 simulated entities.** Only a static `population` integer per neighborhood totaling `5,300` (`worldGen.ts`).
3. **Does every NPC have a unique identity?** **Yes.** All 33 NPCs have unique `id`, `firstName`, `lastName`, `nickname`, `age`, `occupation`, `bioNote`, and 16-trait `NPCPersonality`. *(Visual caveat: only 3 generated portrait photos exist, so multiple NPCs share identical portraits or fallback silhouettes.)*
4. **Does every NPC have an independent financial account?** **Partial / Minimal.** Each NPC has two integers: `npc.cashCents` and `npc.debtsCents` (`types.ts:465-466`). They have **no bank account, no transaction ledger, no inventory, and no living expenses**.
5. **Can NPCs independently earn and spend money?** **Earn: Superficial faucet only. Spend: No.** `runAutonomousNPCDecisions()` (`npcEngine.ts:708-782`) conjures `$40–$480` out of thin air into `npc.cashCents` for 6 random NPCs/day. NPCs **never pay rent, food, taxes, wages, or purchase goods**.
6. **Can NPCs independently purchase property?** **No.** Zero code allows any NPC to buy or sell a `Property`.
7. **Can NPCs independently create businesses?** **No.** Zero code creates new `BusinessRecord` entries autonomously.
8. **Can NPCs independently negotiate with other NPCs?** **No.** `NegotiationSession` (`npcEngine.ts:150-650`) is hardcoded exclusively to Player <-> NPC.
9. **Can NPCs develop friendships without the player?** **No.** `NPC` in `types.ts:440-478` **does not even contain an NPC-to-NPC relationship map** — only `relationshipToPlayer: DirectionalRelationship`.
10. **Can NPCs develop rivalries without the player?** **No.** Same architectural omission (`types.ts:470`).
11. **Can NPCs independently betray organizations?** **No.** `npc.organizationId` and `npc.rank` are immutable after world generation.
12. **Can NPCs remember past interactions?** **Yes (Player interactions only).** `addNPCMemory()` (`npcEngine.ts:66-92`) appends structured `NPCMemory` objects (capped at 24 per NPC, sorted by importance/recency) with `category`, `summary`, `emotionalImpact`, `importance`, and `financialImpactCents`.
13. **Can NPCs learn from outcomes and adjust behavior?** **Yes (Player-facing negotiation & credit only).** `learnedDealsCount`, `failedDealsCount`, `partnerReliabilityEstimate`, and `relationshipToPlayer` actively alter Negotiation Desk dialogue, maximum price concession (`maxConcession`), `credit_request` approval, and `debt_extension` willingness (`npcEngine.ts:155-620`). **No learning occurs in autonomous world behavior.**
14. **Can NPCs share information with other NPCs?** **No.** Despite `category: 'gossip'` and `sourceNpcId` existing in `NPCMemory` (`types.ts:398,405`), no function ever copies or propagates a memory from one NPC to another.
15. **Can NPCs spread false information?** **No.** No rumor/deception propagation system exists.
16. **Can NPCs lose jobs or change careers?** **No.** `npc.occupation`, `npc.roleCategory`, and `npc.workPropertyId` never change. Even when `Stockyard Storage #4` and `Fulton Cold Storage` went bankrupt in our 365-day test, their managers' occupations/status remained unchanged.
17. **Can NPCs get promoted or demoted within families?** **No.** Family NPC `rank` is static forever.
18. **Can NPCs get arrested or imprisoned?** **No.** `processPoliceAndCourts()` (`simulation.ts:150-385`) exclusively checks `world.player.heat` and creates `suspectId: 'player'`. `npc_inmate_dante` starts imprisoned on Day 1 and stays imprisoned forever; no other NPC is ever arrested.
19. **Can NPCs die?** **No.** `'deceased'` is defined in `types.ts:476` but never assigned anywhere.
20. **Can NPCs form households or have children?** **No.** Zero household, marriage, kin, or birth data models exist.
21. **Can NPCs hold personal goals that evolve over time?** **No (Dead Data).** `worldGen.ts:1235-1260` seeds 2 `NPCGoal` objects per NPC (e.g., `priority: 66, progress: 65`), but **`npc.goals` is NEVER read, incremented, completed, or replaced anywhere in `src/core/`** (confirmed: Day 1 progress = Day 366 progress).
22. **Do NPCs make decisions while the player is offline?** **Yes (via the same 6-NPC/day faucet).** `advanceSimulationTime()` runs `runAutonomousNPCDecisions()` on every simulated offline catch-up day.
23. **Are NPC decisions rule-based, utility-based, probabilistic, or scripted?** **Hybrid Utility + RNG (Player Negotiation: deterministic utility + trait math; Autonomous World: 3-branch utility with RNG sampling).**
    - **Critical Defect — Deterministic Utility Rut (`npcEngine.ts:721-735`):** Because `saveUtility = caution * 0.6 + discipline * 0.5` is computed without stochastic noise, high-caution/high-discipline NPCs (specifically **all Moretti and Bellini family members**, who have `caution: 82–88` and `discipline: 80–90`) **always** score `saveUtility > familyUtility` and `saveUtility > tradeUtility`. Result: Moretti and Bellini family treasuries remained **100.0% frozen for all 365 days** (`$485,000 -> $485,000` and `$740,000 -> $740,000`), while Romano/Vitale/Caruso members blindly repeated `familyUtility` until district influence saturated at `100/100`.
24. **Demonstration of 1 NPC's Complete Simulated Day (Exact Trace — Seed `19861014`, Day 1 -> Day 2):**
    - **Actor:** `Anthony Vitale` (`npc_vitale_boss`, Boss of Vitale Syndicate, Near North Side).
    - **Before Day 2 Tick:** `cashCents = $12,500.00`, `org_vitale.treasuryCents = $610,000.00`.
    - **During Day 2 Daily Tick (`runAutonomousNPCDecisions`):**
      1. Randomly picked as 1 of the 6 active NPCs allowed to act today (26 other active NPCs did nothing at all).
      2. Scored 3 formulas: `familyUtility` beat `tradeUtility` and `saveUtility` (`loyalty: 77`).
      3. Generated `take = $186.91` (`18,691¢`) out of thin air: added `$186.91` to `org_vitale.treasuryCents` (`$610,186.91`), added 40% (`+$74.76`) to Anthony Vitale's personal cash (`$12,574.76`), incremented Near North Side `familyInfluence['org_vitale']` by `+1`.
      4. Wrote `SimulationLogEntry`: *"Strengthened Vitale operations — Loyalty (77) & family goal outweighed personal risk; added $186.91 to treasury."*
      5. **What did NOT happen:** No location movement, no schedule, no trade counterparty, no expenses paid, no communication with Underboss/Consigliere, no police heat generated, no progress on `npc.goals`.
25. **Demonstration of 1 NPC Changing Behavior Based on Prior Experience (Exact Executed Trace — `auditStressTest.ts`):**
    - **Actor:** `Salvatore Bellomo` (`npc_romano_broker_1`, Depot Broker, West Loop).
    - **First Meeting Opening Line (`failedDealsCount: 0, resentment: 0`):**
      > *"3 units of Unstamped Tobacco Cartons sitting ready right now. Asking $100 per unit—$300 total. What's your number?"*
    - **Player Action:** Submitted an insulting lowball counteroffer of `$30/unit` on a `$100/unit` asking price.
    - **Immediate State Consequence:** Negotiation rejected (`"Salvatore ended the negotiation."`), `failedDealsCount: 0 -> 1`, `resentment: 0 -> 10`, `respect: 0 -> -1`, episodic memory persisted: `{ day: 1, category: "deal_failed", summary: "Player pushed an unreasonable counteroffer ($30).", emotionalImpact: -12, importance: 40 }`.
    - **Next Meeting Opening Line (Changed Behavior Proven):**
      > *"After last time, don't waste my afternoon. $100 each for 3 Unstamped Tobacco Cartons. Take it or make a serious counter."*
    - **Honest Caveat:** This memory-driven behavioral adaptation works genuinely well for **Player <-> NPC negotiations**, which is the strongest NPC feature in Alpha 0.1.2 — but it does not extend to NPC <-> NPC interactions or autonomous world actions.

---

## 4. Economic Simulation Evaluation

### 4.1 Direct Answers to All 11 Economic Audit Questions
1. **Where does money come from?** Primarily **infinite system faucets**:
   - `'system_employer'` pays player work shift wages (`simulation.ts:415`).
   - `'system_economy'` pays player for every commodity sold (property offers AND infinite Ledger Spot Market) and funds NPC credit loans (`economy.ts:272-280`, `npcEngine.ts:535-543`).
   - `runAutonomousNPCDecisions()` mints `$40–$480`/action directly into NPC cash and family treasuries (`npcEngine.ts:740-775`).
   - `simulateDailyBusinesses()` mints customer retail revenue (`economy.ts:895-910`).
2. **Where does money go?** Primarily **system sinks** (`'system_landlord'`, `'system_tax_and_fees'`, `'system_economy'`) when the player pays rent, living costs, property purchases, commodity purchases, possessions, bail, or debt repayments. **Money paid by the player almost never enters any NPC's cash or any business's operating funds** — the single exception is `payFamilyKickUp()` (`economy.ts:819`), which credits `org.treasuryCents`.
3. **Is money conserved or created arbitrarily?** **Created arbitrarily (non-conserved open economy).** In our 365-day zero-player test, total money supply inflated **+10.28%** (`$2,790,600.00 -> $3,077,363.24`, `+$286,763.24` minted from faucets with zero NPC consumption sinks). Player double-entry ledger math *is* internally exact to the cent (`player_cash` / `player_bank` / `ledger` reconcile cleanly), but the macro world economy is **not closed-loop**.
4. **Are resources finite?** **Partially.** Property `activeOffer.quantityAvailable` IS finite and decremented on purchase (`economy.ts:211`), and `market[id].availableSupply` fluctuates dynamically. However, the **Ledger -> Market & Storage Spot Market** (`App.tsx:457-498`) allows buying and selling arbitrary quantities with **zero stock cap**, limited only by player cash and storage capacity.
5. **Does seller inventory actually decrease when the player buys?** **Property offers: Yes (`activeOffer.quantityAvailable -= qty`). Ledger Spot Market: `availableSupply` shifts marginally, but never runs out. NPCs: No personal inventory exists.**
6. **Do prices respond to supply and demand?** **Yes — with a critical runaway ceiling bug.** `recalculateMarketPrices()` (`economy.ts:310-370`) applies elasticity `(demand - supply) / supply` with smoothing and clamps prices between `0.45x` and `3.0x` base price. **Bug:** `simulateDailyBusinesses()` (`economy.ts:870-880`) auto-restocks NPC businesses every day by adding `buyQty` to `currentDemand` and subtracting from `availableSupply`, overwhelming daily mean reversion (`6%`). By Day 91, `produce` (`$45 -> $134.99`) and `olive_oil` (`$85 -> $254.98`) **permanently pin at their 3.0x ceiling** and stay stuck there through Day 366.
7. **Do businesses actually compete?** **No.** Businesses compute revenue solely from their own district's static `commercialDemand`, own `quality`/`reputation`, and `inputStock`. Opening a second grocery store in West Loop does not take market share from `Halsted Corner Grocer`.
8. **Can businesses go bankrupt?** **Yes — genuinely emergent!** In our 365-day stress test, **2 of 7 NPC businesses (`Stockyard Storage #4` at `-$546.82` and `Fulton Cold Storage` at `-$544.13`) went bankrupt and closed (`isOpen: false`)** because `lumber` spiked to `$329.98` (`3.0x` ceiling), making their daily restock cost exceed their warehouse revenue! Once both closed, lumber demand fell and lumber prices cooled back down to `$212.71`. This is the single best emergent macro-economic behavior in Alpha 0.1.2.
9. **Are rent, wages, payroll, taxes, and debts genuinely enforced?**
   - **Player Rent & Living Costs:** Enforced nightly (`$46` rent + `$18` living = `$64/day`), creating debt when cash/bank are empty (`simulation.ts:750-795`).
   - **Business Payroll & Maintenance:** Enforced daily (`economy.ts:913`).
   - **Business Rent (`biz.dailyRentCents`): BROKEN / UNENFORCED.** Defined on all 7 businesses (`worldGen.ts:2146-2224`, e.g., `$35–$85/day`), but **omitted** from `const expenses = biz.dailyPayrollCents + biz.dailyMaintenanceCents` (`economy.ts:913`).
   - **Taxes:** **Missing.** No income tax, sales tax, property tax, or IRS audit system exists despite `'system_tax_and_fees'` account naming.
   - **Debts:** Weekly interest compounds and missed payments hurt street rep & creditor trust — but unpaid player rent spawns a **new `DebtRecord` every single day** (`355` rows = `$107,799.58` by Day 366).
10. **Are there exploitable money loops?** **Yes — two severe exploits:**
    - **Exploit #1 (Zero-Time Risk-Free Spot Arbitrage):** Property offers generate at `0.86x–0.98x` spot when selling to player and `1.08x–1.24x` spot when buying from player (`npcEngine.ts:802`). Because trades consume **0 in-game minutes and 0 fatigue**, and Ledger Spot Market has infinite liquidity, a player on Day 1 can buy goods at a discount at West Loop Depot and immediately liquidate them on the Ledger Spot Market (or buy on Spot Market and sell at `+15–24%` to Halsted Grocer / Velvet Key) for guaranteed instant risk-free profit with zero time elapsed.
    - **Exploit #2 (Production Debug Cheat Panel Exposed to Players):** `Settings -> Open Alpha Simulation Audit Tools` (`Modals.tsx`, `App.tsx:972-985`) exposes **`+$5,000 Test Capital`** directly in the playable build, bypassing the entire early-game economy with one tap.
11. **Dead Financial Account:** `accounts.player_receivables` is displayed prominently in `LedgerScreen` (`RECEIVABLES: $0`) but is **never incremented by any function in the entire codebase**.

---

## 5. Criminal Organization Evaluation

### 5.1 The Five Chicago Families (Verified Day 1 vs. Day 366)
| Family | Primary District | Named NPCs | Starting Treasury | Day 366 Treasury (0 Player Actions) | Delta | Status |
|---|---|---|---|---|---|---|
| **Moretti Family** | Little Italy | 5 *(incl. inmate Dante)* | `$485,000.00` | `$485,000.00` | `+$0.00 (0.0%)` | **Frozen** (`saveUtility` rut) |
| **Romano Organization** | West Loop | 4 | `$420,000.00` | `$437,760.68` | `+$17,760.68 (+4.2%)` | Passive faucet only |
| **Vitale Syndicate** | Near North Side | 3 | `$610,000.00` | `$627,992.18` | `+$17,992.18 (+3.0%)` | Passive faucet only |
| **Caruso Crew** | Bridgeport | 3 | `$390,000.00` | `$412,684.48` | `+$22,684.48 (+5.8%)` | Passive faucet only |
| **Bellini Consortium** | The Loop | 3 | `$740,000.00` | `$740,000.00` | `+$0.00 (0.0%)` | **Frozen** (`saveUtility` rut) |

### 5.2 Independent Family Capabilities Audit
- **Do families have real hierarchies?** **Data-only.** `bossNpcId`, `underbossNpcId`, `consigliereNpcId` are stored on `Organization` (`types.ts:489-491`), and 16 NPCs hold `rank` strings, but there is no command chain, no capos managing crews, and no orders passed down.
- **Do families have real expenses / salaries?** **No.** Zero payroll, bribes, legal defense funds, or property upkeep are ever deducted from `org.treasuryCents`. Therefore, **no criminal family can ever go broke or collapse**.
- **Can families recruit, promote, or remove NPCs?** **No.** Membership counts are static forever.
- **Can families buy properties or expand territory?** **Properties: No.** **Influence: Trivially.** Romano/Vitale/Caruso add `+1` `familyInfluence` in their home district whenever `familyUtility` fires, capping at `100/100` (`West Loop = 100`, `Bridgeport = 100` by Day 366), but `neighborhood.controllingOrgId` **never flips** even if another family overtakes it.
- **Can families form alliances, go to war, or change leadership?** **No.** `org.relations` never changes by a single point in 365 days; leadership never rotates.
- **Does the player follow the same rules as NPCs?** **No — completely separate simplified track.** The player advances via a bespoke formula in `simulation.ts:465-525` (`Civilian -> Associate -> Soldier -> Caporegime`) driven by `weeksPaidKickUp` and `streetReputation`, with weekly kick-up obligations. The player **cannot reach Consigliere, Underboss, or Boss**, cannot manage a crew of soldiers as Caporegime, and cannot found a new independent family.

---

## 6. Police & Prison Evaluation

### 6.1 Law Enforcement Architecture
- **Named Law Enforcement NPCs:** 4 persistent NPCs exist (`Det. Raymond Keller`, `Det. Brenda Morrison`, `FBI Agent Marcus Hargrove`, `Judge Harold Whittaker`), **but the investigation system ignores 3 of them during case creation** — `processPoliceAndCourts()` (`simulation.ts:169`) hardcodes `assignedDetectiveId: 'npc_detective_keller'` on every case.
- **Player-Only Enforcement (Critical Simulation Gap):** Police **only** open cases when `world.player.heat >= 24`. Over 365 simulated days with 16 active mobsters and underground trade brokers operating daily, Chicago police opened **0 cases** and made **0 arrests** of NPCs or criminal families.
- **Case Progression, Bail, Lawyers & Trials:** Once a player case opens, `investigationProgress` and `evidenceStrength` advance daily until `>= 100`, triggering a `warrant_issued` -> arrest (`arrested_awaiting_trial`), optional bail bond (`payBailBond`), optional attorney retention (`hireAttorney`, which reduces conviction probability and sentence length), and a scheduled trial (`trialDay`). Acquittal/dismissal or conviction (`3–18` day sentence) works reliably and is covered by unit tests.
- **Missing Justice Depth:** No witness NPCs (just a `witnessCount` integer), no appeals, no plea bargains/informant flipping, no asset forfeiture, no police bribery/corruption mechanics, and bail money disappears into `'system_tax_and_fees'` instead of a refundable bond escrow.

### 6.2 Prison Gameplay Assessment (`PrisonScreen.tsx`, `simulation.ts:528-680`)
- **Is Prison Meaningful Gameplay or a Waiting Screen?** **Honest Verdict: Halfway — a structured routine-gated countdown with stat/conduct tradeoffs, not yet a living prison simulation.**
- **What Works:** Imprisonment cleanly locks outside tabs (`City` becomes `Prison`, offline catch-up pauses so you cannot just close the app to skip prison). Completing `2` daily routines (`workshop` for wage + mechanical XP, `yard` for endurance + inmate respect, `library` for legal XP, `cafeteria`, `commissary`, `visitation`, `parole_hearing`) advances the outside world by 1 full day, letting you earn small commissary funds, grind skills, and petition for early parole.
- **What Is Missing:** Only **1 inmate** (`Old Dante Lombardi`) and **1 guard** (`Walter Miller`) exist in Cook County Penitentiary; no contraband economy, no rival family inmates, no shakedowns/fights/solitary confinement, no outside family orders from behind bars, and no risk of losing assets/territory while inside other than normal daily rent/business ticks.

---

## 7. Living World Stress Test Results (1, 7, 30, 90, 365 Days)

Executed via isolated diagnostic harness `src/core/auditStressTest.ts` (`npx tsx src/core/auditStressTest.ts`) on a fresh in-memory world (`seed = 19861014`, Bookkeeper Vincent Bellucci in West Loop, **0 player actions taken**). Existing saves untouched.

### 7.1 Quantitative Interval Table (Exact Measured Values)
| Interval | Game Day | Step Exec Time | Node Heap | Save JSON Size | Total Money Supply | Avg NPC Cash | NPC Wealth (Min / Med / Max) | NPC Gini | Total Family Treasuries | Open Biz Daily Profit | Businesses Failed | Active Player Debts |
|---|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---|
| **Baseline** | Day 1 | `0.00 ms` | `11.21 MB` | `93.3 KB` | `$2,790,600.00` | `$4,074.24` | `$180 / $2,900 / $16,500` | `0.465` | `$2,645,000.00` | `$0.00` | `0 / 7` | `0` (`$0.00`) |
| **+1 Day** | Day 2 | `30.51 ms` | `11.55 MB` | `95.3 KB` | `$2,793,526.30` | `$4,087.40` | `$180 / $2,900 / $16,500` | `0.465` | `$2,645,186.91` | `$2,369.08` | `0 / 7` | `0` (`$0.00`) |
| **+7 Days** | Day 8 | `1.78 ms` | `11.95 MB` | `105.1 KB` | `$2,805,014.74` | `$4,103.58` | `$180 / $2,900 / $16,500` | `0.468` | `$2,646,317.62` | `$2,505.15` | `0 / 7` | `0` (`$0.00`) |
| **+30 Days** | Day 31 | `3.23 ms` | `12.74 MB` | `136.7 KB` | `$2,818,512.67` | `$4,369.62` | `$180 / $2,961 / $16,704` | `0.449` | `$2,648,607.96` | `$2,857.82` | `0 / 7` | `20` (`$1,375.00`) |
| **+90 Days** | Day 91 | `6.43 ms` | `14.21 MB` | `170.2 KB` | `$2,853,831.85` | `$5,087.23` | `$180 / $3,793 / $17,505` | `0.407` | `$2,654,639.24` | `$1,822.19` | `1 / 7` | `80` (`$7,000.36`) |
| **+365 Days** | Day 366 | `25.27 ms` | `12.30 MB` | `271.0 KB` | `$3,077,363.24` | `$8,972.55` | `$180 / $8,187 / $21,970` | `0.302` | `$2,703,437.34` | `$1,911.93` | `2 / 7` | `355` (`$107,799.58`) |

### 7.2 Market Price Trajectory Across 365 Days
| Commodity | Base (Day 1) | Day 31 | Day 91 | Day 366 | Behavior Diagnosis |
|---|---:|---:|---:|---:|---|
| `produce` | `$45.00` | `$134.81` | `$134.99` | `$134.99` | **Broken — Pinned permanently at 3.0x ceiling** |
| `olive_oil` | `$85.00` | `$252.54` | `$254.98` | `$254.98` | **Broken — Pinned permanently at 3.0x ceiling** |
| `lumber` | `$110.00` | `$312.62` | `$329.98` | `$212.71` | **Emergent cycle** — Spiked to 3x, bankrupted 2 warehouses, then cooled |
| `auto_parts` | `$135.00` | `$204.39` | `$259.66` | `$157.54` | Healthy oscillation |
| `spirits` | `$120.00` | `$118.08` | `$199.37` | `$152.04` | Healthy oscillation |
| `tailoring_cloth` | `$165.00` | `$200.00` | `$284.88` | `$261.74` | Moderate inflation |
| `untaxed_cigarettes` | `$100.00` | `$130.09` | `$297.32` | `$157.79` | Volatile oscillation |
| `watch_lots` | `$240.00` | `$393.88` | `$475.29` | `$340.01` | Healthy oscillation |

### 7.3 Systems That Remained 100% Static Over 365 Days
Across an entire simulated Chicago year, **zero changes occurred** in:
- Property ownership (`0` transfers), new businesses created (`0`), NPC employment/careers (`0` changes), family membership (`0`), family leadership (`0`), inter-family diplomacy (`org.relations`: `0`), district controlling family (`0` flips), neighborhood `commercialDemand` / `rentLevelCents` / `crimeRate` / `unemploymentPct` / `population` (`0`), character ages (`30 -> 30`, `39 -> 39`), NPC goals (`0` progress changes), police cases (`0`), arrests (`0`), NPC deaths (`0`), prison population (`1` static: Dante Lombardi), and Moretti + Bellini family treasuries (`+$0.00`).

### 7.4 Stability, Saturation & Memory Verdict
- **Simulation Speed:** Very fast (`25.27 ms` to run 275 consecutive days from Day 91 to Day 366; `< 0.1 ms/day` in Node). Zero crashes, zero NaN/Infinity values, zero negative cash corruption.
- **Unbounded State Growth Bug:** Because unpaid nightly rent appends a brand-new `DebtRecord` every day (`355` active debts by Day 366), serialized save JSON nearly **tripled (`93.3 KB -> 271.0 KB`)** in 1 simulated year. By Year 5–10 of a long-term insolvent save, `localStorage` could hit quota failures.

---

## 8. Gameplay Depth Evaluation

1. **What can a brand-new player actually do in the first 30 minutes?**
   - Create a character -> read Day 1 *Chicago Record* & Inbox -> tap properties on the Chicago map -> work a shift at their starting job (`+$85–$120`) -> trade discounted wholesale or contraband lots at depots -> negotiate prices/credit at the Negotiation Desk -> buy/sell on the Ledger Spot Market -> accept 1–2 street contracts -> deposit money in the bank -> practice skills (`Life` tab) -> buy possessions (suit/watch/sedan/lockbox) -> build trust with a family broker to earn an Associate invite.
2. **Are early money-earning methods balanced?** **No.** A starting Bookkeeper earns `$115` for an 8-hour shift (`+28` fatigue), while a single **0-minute** Spot-Market arbitrage cycle (buy discounted West Loop Depot lot -> sell instantly on Ledger Spot Market) earns `$60–$300+` with **zero time or fatigue**, completely obsoleting legitimate employment within 3 minutes of play.
3. **Is trading genuinely strategic or simplistic arbitrage?** Currently **simplistic risk-free arbitrage**. Price history sparklines and supply/demand fluctuations *exist*, which gives a great foundation for speculation, but unlimited instant Spot Market liquidity and zero transport time collapse strategy into mechanical clicking.
4. **Are negotiations engaging and varied?** **Yes, early on — repetitive after ~20 meetings.** Multi-round bargaining with personality-sensitive walk-aways and genuine memory callbacks (`"After last time..."`) feels distinct and authentic, though the 3-round template dialogue lines repeat across similar broker meetings.
5. **Do player decisions create delayed consequences?** **Partially (3 working channels):**
   - Underground deals build `heat` -> days later Det. Keller opens a case -> warrant -> arrest -> trial -> Cook County Prison.
   - Missing debt/promise deadlines damages NPC trust, adds resentment, hurts `streetReputation`, and alters future Negotiation Desk responses.
   - Missing weekly family kick-ups increments `missedKickUpWeeks` and damages boss/family standing.
   - *Missing:* Retaliation/violence, business boycotts, informant betrayal, family demotion/expulsion/hits, eviction from apartment.
6. **Can a player pursue distinct viable career paths?**
   - **Legitimate Merchant / Business Owner:** Viable (`buy property -> operate grocery/warehouse/restaurant -> accumulate profit`), though limited to 3 business types and minimal operational levers.
   - **Mafia Climb:** Viable only up to **Caporegime** (`Civilian -> Associate -> Soldier -> Caporegime`), after which progression hits a hard wall.
   - **Independent Crime Boss / New Family / Informant / Retirement:** **Not implemented.**
7. **Is there meaningful risk of failure or bankruptcy?** **Low/Soft.** Running out of cash generates escalating rent debt (`missedRentDays`) and hurts reputation, **but the player is never evicted**, never loses possessions to repo/collection, and cannot go bankrupt or die. Even in our 365-day idle test at `-$107,799` debt, Vincent Bellucci stayed comfortably in his West Loop apartment at `100/100` health.
8. **Is there endgame depth as Caporegime or Boss?** **No.** Reaching Caporegime unlocks no crew management, no rackets, no turf wars, no sit-downs, and no path to Underboss or Boss.
9. **What gameplay loops become repetitive quickly?**
   - Clicking `Work Shift -> Rest -> Next Morning` or clicking `Property Offer Buy -> Ledger Spot Sell` without travel, scheduling, or competing NPC traders.
   - Pressing `PRACTICE (2H)` buttons on the Life screen to grind 12 skills.
   - Repeating the same 2 daily routines inside Cook County Penitentiary.

---

## 9. Mobile Interface Evaluation (`360x800`, `390x844`, `412x915`, `430x932`)

Tested live against `http://localhost:3000` in Playwright Chromium across all 4 required mobile portrait viewports covering Title Screen, Character Creation, City Map, Property Dossier, Ledger (all 4 subtabs), People (List, Dossier, Negotiation Desk), Life, Newspaper Modal, Inbox Modal, Settings Modal, and Prison Screen.

### 9.1 Cross-Viewport Measured Matrix
| Metric | `360x800` | `390x844` | `412x915` | `430x932` | Verdict |
|---|---|---|---|---|---|
| **Document Horizontal Overflow (`scrollWidth > innerWidth`)** | `0 / 16` screens | `0 / 16` screens | `0 / 16` screens | `0 / 16` screens | **PASS** |
| **Broken Images (`naturalWidth === 0`)** | `0` | `0` | `0` | `0` | **PASS** |
| **Console / Runtime Page Errors** | `0` | `0` | `0` | `0` | **PASS** |
| **Bottom Navigation Visible & Unobstructed** | `14 / 14` in-game | `14 / 14` in-game | `14 / 14` in-game | `14 / 14` in-game | **PASS** |
| **Ledger Tab Strip Hidden Horizontal Overflow** | **`680px > 334px`** | **`680px > 364px`** | **`680px > 386px`** | **`680px > 404px`** | **FAIL (All 4 sizes)** |
| **CityMap Controls `< 44px` / `< 36px`** | `16/20` (`4` `<36px`) | `16/20` (`4` `<36px`) | `16/20` (`4` `<36px`) | `16/20` (`4` `<36px`) | **FAIL** |
| **Life Screen Buttons `< 36px`** | `6` (`34px` tall) | `6` (`34px` tall) | `6` (`34px` tall) | `6` (`34px` tall) | **FAIL** |
| **Prison Toast `Dismiss` Button Size** | `49x15px` | `49x15px` | `49x15px` | `49x15px` | **FAIL** |

### 9.2 Specific Visual, Usability & Aesthetic Findings
1. **Hidden Ledger Tabs (`LedgerScreen.tsx`):** Across **all 4 viewports**, the 4-tab bar (`Accounts & Obligations`, `Journal`, `Market & Storage`, `Businesses`) measures `680px` wide inside `334–404px` containers with **no scroll arrow, edge fade, or scrollbar**. On initial render at `360x800`, only `ACCOUNTS & OBLIGATIONS` and `JOURNAL (1)` are visible — players can completely miss the Market and Businesses tabs.
2. **Illegible Prison Floor Plan SVG (`PrisonScreen.tsx`):** The Cook County Penitentiary floor plan renders 7 room labels (`CELL BLOCK B`, `CAFETERIA`, `METAL WORKSHOP`, etc.) inside a scaled SVG where room text shrinks to **`~4–5px` rendered height** on `360x800` — unreadable without zooming.
3. **Header & Toast Truncation (`TopHeader.tsx`, `App.tsx`):** While imprisoned at `360x800`, the header status clips mid-word to **`INMATE · COOK C...`**, and the crimson status toast clips **`Remanded to Cook County Penitent...`** even on `430x932`.
4. **Undersized Touch Targets (`< 44px` Android guideline):**
   - `CityMap`: `Families (66x34)`, `Markets (60x34)`, `Police (54x34)` overlay buttons are `34px` tall; SVG property marker dots are only `~12–16px` wide at default zoom (fat-finger hostile); no two-finger pinch-to-zoom.
   - `LifeScreen`: All 6 `PRACTICE (2H · +12 FATIGUE)` buttons measure `34px` height.
   - `Ledger -> Market & Storage`: `20` of `28` trade buttons fall under `44px`.
   - `App.tsx` Toast `Dismiss`: `49x15px` (nearly impossible to tap reliably on touchscreens).
5. **Portrait & Building Visual Reuse (`VintageArt.tsx:149-156, 238-254`):** Only **3 portrait photos** (`boss`, `broker`, `detective`) and **1 building photo** (`depot`) exist. As verified in our `360x800` screenshots, player Vincent Bellucci displays the **exact same Polaroid photo as Salvatore Bellomo**.
6. **Desktop Copy Leakage on Mobile Title Screen (`TitleScreen.tsx`):** Footer reads `"Enter / Space Start · M Mute · Click Properties & Dossiers to Act"` and `"Alpha 0.1 · Local Profile"`.
7. **1986 Aesthetic Fidelity Verdict:** **Strong (82/100).** The dark mahogany-and-brass shell, warm aged parchment dossiers, Playfair/Newsreader/typewriter typography, crimson seals, and *The Chicago Record* broadsheet closely honor the 1986 Chicago vintage identity with zero modern SaaS/neon bloat.

---

## 10. Known Bugs (Verified Code Citations)

| # | Severity | Bug Description | Exact File & Line |
|---|---|---|---|
| 1 | **Critical** | **Market Ceiling Pinning:** NPC business auto-restock adds `buyQty` to `currentDemand` & subtracts from `availableSupply` faster than 6% mean reversion, pinning `produce` (`$134.99`) and `olive_oil` (`$254.98`) permanently at `3.0x` base price by Day 91. | `src/core/economy.ts:310-370`, `870-880` |
| 2 | **Critical** | **Unbounded Daily Rent Debt Multiplication:** Insolvent players spawn a brand-new `DebtRecord` every single day (`355` rows = `$107,799.58` by Day 366), tripling save JSON size (`93.3 KB -> 271.0 KB`). | `src/core/simulation.ts:755-785` |
| 3 | **Critical** | **Deterministic NPC Utility Rut Freezes 2 of 5 Families:** `saveUtility` (`caution*0.6 + discipline*0.5`) permanently beats `familyUtility` for every Moretti and Bellini member, freezing both treasuries at `$485k` and `$740k` for 365 days. | `src/core/npcEngine.ts:721-735` |
| 4 | **High** | **Zero-Time Risk-Free Spot Market Arbitrage:** Discounted property offers (`0.86x–0.98x`) and premium buy offers (`1.08x–1.24x`) can be flipped instantly against infinite Ledger Spot Market liquidity in `0` minutes / `0` fatigue. | `src/core/npcEngine.ts:802`, `src/App.tsx:457-498` |
| 5 | **High** | **`biz.dailyRentCents` Never Charged:** Stored on every `BusinessRecord`, omitted from `const expenses = biz.dailyPayrollCents + biz.dailyMaintenanceCents`. | `src/core/economy.ts:913` |
| 6 | **High** | **Debug Cheat Tools Exposed in Production Settings:** `+$5,000 Test Capital`, `+7 Days`, and `Test Warrant & Prison` are accessible to every player inside Settings. | `src/components/Modals.tsx`, `src/App.tsx:972-985` |
| 7 | **Medium** | **Obligation Preview Mismatch:** Negotiation Desk (`PeopleScreen.tsx:169-174`) and Property Dossier display only `dailyRentCents` (`$46`) instead of `getUpcomingObligations(world).totalCents` (`$64`), hiding `$18` daily living costs. | `src/components/PeopleScreen.tsx:169-174`, `CityMapScreen.tsx` |
| 8 | **Medium** | **Hidden Ledger Subtabs on All Mobile Phones:** `680px`-wide tab bar overflows horizontally with no visual indicator, hiding `Market & Storage` and `Businesses` off-screen. | `src/components/LedgerScreen.tsx` |
| 9 | **Medium** | **Dead Fields & Accounts:** `accounts.player_receivables` (always `$0`), `npc.goals` (never read/updated), `org.relations` (never changed), and `player.age` / `npc.age` (never incremented on birthdays). | `src/core/types.ts`, `worldGen.ts`, `simulation.ts` |
| 10 | **Low** | **UI Polish Defects:** Prison floor-plan SVG text (`~4–5px`), `INMATE · COOK C...` header clipping, `Dismiss` button (`15px` height), desktop keyboard copy on Title Screen, and player/Sal portrait duplication. | `PrisonScreen.tsx`, `TopHeader.tsx`, `TitleScreen.tsx`, `VintageArt.tsx` |

---

## 11. Missing Systems (Compared Against Master Vision)

1. **Closed-Loop Counterparty Economy:** Real cash transfers between Player, NPCs, Businesses, and Organizations (eliminating `'system_economy'` faucets/sinks).
2. **NPC-to-NPC Social Graph & Autonomous Agency:** Friendships, rivalries, NPC-to-NPC trading/negotiation, gossip/rumor propagation, job changes, property purchases, and goal-driven daily schedules.
3. **Dynamic Criminal Family Strategy:** Family expenses/payrolls, recruitment, NPC promotions/demotions, territory wars, alliances, betrayals, rackets, leadership succession, and family collapse.
4. **Full Player Criminal & Alternative Career Paths:** Consigliere/Underboss/Boss progression, crew command, founding an independent family, informant/witness flipping, and retirement.
5. **World-Wide Police & Justice:** Police investigating and arresting NPCs and rival families, detective caseloads, corruption/bribes, appeals, witness NPCs, and asset forfeiture.
6. **Human Life Cycle & Real Consequences:** Character aging, mortality/violence/hospitalization, eviction & asset repossession on default, and household/kin ties.
7. **Deeper Prison Ecosystem:** Dynamic inmate roster fed by real NPC arrests, prison gangs, contraband, fights, bribery, and outside-world crew management from jail.
8. **Native Android / Capacitor Readiness:** SQLite/Filesystem save backend, native share/export, pinch-to-zoom map, Android back-button & safe-area handling, optional cloud sync.

---

## 12. Performance Concerns

1. **Deep-Cloning Entire `WorldState` Every Action & 15s Tick (`src/App.tsx`):** `commitWorldMutation` executes `JSON.parse(JSON.stringify(prev))` synchronously on the main thread, followed immediately by **two** synchronous `window.localStorage.setItem` calls (`primary` + `backup` in `src/core/persistence.ts`). At `93 KB` this takes `< 5 ms`, but at `271 KB` (Year 1 insolvent save) or `1 MB+` (multi-year save with richer NPC graphs), synchronous double serialization every 15 seconds will cause noticeable frame stutters on mid-range Android devices.
2. **Unbounded Arrays in `WorldState`:** While `ledger` (400), `memories` (24/NPC), `simulationLog`, and `newspapers` are capped, **`world.debts`**, **`world.promises`**, **`world.contracts`**, **`world.policeCases`**, and **`world.notifications`** either lack caps or grow indefinitely under sustained play.
3. **SVG Map Re-Renders (`CityMapScreen.tsx`):** Panning/zooming triggers React state re-renders across all 12 district polygons and 23 property nodes; moving pan/zoom transforms to a CSS `transform` ref or memoizing static district layers will keep 60fps smooth on mobile WebViews.

---

## 13. Save Compatibility Concerns

1. **Schema Versioning Works (`v1 -> v2`), Must Stay Additive:** `migrateWorldState()` (`src/core/persistence.ts:44-89`) cleanly backfills missing fields (`contracts`, `prison`, `archivedCharacters`). Future Alpha 0.1.3+ upgrades (adding `npc.relationships`, family expenses, consolidated debts) MUST remain strictly additive (`v2 -> v3`) with safe defaults so existing saves load without resets.
2. **`localStorage` Fragility:** `localStorage` is synchronous, lacks transactions, is bounded to ~5 MB across origins, and is unsuitable for a multi-year Android APK. Migrating to IndexedDB (web) + Capacitor SQLite/Filesystem (Android) with automatic one-time import from `made_chicago_1986_save_v1` is critical before Beta.
3. **Ledger Audit Truncation:** Capping `world.ledger` at 400 entries preserves size, but means older lifetime audit history is lost; archiving rolled-up monthly summaries before pruning keeps long-term books accurate.

---

## 14. Recommended Development Priorities & Brutally Honest Scorecard

### 14.1 Official Alpha 0.1.2 Scorecard (Out of 100)
*Scores reflect actual executed code and stress-test evidence — never UI appearance alone.*

| Metric | Score (/100) | Brutal Evidence-Based Justification |
|---|---:|---|
| **Architecture** | **68 / 100** | Clean modular TypeScript, deterministic seeded PRNG, integer-cent math, schema migration, zero runtime errors — penalized by browser-only `localStorage`, unused `express`/`@google/genai` deps, and `JSON.parse(JSON.stringify)` main-thread saves. |
| **Visual Identity** | **82 / 100** | Authentic 1986 Chicago brass/parchment/newsprint identity, zero modern bloat — penalized by portrait/building reuse (only 3 portraits & 1 building photo) and tiny Prison SVG labels. |
| **Mobile Usability** | **54 / 100** | Zero horizontal page overflow, zero broken images, solid bottom nav — severely penalized by invisible Ledger tab overflow on all 4 phone widths, `34px`/`15px` touch targets, tiny map pins, no pinch-to-zoom, and header/toast truncation. |
| **Persistence & Reliability** | **64 / 100** | Reliable `v1->v2` migration, backup recovery key, export/import, and 0 crashes over 365 simulated days — penalized by unbounded `world.debts` (`3x` save bloat/year) and fragile `localStorage` storage. |
| **Economic Realism** | **42 / 100** | Genuine integer-cent player ledger and real emergent warehouse bankruptcies — severely penalized by infinite Spot Market arbitrage, non-conserved faucets/sinks, `produce`/`olive_oil` 3.0x ceiling pinning, and uncharged `biz.dailyRentCents`. |
| **NPC Intelligence** | **31 / 100** | Real player-facing episodic memory and negotiation learning — severely penalized by 0 NPC-to-NPC relationships, 0 NPC trades/property/career actions, unread `npc.goals`, and a deterministic rut freezing 2 families for 365 days. |
| **Living World Depth** | **26 / 100** | Businesses can fail and prices oscillate — but 15+ core world systems (ages, ownership, family relations, leadership, arrests, crime, rent, deaths, goals) remained 100% frozen over 365 days. |
| **Criminal Family Simulation** | **22 / 100** | Strong lore and kick-up UI — but zero family expenses, zero wars/alliances, zero NPC promotions/betrayals, Moretti/Bellini frozen for 365 days, and player capped at a hollow Caporegime rank. |
| **Police & Justice Simulation** | **38 / 100** | Functional player heat -> investigation -> warrant -> bail -> lawyer -> trial -> prison pipeline — but 100% player-only (0 NPC/family investigations), hardcoded to 1 detective, no appeals/corruption/witnesses. |
| **Prison Simulation** | **44 / 100** | Playable dedicated screen with routines, commissary, skills, parole, and paused offline skip — but only 1 inmate & 1 guard, no prison politics/contraband, and illegible mobile floor plan. |
| **Gameplay Longevity** | **34 / 100** | Engaging first 20–30 minutes — quickly undercut by 0-minute Spot arbitrage, exposed `+$5,000` debug button, no bankruptcy/eviction teeth, and an empty Caporegime endgame. |
| **Android Readiness** | **45 / 100** | Portrait layout and offline TypeScript engine are ~80% Capacitor-compatible, but no Capacitor project exists yet, and `localStorage`, Blob download, pinch-zoom, safe areas, and hardware back button remain unbuilt. |
| **Overall Alpha 0.1.2 Score** | **46 / 100** | **A stylish, stable vertical slice with a solid deterministic core and real negotiation memory — but its macro-world, NPC autonomy, families, and economy are still largely Potemkin facades that must be deepened before adding more screens.** |

### 14.2 Top 10 Most Important Improvements (Strict Priority Order)
1. **Close the Economic Loop & Kill Day-1 Exploits (P0):** Wire player purchases, sales, rent, wages, and debt repayments to real counterparty NPC/Business/Org balances; cap Ledger Spot Market liquidity and add travel/time costs to kill 0-minute arbitrage; fix `produce`/`olive_oil` restock ceiling pinning; deduct `biz.dailyRentCents`; and gate/remove the `+$5,000` debug tool from production builds.
2. **Fix Unbounded Debt Bloat & Add Real Financial Consequences (P0):** Consolidate recurring unpaid rent into a single landlord arrears balance (fixing the `355`-debt / `271 KB` annual save bloat), add eviction/asset repossession/enforcer collection on sustained default, and unify `getUpcomingObligations` across Property Dossier & Negotiation Desk (`$64`, not `$46`).
3. **Fix Mobile Navigation, Touch Targets & Map Ergonomics (P0):** Make Ledger's 4 subtabs visible/accessible on `360px` screens (2x2 grid or compact tabs with clear scroll indicator), bring all interactive buttons and map pins to `>= 44px` touch targets (including Prison `Dismiss` and Life `Practice`), add two-finger pinch-to-zoom on `CityMapScreen`, make Prison floor-plan labels legible, and remove desktop keyboard hints from Title Screen.
4. **Eliminate the NPC Utility Rut & Activate True NPC Agency (P1):** Replace the 6-NPC/day cash faucet with a goal-driven daily scheduler that actually reads/advances `npc.goals`, gives NPCs living expenses and inventories, allows NPC-to-NPC trades, job changes, and property purchases, and adds stochastic/context weights so Moretti and Bellini operate dynamically.
5. **Build the NPC-to-NPC Relationship Graph & Rumor Propagation (P1):** Add `relationships: Record<string, DirectionalRelationship>` to `NPC` so characters form independent friendships, rivalries, debts, and grudges without the player, and wire `NPCMemory` gossip spreading so broken promises and betrayals travel through neighborhoods and families.
6. **Turn the 5 Criminal Families into Real Economic & Political Actors (P1):** Give every family real recurring expenses (payroll, bribes, defense), revenue rackets, recruitment/promotions, dynamic `org.relations` diplomacy, territory flips (`controllingOrgId`), wars/sit-downs, and genuine collapse/succession conditions — and extend player progression through Underboss, Boss, or founding a new family.
7. **Make Police & Justice World-Wide (P1):** Run investigations, warrants, bail, trials, and Cook County sentences across **all** high-heat NPCs and families (not just the player), utilize Det. Morrison, FBI Agent Hargrove, and Judge Whittaker actively, and feed convicted NPCs dynamically into the Prison roster.
8. **Implement Living World Time & Demographics (P2):** Tick character birthdays/aging annually, connect health/stress/violence to hospitalization and mortality (`deceased` + succession), and make neighborhood `commercialDemand`, `crimeRate`, `rentLevelCents`, and `population` respond dynamically to business openings, closures, and family activity.
9. **Upgrade Persistence & Performance for Multi-Year Saves (P2):** Eliminate synchronous `JSON.parse(JSON.stringify)` + double `localStorage.setItem` on every 15s tick; debounce saves, cap/archive old notifications/contracts/ledger summaries, and abstract storage behind an async adapter ready for IndexedDB (web) and `@capacitor-community/sqlite` (Android).
10. **Prepare Capacitor Android Packaging & Expand Visual Variety (P2):** Add `@capacitor/android`, native export/share (`@capacitor/filesystem` + `@capacitor/share`), hardware back button, `appStateChange` offline catch-up, safe-area insets, and expand the portrait/building artwork pool so the player and major NPCs have distinct faces.
