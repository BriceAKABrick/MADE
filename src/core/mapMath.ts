/**
 * Pure SVG Atlas Camera, Coordinate Conversion, Gesture & Marker Disambiguation Math
 * For MADE's 1000x1000 Chicago 1986 SVG Atlas (preserveAspectRatio="xMidYMid meet").
 * Zero DOM dependencies so all gesture math is deterministically unit-tested.
 */

export interface MapPoint {
  x: number;
  y: number;
}

export interface ViewportRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface MapCamera {
  pan: MapPoint;
  zoom: number;
}

export interface SvgViewportMetrics {
  /** Rendered CSS pixels per 1 SVG viewBox unit */
  scale: number;
  /** Horizontal letterbox offset in CSS pixels from rect.left */
  offsetX: number;
  /** Vertical letterbox offset in CSS pixels from rect.top */
  offsetY: number;
}

export interface PositionedProperty {
  id: string;
  name: string;
  mapX: number;
  mapY: number;
}

export const MAP_VIEWBOX_SIZE = 1000;
export const MAP_MIN_ZOOM = 0.8;
export const MAP_MAX_ZOOM = 3.2;

/** Bounds of Chicago's active map center so every neighborhood can be centered yet the city can never be lost off-screen. */
export const MAP_CENTER_BOUNDS = {
  minX: 110,
  maxX: 920,
  minY: 80,
  maxY: 920,
} as const;

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Number(clamp(zoom, MAP_MIN_ZOOM, MAP_MAX_ZOOM).toFixed(4));
}

/**
 * Computes exact SVG preserveAspectRatio="xMidYMid meet" metrics for a container rect.
 */
export function getSvgViewportMetrics(
  rect: Pick<ViewportRect, 'width' | 'height'>,
  viewBoxSize = MAP_VIEWBOX_SIZE
): SvgViewportMetrics {
  const safeW = Math.max(1, rect.width);
  const safeH = Math.max(1, rect.height);
  const scale = Math.min(safeW / viewBoxSize, safeH / viewBoxSize);
  const renderedSize = viewBoxSize * scale;
  return {
    scale,
    offsetX: (safeW - renderedSize) / 2,
    offsetY: (safeH - renderedSize) / 2,
  };
}

/**
 * Converts browser client coordinates (e.g. PointerEvent.clientX/Y) into SVG viewBox coordinates.
 */
export function clientToSvgPoint(
  clientX: number,
  clientY: number,
  rect: ViewportRect,
  viewBoxSize = MAP_VIEWBOX_SIZE
): MapPoint {
  const { scale, offsetX, offsetY } = getSvgViewportMetrics(rect, viewBoxSize);
  return {
    x: (clientX - rect.left - offsetX) / scale,
    y: (clientY - rect.top - offsetY) / scale,
  };
}

/**
 * Converts an SVG viewBox point to world map coordinates under transform `translate(pan.x pan.y) scale(zoom)`.
 */
export function svgToMapPoint(svgPt: MapPoint, pan: MapPoint, zoom: number): MapPoint {
  const safeZoom = Math.max(0.1, zoom);
  return {
    x: (svgPt.x - pan.x) / safeZoom,
    y: (svgPt.y - pan.y) / safeZoom,
  };
}

/**
 * Converts world map coordinates back to SVG viewBox coordinates.
 */
export function mapToSvgPoint(mapPt: MapPoint, pan: MapPoint, zoom: number): MapPoint {
  return {
    x: pan.x + mapPt.x * zoom,
    y: pan.y + mapPt.y * zoom,
  };
}

/**
 * Clamps pan so the viewport's map center stays within Chicago's navigable bounds.
 * Guarantees every neighborhood (including edge districts) can be centered at any zoom
 * while preventing the user from ever losing the map off-screen.
 */
export function clampPan(
  pan: MapPoint,
  zoom: number,
  viewBoxSize = MAP_VIEWBOX_SIZE
): MapPoint {
  const safeZoom = clampZoom(zoom);
  const half = viewBoxSize / 2;
  const centerMapX = (half - pan.x) / safeZoom;
  const centerMapY = (half - pan.y) / safeZoom;
  const clampedCenterX = clamp(centerMapX, MAP_CENTER_BOUNDS.minX, MAP_CENTER_BOUNDS.maxX);
  const clampedCenterY = clamp(centerMapY, MAP_CENTER_BOUNDS.minY, MAP_CENTER_BOUNDS.maxY);
  return {
    x: half - clampedCenterX * safeZoom,
    y: half - clampedCenterY * safeZoom,
  };
}

/**
 * Computes exact pan offset to place a map point (mapX, mapY) at the center of the SVG canvas.
 */
export function centerMapOnPoint(
  mapX: number,
  mapY: number,
  zoom: number,
  viewBoxSize = MAP_VIEWBOX_SIZE
): MapCamera {
  const clampedZoom = clampZoom(zoom);
  const half = viewBoxSize / 2;
  const rawPan = {
    x: half - mapX * clampedZoom,
    y: half - mapY * clampedZoom,
  };
  return {
    zoom: clampedZoom,
    pan: clampPan(rawPan, clampedZoom, viewBoxSize),
  };
}

/**
 * Default Chicago overview camera framing all 12 districts cleanly.
 */
export function getDefaultMapCamera(): MapCamera {
  return centerMapOnPoint(500, 495, 1.05);
}

/**
 * Applies a 1-finger or mouse-drag delta in client CSS pixels accurately into SVG viewBox units.
 */
export function applyPanDelta(
  startPan: MapPoint,
  deltaClientX: number,
  deltaClientY: number,
  rect: Pick<ViewportRect, 'width' | 'height'>,
  zoom: number,
  viewBoxSize = MAP_VIEWBOX_SIZE
): MapPoint {
  const { scale } = getSvgViewportMetrics(rect, viewBoxSize);
  const rawPan = {
    x: startPan.x + deltaClientX / scale,
    y: startPan.y + deltaClientY / scale,
  };
  return clampPan(rawPan, zoom, viewBoxSize);
}

/**
 * Zooms to `targetZoom` while keeping the map point under `(clientX, clientY)` anchored on screen.
 */
export function applyZoomAtClientPoint(
  current: MapCamera,
  targetZoom: number,
  clientX: number,
  clientY: number,
  rect: ViewportRect,
  viewBoxSize = MAP_VIEWBOX_SIZE
): MapCamera {
  const nextZoom = clampZoom(targetZoom);
  const focalSvg = clientToSvgPoint(clientX, clientY, rect, viewBoxSize);
  const anchorMap = svgToMapPoint(focalSvg, current.pan, current.zoom);
  const rawPan = {
    x: focalSvg.x - anchorMap.x * nextZoom,
    y: focalSvg.y - anchorMap.y * nextZoom,
  };
  return {
    zoom: nextZoom,
    pan: clampPan(rawPan, nextZoom, viewBoxSize),
  };
}

/**
 * Zooms to `targetZoom` centered around the viewport center `(500, 500)` (for +/- buttons).
 */
export function applyZoomAtCenter(
  current: MapCamera,
  targetZoom: number,
  viewBoxSize = MAP_VIEWBOX_SIZE
): MapCamera {
  const nextZoom = clampZoom(targetZoom);
  const half = viewBoxSize / 2;
  const centerMap = svgToMapPoint({ x: half, y: half }, current.pan, current.zoom);
  const rawPan = {
    x: half - centerMap.x * nextZoom,
    y: half - centerMap.y * nextZoom,
  };
  return {
    zoom: nextZoom,
    pan: clampPan(rawPan, nextZoom, viewBoxSize),
  };
}

/**
 * Computes distance and midpoint between two client pointer coordinates.
 */
export function getTwoPointerMetrics(a: MapPoint, b: MapPoint): {
  distance: number;
  midpoint: MapPoint;
} {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return {
    distance: Math.hypot(dx, dy),
    midpoint: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
  };
}

/**
 * True two-finger pinch-to-zoom + midpoint pan transform.
 * Anchors the map point that started under `startMidpoint` to `currentMidpoint` as distance scales.
 */
export function applyPinchTransform(
  startCamera: MapCamera,
  startMidpointClient: MapPoint,
  startDistance: number,
  currentMidpointClient: MapPoint,
  currentDistance: number,
  rect: ViewportRect,
  viewBoxSize = MAP_VIEWBOX_SIZE
): MapCamera {
  const safeStartDist = Math.max(8, startDistance);
  const safeCurDist = Math.max(8, currentDistance);
  const ratio = safeCurDist / safeStartDist;
  const nextZoom = clampZoom(startCamera.zoom * ratio);

  const startMidSvg = clientToSvgPoint(
    startMidpointClient.x,
    startMidpointClient.y,
    rect,
    viewBoxSize
  );
  const anchorMap = svgToMapPoint(startMidSvg, startCamera.pan, startCamera.zoom);
  const currentMidSvg = clientToSvgPoint(
    currentMidpointClient.x,
    currentMidpointClient.y,
    rect,
    viewBoxSize
  );

  const rawPan = {
    x: currentMidSvg.x - anchorMap.x * nextZoom,
    y: currentMidSvg.y - anchorMap.y * nextZoom,
  };

  return {
    zoom: nextZoom,
    pan: clampPan(rawPan, nextZoom, viewBoxSize),
  };
}

/**
 * Computes the invisible SVG touch hit radius (in map-local units) needed so a marker
 * meets at least `minCssDiameterPx` (default 44px) on screen at any viewport/zoom.
 */
export function computeMarkerHitRadiusMapUnits(
  zoom: number,
  rect: Pick<ViewportRect, 'width' | 'height'>,
  minCssDiameterPx = 44,
  viewBoxSize = MAP_VIEWBOX_SIZE
): number {
  const { scale } = getSvgViewportMetrics(rect, viewBoxSize);
  const cssPxPerMapUnit = Math.max(0.05, scale * Math.max(0.2, zoom));
  const rawRadius = minCssDiameterPx / 2 / cssPxPerMapUnit;
  return clamp(rawRadius, 14, 46);
}

/**
 * Computes a gentle visual scale multiplier for marker shapes so pins stay readable
 * on small phones without bloating excessively at high zoom.
 */
export function computeMarkerVisualScale(zoom: number): number {
  const safeZoom = clampZoom(zoom);
  return clamp(1 / Math.pow(safeZoom, 0.42), 0.62, 1.12);
}

/**
 * Finds properties within a CSS-pixel touch proximity of a tapped property or map point,
 * ordered by closest distance first, to support clean overlap disambiguation on phones.
 */
export function findNearbyPropertiesForTap<T extends PositionedProperty>(
  properties: T[],
  tapMapX: number,
  tapMapY: number,
  zoom: number,
  rect: Pick<ViewportRect, 'width' | 'height'>,
  thresholdCssPx = 28,
  viewBoxSize = MAP_VIEWBOX_SIZE
): T[] {
  const { scale } = getSvgViewportMetrics(rect, viewBoxSize);
  const cssPxPerMapUnit = Math.max(0.05, scale * Math.max(0.2, zoom));
  const maxMapDist = clamp(thresholdCssPx / cssPxPerMapUnit, 14, 58);

  const candidates: Array<{ prop: T; dist: number }> = [];
  for (const prop of properties) {
    const dist = Math.hypot(prop.mapX - tapMapX, prop.mapY - tapMapY);
    if (dist <= maxMapDist) {
      candidates.push({ prop, dist });
    }
  }

  candidates.sort((a, b) => a.dist - b.dist || a.prop.name.localeCompare(b.prop.name));
  return candidates.map((c) => c.prop);
}
