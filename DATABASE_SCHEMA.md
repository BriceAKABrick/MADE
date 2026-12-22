## Alpha 0.2.0 update

World schema v3 remains supported. Optional NPC inventory acquiredDay tracks age. New snapshot checksums use full1_ with legacy fnv1a_ read support.

# MADE — Save & World Data Schema (`Save Schema v3`)

**Persistence Engine:** Browser `localStorage` (`made_chicago_1986_save_v1` + atomic backup key + manual JSON export/import)  
**Schema Version:** `3` (`GAME_CONFIG.saveVersion = 3`)  
**Backward Compatibility:** Non-destructive automatic migration from `v1` and `v2` via `migrateWorldState()` in `src/core/persistence.ts`.

---

## 1. Top-Level `WorldState` Structure (`src/core/types.ts`)

| Field | Type | Description |
| :--- | :--- | :--- |
| `saveVersion` | `number` | Current schema version (`3`) |
| `worldSeed` | `number` | Deterministic Mulberry32 seed (e.g., `19861014`) |
| `rngState` | `number` | Current deterministic PRNG state |
| `day` / `minuteOfDay` | `number` | Authoritative Chicago clock (Day 1 = Oct 14, 1986) |
| `lastDailyTickDay` / `lastWeeklyTickDay` | `number` | Idempotent billing guards preventing duplicate ticks |
| `accounts` | `AccountBalances` | Player cash, bank, aggregate business funds, receivables, debts (integer cents) |
| `openingTrackedMoneySupplyCents` | `number` | Opening baseline tracked supply for exact `$0.00` reconciliation |
| `externalInflowsCents` / `externalOutflowsCents` | `number` | Cumulative accounted external-sector inflows/outflows (integer cents) |
| `processedTxIds` | `string[]` | Bounded idempotency ring buffer of processed financial `txId`s |
| `pendingDecisions` | `PendingDecision[]` | Urgent deferred events (e.g., offline eviction holds awaiting player choice) |
| `player` | `PlayerCharacter` | Profile, `housingTier`, `dailyRentCents`, skills, inventory, possessions, employment, justice status |
| `neighborhoods` | `Record<NeighborhoodId, Neighborhood>` | 12 Chicago districts with dynamic influence, demand, police presence |
| `organizations` | `Record<OrganizationId, Organization>` | 5 criminal families with live `treasuryCents`, territory, and rankings |
| `npcs` | `Record<string, NPC>` | Persistent characters with `cashCents`, 16 traits, directional relationships, episodic memories |
| `properties` | `Record<string, Property>` | Interactive Chicago buildings, occupancy, physical `merchandiseStock`, active versioned offers (`id`, `offerVersion`, `stockSource`, `expiresDay`) |
| `businesses` | `Record<string, BusinessRecord>` | Separate `operatingFundsCents`, `dailyRentCents`, `lastDailyRentPaidCents`, `closureStatus`, `insolventDays` |
| `market` | `Record<CommodityId, MarketCommodity>` | Spot price, `availableSupply`, `purchasingBudgetCents`, `daysAtPriceLimit`, price history |
| `debts` | `DebtRecord[]` | Consolidated recurring arrears + distinct loans with `creditorAccountId`, `representativeNpcId`, `associatedTransactionId`, `obligationType`, `enforcementStage`, `collateralAssetId` |
| `ledger` | `LedgerTransaction[]` | Balanced financial journal with `txId`, `sourceAccount`, `destinationAccount`, `amountCents`, `category`, `status` |
| `promises` / `contracts` / `cases` / `prison` | Structured arrays/objects | Active contracts, legal warrants/trials, Cook County Penitentiary state |
| `newspapers` / `messages` / `archivedCharacters` | Structured arrays | *The Chicago Record* editions, inbox notices, and Hall of Records succession archive |

---

## 2. Financial Account Namespace (`FinancialAccountId`)

- `player_cash` — Personal pocket cash
- `player_bank` — First Continental Bank of Chicago account
- `player_business_funds` — Derived aggregate of player-owned `biz:<id>` accounts
- `npc:<npcId>` — Individual NPC cash balance
- `org:<orgId>` — Criminal family treasury
- `biz:<bizId>` — Commercial business operating account (strictly separate from owner personal cash)
- `market:<commodityId>` — Finite Spot Exchange commodity desk cash budget
- `external_*` — Accounted boundary sectors (`external_consumer_sector`, `external_labor_market`, `external_supply_wholesale`, `external_bank_interest`, `external_civic_authority`, `external_asset_dealers`, `external_landlord_pool`)

---

## 3. Non-Destructive Migration Rules (`v1/v2 -> v3`)

Executed automatically on load or JSON import (`migrateWorldState()`):
1. Preserves all player cash/bank/inventory/possessions, businesses, properties, organizations, newspapers, and NPC episodic memories.
2. Consolidates duplicate legacy recurring `rent_arrears` and `business_arrears` debt rows into a single active `DebtRecord` per `(creditorId, obligationType)` while preserving exact total `remainingCents` to the cent.
3. Initializes `housingTier` from current `dailyRentCents`, backfills `closureStatus` (`'open'` / `'insolvent_closed'`), seeds missing `market[id].purchasingBudgetCents` and `daysAtPriceLimit`, backfills `prop.merchandiseStock` / `offer.stockSource` on active wholesale offers, deterministically backfills `debt.creditorAccountId` and `representativeNpcId` without altering legacy ownership, initializes `processedTxIds` and `pendingDecisions`, and calibrates `openingTrackedSupplyCents` so migrated saves immediately reconcile with `reconciliationDifferenceCents === 0`.
