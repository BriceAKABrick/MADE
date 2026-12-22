# Known Issues & Current Limitations — MADE Alpha 0.1.1

This document honestly tracks active limitations and planned follow-up work. No mock or placeholder systems are used to mask unbuilt features.

## Platform & Persistence
- **Local Development Profile Only (No Cloud Sync Yet):** Save data persists reliably in browser `localStorage` with atomic write backups and manual JSON export/import (`Settings -> Export Save JSON / Import Save JSON`). Multi-device Google Sign-In and Cloud Firestore sync are intentionally omitted until cloud authentication is provisioned for this deployment.
- **Web Runtime Target:** The current build runs as a responsive portrait-first web application (desktop + mobile web) rather than a native Android APK/Jetpack Compose binary.

## Simulation & Feature Depth (Planned for Later Stage 6+ Iterations)
- **NPC Population Scale:** The active Chicago roster currently simulates named district brokers, business owners, attorneys, police detectives, and leadership across all 5 families rather than a full 300-NPC individual graph.
- **Crew Assignment Under Caporegime:** Reaching **Caporegime** raises weekly kick-up, grants direct leadership access, and strengthens district family influence, but assigning subordinate NPC soldiers to autonomous rackets/collections is scheduled for a subsequent Stage 6 update.
- **Personal Life & Estate Inheritance:** Retiring a character into a successor preserves the ongoing Chicago world and records the prior character in the Hall of Records, while releasing properties back to the open estate market; bloodline wills/direct family inheritance and marriage are planned for future milestones.
- **Death / Medical Emergency Trigger:** Health decays under severe neglect and prison incidents, though full terminal hospitalization / sudden death succession triggers are currently invoked manually via Retirement Succession rather than automatic fatal events.
