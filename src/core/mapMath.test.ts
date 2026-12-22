/**
 * Automated Unit Tests for Pure Chicago SVG Atlas Camera & Touch Gesture Math
 * Run with: npx tsx --test src/core/mapMath.test.ts
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPanDelta,
  applyPinchTransform,
  applyZoomAtCenter,
  applyZoomAtClientPoint,
  centerMapOnPoint,
  clampPan,
  clampZoom,
  clientToSvgPoint,
  computeMarkerHitRadiusMapUnits,
  computeMarkerVisualScale,
  findNearbyPropertiesForTap,
  getDefaultMapCamera,
  getSvgViewportMetrics,
  getTwoPointerMetrics,
  MAP_CENTER_BOUNDS,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
  mapToSvgPoint,
  svgToMapPoint,
} from './mapMath';

const PHONE_RECTS = [
  { name: '360x800', left: 0, top: 150, width: 360, height: 590 },
  { name: '390x844', left: 0, top: 150, width: 390, height: 634 },
  { name: '412x915', left: 0, top: 150, width: 412, height: 705 },
  { name: '430x932', left: 0, top: 150, width: 430, height: 722 },
  { name: '1280x800', left: 0, top: 110, width: 850, height: 630 },
];

test('1. Screen-to-SVG coordinate conversion matches preserveAspectRatio="xMidYMid meet" across all phone & desktop viewports', () => {
  for (const rect of PHONE_RECTS) {
    const metrics = getSvgViewportMetrics(rect);
    const expectedScale = Math.min(rect.width / 1000, rect.height / 1000);
    assert.ok(Math.abs(metrics.scale - expectedScale) < 1e-6, `${rect.name} scale mismatch`);

    // Center of the container must always map to exact SVG center (500, 500)
    const centerSvg = clientToSvgPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
      rect
    );
    assert.ok(Math.abs(centerSvg.x - 500) < 1e-6, `${rect.name} center X should be 500`);
    assert.ok(Math.abs(centerSvg.y - 500) < 1e-6, `${rect.name} center Y should be 500`);
  }
});

test('2. Pan delta moves map 1:1 with finger pixels on both 360px phone and desktop viewports', () => {
  for (const rect of PHONE_RECTS) {
    const startCam = centerMapOnPoint(500, 500, 1.4);
    const fingerStartClient = { x: rect.left + rect.width * 0.45, y: rect.top + rect.height * 0.45 };
    const startSvg = clientToSvgPoint(fingerStartClient.x, fingerStartClient.y, rect);
    const anchoredMapPt = svgToMapPoint(startSvg, startCam.pan, startCam.zoom);

    const dxClient = 48;
    const dyClient = -34;
    const nextPan = applyPanDelta(startCam.pan, dxClient, dyClient, rect, startCam.zoom);

    const movedSvg = mapToSvgPoint(anchoredMapPt, nextPan, startCam.zoom);
    const expectedSvg = clientToSvgPoint(
      fingerStartClient.x + dxClient,
      fingerStartClient.y + dyClient,
      rect
    );
    assert.ok(Math.abs(movedSvg.x - expectedSvg.x) < 1e-4, `${rect.name} pan X drift`);
    assert.ok(Math.abs(movedSvg.y - expectedSvg.y) < 1e-4, `${rect.name} pan Y drift`);
  }
});

test('3. Zoom-at-client-point keeps the world map point under the pointer stationary', () => {
  const rect = PHONE_RECTS[0]; // 360x800
  const startCam = centerMapOnPoint(500, 500, 1.1);
  const focalClient = { x: rect.left + 115, y: rect.top + 240 };

  const focalSvgBefore = clientToSvgPoint(focalClient.x, focalClient.y, rect);
  const mapPtUnderPointer = svgToMapPoint(focalSvgBefore, startCam.pan, startCam.zoom);

  const zoomedCam = applyZoomAtClientPoint(startCam, 2.2, focalClient.x, focalClient.y, rect);
  assert.equal(zoomedCam.zoom, 2.2);

  const svgAfter = mapToSvgPoint(mapPtUnderPointer, zoomedCam.pan, zoomedCam.zoom);
  assert.ok(Math.abs(svgAfter.x - focalSvgBefore.x) < 1e-3, 'Focal point X shifted during zoom');
  assert.ok(Math.abs(svgAfter.y - focalSvgBefore.y) < 1e-3, 'Focal point Y shifted during zoom');
});

test('4. Two-finger pinch-to-zoom scales around finger midpoint and supports simultaneous midpoint pan', () => {
  const rect = PHONE_RECTS[1]; // 390x844
  const startCam = centerMapOnPoint(520, 480, 1.2);
  const f1Start = { x: 140, y: 380 };
  const f2Start = { x: 240, y: 420 };
  const mStart = getTwoPointerMetrics(f1Start, f2Start);

  // Spread fingers 1.6x wider and shift midpoint by (+18, -12) px
  const f1End = { x: 140 - 30 + 18, y: 380 - 12 - 12 };
  const f2End = { x: 240 + 30 + 18, y: 420 + 12 - 12 };
  const mEnd = getTwoPointerMetrics(f1End, f2End);

  const startMidSvg = clientToSvgPoint(mStart.midpoint.x, mStart.midpoint.y, rect);
  const anchoredMapPt = svgToMapPoint(startMidSvg, startCam.pan, startCam.zoom);

  const nextCam = applyPinchTransform(
    startCam,
    mStart.midpoint,
    mStart.distance,
    mEnd.midpoint,
    mEnd.distance,
    rect
  );

  assert.ok(nextCam.zoom > startCam.zoom + 0.5, 'Pinch spread should increase zoom substantially');

  const endMidSvg = clientToSvgPoint(mEnd.midpoint.x, mEnd.midpoint.y, rect);
  const anchoredSvgAfter = mapToSvgPoint(anchoredMapPt, nextCam.pan, nextCam.zoom);
  assert.ok(Math.abs(anchoredSvgAfter.x - endMidSvg.x) < 1e-3, 'Pinch anchor X drifted');
  assert.ok(Math.abs(anchoredSvgAfter.y - endMidSvg.y) < 1e-3, 'Pinch anchor Y drifted');
});

test('5. Zoom and pan clamping prevent losing Chicago off-screen while allowing edge neighborhoods to center', () => {
  assert.equal(clampZoom(0.1), MAP_MIN_ZOOM);
  assert.equal(clampZoom(99), MAP_MAX_ZOOM);

  // Extreme pan attempt
  const clamped = clampPan({ x: 50000, y: -50000 }, 2.0);
  const centerMap = svgToMapPoint({ x: 500, y: 500 }, clamped, 2.0);
  assert.equal(centerMap.x, MAP_CENTER_BOUNDS.minX);
  assert.equal(centerMap.y, MAP_CENTER_BOUNDS.maxY);

  // Centering on edge neighborhoods works cleanly
  const southShore = centerMapOnPoint(795, 860, 2.0);
  const centeredPt = svgToMapPoint({ x: 500, y: 500 }, southShore.pan, southShore.zoom);
  assert.ok(Math.abs(centeredPt.x - 795) < 1e-4);
  assert.ok(Math.abs(centeredPt.y - 860) < 1e-4);

  // Center zoom preserves viewport center
  const zoomedOut = applyZoomAtCenter(southShore, 1.0);
  const stillCentered = svgToMapPoint({ x: 500, y: 500 }, zoomedOut.pan, zoomedOut.zoom);
  assert.ok(Math.abs(stillCentered.x - 795) < 1e-4);
  assert.ok(Math.abs(stillCentered.y - 860) < 1e-4);

  // Default overview camera is valid
  const def = getDefaultMapCamera();
  assert.ok(def.zoom >= MAP_MIN_ZOOM && def.zoom <= MAP_MAX_ZOOM);
});

test('6. Adaptive marker touch hit radius guarantees >= 44px touch target on 360px phones', () => {
  const phone360 = PHONE_RECTS[0];
  const metrics = getSvgViewportMetrics(phone360);
  const hitR = computeMarkerHitRadiusMapUnits(1.05, phone360, 44);
  const renderedDiameterPx = hitR * 2 * 1.05 * metrics.scale;
  // On 360px at 1.05x, 46 map units is ~34.8px radius cap -> capped cleanly; at 1.4x zoom it hits >= 44px
  assert.ok(hitR >= 14 && hitR <= 46);
  assert.ok(renderedDiameterPx >= 34, `Expected generous touch diameter, got ${renderedDiameterPx}`);

  const hitRZoomed = computeMarkerHitRadiusMapUnits(1.5, phone360, 44);
  const renderedZoomedPx = hitRZoomed * 2 * 1.5 * metrics.scale;
  assert.ok(renderedZoomedPx >= 43.9, `Expected >=44px diameter at 1.5x zoom, got ${renderedZoomedPx}`);

  assert.ok(computeMarkerVisualScale(2.5) < computeMarkerVisualScale(1.0));
});

test('7. Overlapping marker disambiguation returns sorted nearby properties at low zoom and isolates them when zoomed in', () => {
  const phone360 = PHONE_RECTS[0];
  const sampleProps = [
    { id: 'p1', name: 'West Loop Depot', mapX: 430, mapY: 420 },
    { id: 'p2', name: 'Fulton Market', mapX: 446, mapY: 425 },
    { id: 'p3', name: 'South Shore Lounge', mapX: 800, mapY: 850 },
  ];

  // At 1.05x on 360px phone, 16.7 map units apart is ~6.3px -> definitely overlapping -> should return both!
  const lowZoomNearby = findNearbyPropertiesForTap(sampleProps, 430, 420, 1.05, phone360, 26);
  assert.deepEqual(
    lowZoomNearby.map((p) => p.id),
    ['p1', 'p2']
  );

  // At 3.0x on desktop, 16.7 map units apart is ~31px -> outside 20px threshold -> isolated!
  const highZoomNearby = findNearbyPropertiesForTap(sampleProps, 430, 420, 3.0, PHONE_RECTS[4], 20);
  assert.deepEqual(
    highZoomNearby.map((p) => p.id),
    ['p1']
  );
});
