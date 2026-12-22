# MADE — Alpha 0.1.4 Mobile Experience Report

**Update Name:** Mobile Experience Update  
**Build Version:** `Alpha 0.1.4` (`saveVersion: 3`, full backward compatibility with `v1`, `v2`, and Alpha 0.1.3 / 0.1.3a saves)  
**Target Focus:** Mobile usability, accurate Chicago SVG atlas coordinate math & touch/pinch gestures, mobile property dossier bottom sheet, `>= 44px` touch ergonomics, portrait-legible Prison interface, wrapping feedback banner, and responsive multi-viewport verification.

---

## 1. Mobile Layout & Safe-Area Audit

### Structural Changes Implemented
- **Dynamic Viewport Sizing (`src/index.css`, `src/App.tsx`, `src/components/TitleScreen.tsx`, `src/components/CharacterCreation.tsx`, `src/components/Modals.tsx`):**
  - Replaced rigid `h-screen w-screen` assumptions with `h-[100dvh] w-full max-w-full overflow-hidden` on the root application shell and `min-h-[100dvh]` on full-bleed entry flows (`TitleScreen`, `CharacterCreation`) so mobile browser address bars and bottom toolbars do not clip the bottom navigation bar or primary action buttons.
  - Added `overflow-x: hidden`, `overscroll-behavior-y: contain`, `-webkit-text-size-adjust: 100%`, `touch-action: manipulation`, subtle tap highlight styling, and `scroll-margin-bottom: 5rem` on form inputs in `src/index.css` so focused fields scroll comfortably above virtual keyboards.
  - Updated all modals (`Modals.tsx` — Newspaper, Inbox, Settings) to use `max-h-[90dvh]` / `max-h-[88dvh]` inside safe-padded overlays with sticky headers and independently scrollable bodies.
- **Safe-Area Inset Handling (`src/index.css`, `TopHeader.tsx`, `BottomNav.tsx`, `TitleScreen.tsx`, `CharacterCreation.tsx`, `App.tsx`):**
  - Applied `env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`, `env(safe-area-inset-left)`, and `env(safe-area-inset-right)` utility styles across the Top Header, Bottom Navigation, Feedback Banner, Title Screen, and Character Creation dossier so device notches, status bars, and gesture indicator bars never obscure controls.
- **Desktop Layout Preserved:**
  - Verified at `1280 x 800`: side-by-side City Map + vintage Property Dossier folio (`lg:static`), horizontal Ledger tab strip, desktop keyboard hint on Title Screen (`hidden sm:inline`), desktop mouse-wheel zoom on the Chicago atlas, and full horizontal Cook County Penitentiary SVG blueprint remain intact.

---

## 2. Map Coordinate & Gesture Implementation

### Dedicated Pure Map Geometry Engine (`src/core/mapMath.ts`)
Previously, `CityMapScreen.tsx` scaled raw pointer `clientX` / `clientY` deltas directly without accounting for `viewBox="0 0 1000 1000"` and `preserveAspectRatio="xMidYMid meet"` letterboxing across narrow portrait phones vs wide desktop screens.

Alpha 0.1.4 introduces `src/core/mapMath.ts` as a pure, framework-free coordinate and gesture engine:
- **Exact Screen <-> SVG <-> Map Space Conversion:**
  - `getSvgViewportMetrics()` computes the exact rendered `scale`, `offsetX`, and `offsetY` for the `1000 x 1000` viewBox inside any DOM `DOMRect`.
  - `clientToSvgPoint()`, `svgToMapPoint()`, and `mapToSvgPoint()` convert pointer positions identically across `360x800`, `390x844`, `412x915`, `430x932`, and `1280x800`.
- **Smooth Camera Movement & Bounds (`clampZoom`, `clampPan`, `centerMapOnPoint`, `getDefaultMapCamera`):**
  - Zoom clamped cleanly to `[0.8, 3.2]`.
  - Pan clamping constrains the viewport's map center to `[110..920, 80..920]`, allowing outer neighborhoods (Rogers Park, Pullman, Calumet, O'Hare/West Loop edges) to center comfortably while guaranteeing Chicago can never be dragged off-screen.
- **Multi-Touch & Desktop Gestures (`CityMapScreen.tsx` + `mapMath.ts`):**
  - **One-Finger Pan (`applyPanDelta`):** 1:1 visual tracking with a drag-distance threshold (`8px`) that suppresses accidental pin selection after panning.
  - **Two-Finger Pinch-to-Zoom (`getTwoPointerMetrics`, `applyPinchTransform`):** Tracks both active pointer IDs via `PointerEvent`, scales smoothly around the live two-finger midpoint, and handles 2-finger -> 1-finger release without camera jumps via synchronous `commitCamera()` ref synchronization.
  - **Mobile Double-Tap Zoom (`applyZoomAtClientPoint`):** Tapping twice rapidly on the map zooms in centered on the tapped location (or resets smoothly once zoomed deep).
  - **Desktop Mouse Wheel Zoom:** Preserved and upgraded to zoom around the cursor position in SVG map space.
  - **Touch Gesture Isolation:** `touch-none` is applied strictly to the `<svg>` atlas element so vertical scrolling in surrounding drawers, dossiers, and modals works naturally.
- **Accessible Map Controls & Markers:**
  - Right-side `44 x 44px` (`w-11 h-11`) `+`, `−`, Center on Apartment, and Reset Map View buttons with a live zoom readout (`1.1x`, `2.3x`, etc.).
  - Zoom-adaptive invisible hitboxes (`computeMarkerHitRadiusMapUnits`) ensure every property pin maintains a generous touch target (`>= 44px` screen-equivalent diameter) across zoom levels without visually bloating labels.
  - Distinct visual glyphs and styling across all 6 property categories (`H` Residence, `$` Owned Business, `!` Active Trade Offer, `W` Employment Shift, `S` For Sale, `P/C/X` Civic/Law), halo-stroked neighborhood labels, toggleable map legend (`Key`), overlap disambiguation picker (`findNearbyPropertiesForTap` / `data-testid="map-cluster-picker"`), and an accessible `Places (N)` / Search Results drawer (`data-testid="map-search-results"`) that centers and zooms on selection and closes automatically.

---

## 3. Property Dossier & Bottom Sheet Fixes

- **Contained Dynamic Bottom Sheet (`src/components/CityMapScreen.tsx`):**
  - Replaced the fixed-pixel `fixed bottom-[56px] max-h-[58vh]` overlay with an in-container `absolute inset-x-0 bottom-0 max-h-[74%] lg:static` sheet mounted strictly inside the `CityMapScreen` flex body above `BottomNav`. This mathematically eliminates BottomNav overlap regardless of safe-area height or mobile browser toolbar expansion.
  - Added a sticky header with a `44 x 44px` Close (`×`) button, clear property title/district/status summary, and an independently scrollable body with bottom clearance.
- **Live Offer & Quantity State Sync:**
  - Upgraded quantity steppers (`−`, numeric input, `+`) and trade confirmation buttons to `>= 44px` touch height.
  - Added a reactive `useEffect` guard tied to `selectedProperty.id`, `activeOffer.id`, `activeOffer.offerVersion`, and `activeOffer.quantityAvailable` so reviewing quantity immediately clamps or resets when an offer's stock changes or is exhausted.

---

## 4. Touch Target Improvements

Audited and upgraded all primary interactive controls across every screen to meet `>= 44px` minimum tap targets:
- **TopHeader (`src/components/TopHeader.tsx`):** Newspaper, Inbox, and Settings buttons upgraded to `min-w-[44px] min-h-[44px]`; brass status strip upgraded to `min-h-[44px]` with responsive wrapping.
- **BottomNav (`src/components/BottomNav.tsx`):** All 4 navigation tabs (`CITY`, `LEDGER`, `PEOPLE`, `LIFE`) upgraded to `min-h-[56px]` with safe-area bottom/side padding.
- **CityMapScreen (`src/components/CityMapScreen.tsx`):** Search input, Clear (`×`), `Places (N)`, Category filters, Territory/Police/Business overlays, Zoom `+`/`−`, Center, Reset, Dossier Close, Quantity controls, and action buttons all `>= 44px`. (Compact secondary `Key` / quick-jump badges in the bottom-left legend bar use `min-h-[36px]` intentionally to preserve atlas visibility.)
- **LedgerScreen (`src/components/LedgerScreen.tsx`):** 2x2 mobile sub-tabs (`Accounts`, `Market`, `Businesses`, `Journal`), Bank Deposit/Withdraw buttons, Debt partial/full repayment controls, Journal category filter chips, Spot Market quantity `−`/`+` and Buy/Sell triggers, and Business capital/hire/wage controls all `>= 44px`.
- **PeopleScreen (`src/components/PeopleScreen.tsx`):** Relationship/district filters, NPC dossier cards, Negotiation Desk counter/accept/walk-away controls, credit-line/debt-extension triggers, and neighborhood contract accept/complete buttons all `>= 44px`.
- **LifeScreen (`src/components/LifeScreen.tsx`):** Skill practice buttons, Housing lease tier switches, Chicago Dealers buy/sell buttons, Bail Bond / Attorney controls, and Succession retirement actions all `>= 44px`.
- **PrisonScreen (`src/components/PrisonScreen.tsx`), Modals (`src/components/Modals.tsx`), CharacterCreation (`src/components/CharacterCreation.tsx`), Feedback Banner (`src/App.tsx`):** All close buttons, routine actions, archive/save/import controls, and dismissal controls upgraded to `>= 44px`.

---

## 5. Prison Interface Mobile Improvements

- **Portrait-Legible Architectural Schematic (`src/components/PrisonScreen.tsx`):**
  - On mobile portrait screens (`sm:hidden`), replaced the compressed horizontal `680 x 180` SVG diagram (where labels shrank below legible mobile sizes) with a dedicated 2-column architectural blueprint card grid (`data-testid="prison-mobile-schematic"`).
  - Preserves all 7 Cook County Penitentiary rooms (`Cellblock B`, `Mess Hall`, `Exercise Yard`, `Law Library`, `Workshop`, `Visiting Room`, `Solitary`), uses legible `12px` typography, highlights the player's current room (`HERE` badge + burgundy/brass border), and lets players tap playable wings directly to run the exact existing prison actions.
  - Preserves the horizontal illustrated SVG blueprint on wider tablets/desktops (`hidden sm:block`) with readable `11px` labels and identical prison mechanics.

---

## 6. Header, Feedback & Copy Improvements

- **Top Header Stress-Testing (`src/components/TopHeader.tsx`):**
  - Structured the brass status strip to wrap cleanly on narrow `360px` viewports so long titles (`Caporegime · Moretti`, `INMATE · COOK COUNTY`), large cash balances, and `Day N · HH:MM` timestamps never truncate into unreadable fragments or force horizontal overflow.
- **Multi-Line Feedback Banner (`src/App.tsx`):**
  - Replaced single-line `truncate` feedback toasts with `data-testid="feedback-banner"` using `whitespace-normal break-words leading-snug` and a dedicated `44 x 44px` Dismiss (`×`) button so detailed economic explanations (e.g., trade previews, storage limits, debt arrears, contract payouts) remain completely readable on narrow screens.
- **Mobile-Appropriate Copy (`src/components/TitleScreen.tsx`):**
  - Displays `Tap Properties & Dossiers to Act · Pinch Map to Zoom` on mobile (`sm:hidden`) while preserving desktop shortcut copy (`hidden sm:inline`).

---

## 7. Test & Browser Verification Results

### Automated Unit & Simulation Suite
Command: `npx --yes tsx --test src/core/simulation.test.ts src/core/mapMath.test.ts`
- **Existing Simulation Suite (`src/core/simulation.test.ts`):** **61 / 61 PASS** (unmodified — zero economic or persistence regressions).
- **New Map Coordinate & Gesture Suite (`src/core/mapMath.test.ts`):** **7 / 7 PASS** covering:
  1. Screen <-> SVG <-> Map round-trip conversion accuracy across `360x800`, `390x844`, `412x915`, `430x932`, and `1280x800`.
  2. 1:1 viewport-scaled one-finger pan deltas.
  3. Focal-point stationarity during point-centered zoom.
  4. Two-finger pinch-to-zoom scale + midpoint translation.
  5. Zoom bounds (`0.8..3.2`) and edge-district pan clamping & recovery.
  6. Zoom-adaptive touch hitbox radius scaling (`>= 44px` effective target).
  7. Overlapping marker proximity sorting & disambiguation.
- **Total Automated Tests:** **68 / 68 PASS (`0` failures)**.

### TypeScript & Production Build Verification
- `tsc --noEmit` (`lint_applet`): **PASS** (0 errors).
- `npm run build` (`compile_applet` / Vite production bundle): **PASS** (0 errors).

### Multi-Viewport Headless Chromium Verification (`playwright-cli --browser=chromium`)
All 4 target portrait phone viewports plus desktop were tested live against the running production app (`http://localhost:3000`) with real pointer-event touch panning, real two-pointer pinch-to-zoom gestures, desktop mouse-wheel zoom, navigation across all 4 main tabs, dossier opening/trading/dismissal, modal inspection, reload save persistence, and an isolated Cook County Penitentiary state check:

| Viewport | Horizontal Overflow (`City/Ledger/People/Life`) | Bottom Nav Accessible | Min Primary Control Height | 1-Finger Touch Pan | 2-Finger Pinch Zoom Ratio | Console / Page Errors |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `360 x 800` | `false / false / false / false` | `true` | `44px` | `true` | `2.0x` | `0` |
| `390 x 844` | `false / false / false / false` | `true` | `44px` | `true` | `2.0x` | `0` |
| `412 x 915` | `false / false / false / false` | `true` | `44px` | `true` | `2.0x` | `0` |
| `430 x 932` | `false / false / false / false` | `true` | `44px` | `true` | `2.0x` | `0` |
| `1280 x 800` | `false / false / false / false` | `true` | `44px` | `true` (Desktop wheel: `1.05x -> 1.23x`) | `2.0x` | `0` |

**Interactive E2E Flows Verified & Visually Inspected via Screenshots:**
- `360 x 800`: Title Screen mobile copy -> Character Creation -> Chicago Map 1-finger touch pan & accidental tap suppression -> 2-finger pinch zoom (`1.05x -> 2.3x`) & 2->1 finger transition without camera jump -> Search `West Loop Depot` -> mobile Dossier bottom sheet above `BottomNav` with zero overlap -> Confirm trade -> multi-line wrapping Feedback Banner (`44x44` dismiss) + live stock decrement -> Map overlays (`Territory`, `Police`, `Business`) -> all 4 Ledger sub-tabs -> People & Negotiation Desk -> Life screen -> Newspaper/Inbox/Settings modals -> page reload save/load persistence -> isolated Prison mobile schematic showing all 7 legible rooms.
- `430 x 932`: Map + toggled `Key` legend overlay and header spacing.
- `1280 x 800`: Desktop City Atlas + side-by-side Property Dossier folio + mouse-wheel focal zoom.

### Defects Caught & Fixed During Browser Verification
1. **Search Results Drawer Covering Zoom Controls:** Initially kept open whenever `searchQuery` remained non-empty after selecting a property; fixed so selecting a property or pressing `×` immediately closes `showResultsList`.
2. **Synchronous Multi-Touch Camera Ref Staleness:** Rapid back-to-back pointer frames read stale React state before commit; fixed via synchronous `commitCamera()` ref updates before `setCamera()`.

---

## 8. Remaining Known Mobile Limitations & Readiness for Alpha 0.1.5

### Honest Verification Boundary
- All viewport, touch-pan, pinch-zoom, and layout verifications were executed in **headless Chromium via Playwright** at `360x800`, `390x844`, `412x915`, `430x932`, and `1280x800`.
- Physical Android/iOS handset hardware behaviors—specifically live OS virtual keyboard resize timing, hardware cutout `env(safe-area-inset-*)` values on physical notched displays, and Capacitor WebView APK packaging—were implemented defensively (`100dvh`, `env(safe-area-inset-*)`, `scroll-margin-bottom`, `touch-none` scoped to SVG) but have not yet been tested on physical mobile hardware or inside an Android WebView APK.
- Compact secondary map overlay badges (`Key` and quick-jump depot link in the bottom-left corner of the map canvas) use `min-h-[36px]` intentionally so they do not obscure street map territory on `360px` screens; all primary navigation, map controls, dossier, modal, and gameplay actions meet `>= 44px`.

### Readiness for Alpha 0.1.5
- Economic engine, `Save Schema v3`, all 61 baseline simulation tests, and 7 new map math unit tests pass cleanly with `$0.00` reconciliation and zero console/runtime errors across all five viewports.
- **MADE Alpha 0.1.4** is ready to proceed to Alpha 0.1.5.
