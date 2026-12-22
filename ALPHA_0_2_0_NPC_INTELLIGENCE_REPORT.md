# Alpha 0.2.0 reliability and NPC corrections

Based on 6084aa9. Save schema remains v3. No social graph or gossip in this release.

## Verification

- 95/95 tests with node --import tsx --test src/core/*.test.ts. TypeScript and Vite production build passed. Bundle size warning remains.
- Headless Chromium with a local 390x844 production build and an isolated IndexedDB test page. Confirmed stale tab rejection, malformed import rejection, missing primary recovery and gameplay reload. No physical handset test or live deployment verification.
- Bookkeeper, West Loop, no player input. Advanced 1,440 minutes at a time and checked reconciliation daily for 1,095 days. Zero unexplained cents on all 3,285 checks.

| Seed | Trades | Employment changes | Goals completed | Equipment buys | Final JSON characters |
| --- | ---: | ---: | ---: | ---: | ---: |
|19861014|18847|1|6392|249|395535|
|19861015|18178|1|6581|243|394950|
|19861016|18548|0|6380|245|394507|

## Limitations

Job mobility is still low. Aged inventory may sell at a loss. Trade volume needs playtesting before balance changes. Personal equipment remains an aggregate value, not a property deed. Full snapshot checksums add serialization cost and are corruption indicators only. Older fingerprints remain readable. Web Locks coordinate browser writers and IndexedDB checks the expected revision within the write transaction. The localStorage fallback has weaker cross-tab guarantees on browsers without Web Locks. Explicit force-save can intentionally replace a newer snapshot.
