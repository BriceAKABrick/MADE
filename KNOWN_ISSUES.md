# Known Issues & Current Limitations — MADE Alpha 0.1.3

This document honestly tracks active limitations and planned follow-up work. No mock or placeholder systems are used to mask unbuilt features.

## Resolved in Alpha 0.1.3 (Previously Open in Alpha 0.1.2)
- Arbitrary NPC cash fabrication, frozen Moretti/Bellini treasuries, permanent `3.0x` price pinning on `produce` and `olive_oil`, infinite spot inventory/budgets, zero-spread arbitrage, unbilled business rent, runaway duplicate debt rows, mismatched nightly obligation displays, clipped mobile Ledger tabs, and public developer cheats have all been resolved and verified (see `ALPHA_0_1_3_ECONOMY_REPORT.md`).

## Platform & Persistence
- **Local Profile Only (No Cloud Sync Yet):** Save data persists reliably in browser `localStorage` (`Save Schema v3`, migrating `v1`/`v2` non-destructively) with atomic write backups and manual JSON export/import (`Settings -> Export Save JSON / Import Save JSON`). Multi-device authentication and Cloud Firestore sync remain deferred.
- **Web Runtime Target:** The current build runs as a responsive portrait-first web application (desktop + mobile web) rather than a packaged Capacitor Android APK or native Jetpack Compose binary.

## Simulation & Feature Depth (Deferred to Future Updates)
- **External Boundary Sectors:** Macro customer spending, general labor wages, and external wholesale producers are accounted via explicit external sectors (`external_*`) rather than 300 individually simulated citizen households.
- **NPC-to-NPC Social Graph:** Named brokers, business owners, attorneys, police detectives, and family leaders track memory and directional relationships with the player and organizations, but full NPC-to-NPC friendships, rivalries, marriages, and autonomous inter-family diplomacy/wars are scheduled for a dedicated future update.
- **Criminal Rackets & Caporegime Crew Management:** Reaching **Caporegime** raises weekly kick-up, grants direct leadership access, and strengthens district family influence, but assigning subordinate NPC soldiers to autonomous rackets/collections is scheduled for a future milestone.
- **World-Wide Police & Prison Depth:** Law enforcement primarily tracks player heat and cases; deeper city-wide detective investigations, RICO conspiracies, and expanded prison faction politics remain deferred.
- **Personal Life & Estate Inheritance:** Retirement succession archives the outgoing character to the Hall of Records and preserves the ongoing Chicago world while returning owned properties to the estate market; marriage, heirs, direct wills, and automatic fatal medical events remain planned for later updates.
