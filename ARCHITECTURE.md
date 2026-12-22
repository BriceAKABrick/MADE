# MADE — Architecture Overview

## Module Separation
- `src/core/types.ts` — Strongly typed persistent world state, integer-cent financial accounts, directional relationships, NPCs, businesses, justice cases, and prison records.
- `src/core/config.ts` — Centralized balancing configuration (backgrounds, commodities, elasticities, business parameters, promotion thresholds, time scales).
- `src/core/rng.ts` — Deterministic `Mulberry32` seeded PRNG for reproducible world generation and automated simulation tests.
- `src/core/money.ts` — Integer-cent accounting, balanced double-entry ledger recorder, storage capacity enforcement, and pre-purchase financial forecasting.
- `src/core/worldGen.ts` — Deterministic 1986 Chicago world generator (12 neighborhoods, 5 criminal families, 32+ NPCs, interactive properties, businesses, markets, inaugural newspaper).
- `src/core/economy.ts` — Dynamic supply/demand market pricing, commodity trades, employment shifts, diminishing-returns skills, bank transfers, debt repayment, kick-up tribute, and daily business P&L.
- `src/core/npcEngine.ts` — Utility-based NPC decision engine, hierarchy access rules, episodic memory recording, descriptive relationship labels, and reusable negotiation evaluator.
- `src/core/simulation.ts` — Authoritative game clock, chronological daily/weekly scheduler (preventing duplicate billing), offline catch-up processor, police/court progression, playable prison routines, and newspaper generator.
- `src/core/persistence.ts` — Atomic local persistence with backup recovery, JSON snapshot export/import, and honest Local Development Profile reporting.
- `src/core/simulation.test.ts` — Automated `node:test` deterministic simulation & 30-day economic stability test suite.
- `src/components/` — Presentation layer strictly decoupled from simulation math (`TitleScreen`, `CharacterCreation`, `TopHeader`, `BottomNav`, `CityMapScreen`, `LedgerScreen`, `PeopleScreen`, `LifeScreen`, `PrisonScreen`, `Modals`, `VintageArt`).
