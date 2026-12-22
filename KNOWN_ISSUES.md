## Alpha 0.2.0 update

Employment changes remain rare. Full snapshot serialization needs handset profiling. See ALPHA_0_2_0_NPC_INTELLIGENCE_REPORT.md.

# Known Issues & Current Limitations — MADE Alpha 0.1.4

This document honestly tracks active limitations and planned follow-up work. No mock or placeholder systems are used to mask unbuilt features.

## Resolved in Alpha 0.1.3, 0.1.3a & 0.1.4
- **Alpha 0.1.4 Mobile Experience Update:** Replaced raw client-pixel map panning with accurate SVG-space coordinate math (`src/core/mapMath.ts`), added true 2-finger pinch-to-zoom, double-tap zoom, zoom-adaptive `>=44px` marker hitboxes, overlap disambiguation, in-container mobile Property Dossier bottom sheets guaranteed not to cover `BottomNav`, portrait-legible 2-column Cook County Penitentiary blueprint (`PrisonScreen.tsx`), `100dvh` + `env(safe-area-inset-*)` viewport foundation, `>=44px` primary touch targets across all screens, and multi-line wrapping feedback banners (see `ALPHA_0_1_4_MOBILE_REPORT.md`).
- **Alpha 0.1.3a Reliability Patch:** Fixed stale/exhausted negotiated trade execution & double handling-time risks, eliminated silent `Math.min` stock destruction when selling to full businesses (`24/24`) and backed property wholesale offers with physical `merchandiseStock`, enforced explicit `creditorAccountId` / `representativeNpcId` ownership on business trade credit and org-backed loans, eliminated silent external subsidies for insolvent named employers and contract issuers with atomic pre-mutation settlement, and enabled combined `player_cash` -> `player_bank` nightly obligation settlement (see `ALPHA_0_1_3A_RELIABILITY_REPORT.md`).
- **Alpha 0.1.3 Economic Integrity:** Resolved arbitrary NPC cash fabrication, frozen Moretti/Bellini treasuries, permanent `3.0x` price pinning on `produce` and `olive_oil`, infinite spot inventory/budgets, zero-spread arbitrage, unbilled business rent, runaway duplicate debt rows, mismatched nightly obligation displays, clipped mobile Ledger tabs, and public developer cheats (see `ALPHA_0_1_3_ECONOMY_REPORT.md`).

## Known Economic Accounting Limitations (Deferred to Future Updates)
- **Business Profit Inventory Cost Accounting (COGS):** Daily business profit reporting (`lastDailyProfitCents`) currently reflects cash operating revenue minus payroll, maintenance, and commercial rent rather than historical per-unit inventory cost of goods sold (COGS) upon stock consumption. Proper inventory cost accounting is planned for a dedicated accounting pass.
- **Character Succession Estate Settlement:** Retiring or succeeding to a new character (`continueNewCharacterInExistingWorld`) archives the outgoing life, releases player-owned deeds to the Chicago estate market, and re-baselines `economicFlowStats.openingTrackedSupplyCents`. A future update will replace reconciliation re-baselining with an explicit ledger-tracked estate settlement model (estate liquidation, creditor payoff, taxes, and inheritance transfers).

## Platform & Persistence
- **Local Profile Only (No Cloud Sync Yet):** Save data persists reliably in browser `localStorage` (`Save Schema v3`, migrating `v1`/`v2`/pre-0.1.3a `v3` non-destructively) with atomic write backups and manual JSON export/import (`Settings -> Export Save JSON / Import Save JSON`). Multi-device authentication and Cloud Firestore sync remain deferred.
- **Web Runtime Target & Physical Handset Verification:** The current build runs as a responsive portrait-first web application (verified across `360x800`, `390x844`, `412x915`, `430x932`, and `1280x800` in headless Chromium) rather than a packaged Capacitor Android APK or native Jetpack Compose binary. Physical Android/iOS soft-keyboard resize timing and hardware cutout safe-area insets are coded defensively (`100dvh`, `env(safe-area-inset-*)`, `scroll-margin-bottom`) but remain to be validated on physical handsets during future packaging.

## Simulation & Feature Depth (Deferred to Future Updates)
- **External Boundary Sectors:** Macro customer spending, general labor wages, and external wholesale producers are accounted via explicit external sectors (`external_*`) rather than 300 individually simulated citizen households.
- **NPC-to-NPC Social Graph:** Named brokers, business owners, attorneys, police detectives, and family leaders track memory and directional relationships with the player and organizations, but full NPC-to-NPC friendships, rivalries, marriages, and autonomous inter-family diplomacy/wars are scheduled for a dedicated future update.
- **Criminal Rackets & Caporegime Crew Management:** Reaching **Caporegime** raises weekly kick-up, grants direct leadership access, and strengthens district family influence, but assigning subordinate NPC soldiers to autonomous rackets/collections is scheduled for a future milestone.
- **World-Wide Police & Prison Depth:** Law enforcement primarily tracks player heat and cases; deeper city-wide detective investigations, RICO conspiracies, and expanded prison faction politics remain deferred.
- **Personal Life & Estate Inheritance:** Marriage, heirs, direct wills, and automatic fatal medical events remain planned for later updates alongside the explicit estate settlement model noted above.
