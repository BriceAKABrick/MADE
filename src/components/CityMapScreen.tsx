import {findDistrict} from "./DistrictDirectory";
/**
 * Main Screen — CITY (Interactive 1986 Chicago Vintage Street Atlas)
 * Accurate screen-to-SVG coordinate conversion, smooth 1-finger pan, true 2-finger pinch-to-zoom,
 * mobile double-tap zoom, desktop wheel zoom at cursor, adaptive >=44px touch marker hitboxes,
 * overlapping marker disambiguation, accessible property search list, and dynamic bottom sheet dossier.
 */

import {WestLoop} from './WestLoop';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Compass,
  Info,
  List,
  Minus,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Store,
  X,
} from 'lucide-react';
import {
  applyPanDelta,
  applyPinchTransform,
  applyZoomAtCenter,
  applyZoomAtClientPoint,
  centerMapOnPoint,
  computeMarkerHitRadiusMapUnits,
  computeMarkerVisualScale,
  findNearbyPropertiesForTap,
  getDefaultMapCamera,
  getTwoPointerMetrics,
  type MapCamera,
  type MapPoint,
} from '../core/mapMath';
import {
  buildPurchaseForecast,
  formatCents,
  getPlayerStorageSummary,
  getTradeHandlingMinutes,
  getUpcomingObligations,
} from '../core/money';
import type { NeighborhoodId, Property, WorldState } from '../core/types';
import { VintagePropertyPhoto } from './VintageArt';

interface CityMapScreenProps {
  world: WorldState;
  selectedPropertyId: string | null;
  onSelectProperty: (propertyId: string | null) => void;
  onExecuteOfferDirect: (propertyId: string, quantity: number) => void;
  onNegotiatePropertyOffer: (propertyId: string, quantity: number) => void;
  onApplyForJob: (propertyId: string) => void;
  onWorkShift: () => void;
  onPurchaseProperty: (propertyId: string) => void;
  onRestAtHome: () => void;
  onAdvanceTimeHours: (hours: number) => void;
  onOpenNpcDossier: (npcId: string) => void;
}

type OverlayMode = 'territories' | 'offers' | 'police';

interface DragSession {
  startClient: MapPoint;
  startCamera: MapCamera;
  movedDistance: number;
  originPinId: string | null;
  originHoodId: NeighborhoodId | null;
}

interface PinchSession {
  startCamera: MapCamera;
  startMidpoint: MapPoint;
  startDistance: number;
}

function getPropertyMarkerMeta(prop: Property, world: WorldState, isSelected: boolean) {
  const isHome = prop.id === world.player.residencePropertyId;
  const isOwned = prop.ownerId === 'player';
  const hasOffer = Boolean(prop.activeOffer);
  const hasJob = Boolean(prop.jobOpening);
  const isOfficial =
    prop.category === 'precinct' ||
    prop.category === 'courthouse' ||
    prop.category === 'prison';

  if (isSelected) {
    return {
      fill: '#EAD29E',
      stroke: '#160D0A',
      textFill: '#160D0A',
      glyph: isHome
        ? 'H'
        : isOwned
          ? '$'
          : prop.category === 'precinct'
            ? 'P'
            : prop.category === 'courthouse'
              ? 'C'
              : prop.category === 'prison'
                ? 'X'
                : hasOffer
                  ? '!'
                  : prop.forSale
                    ? 'S'
                    : hasJob
                      ? 'W'
                      : '·',
      badgeLabel: isHome
        ? 'Residence'
        : isOwned
          ? 'Owned'
          : hasOffer
            ? 'Active Offer'
            : prop.forSale
              ? 'For Sale'
              : hasJob
                ? 'Hiring'
                : isOfficial
                  ? 'Civic'
                  : 'Landmark',
      radius: 13.5,
      dashed: false,
    };
  }

  if (isHome) {
    return {
      fill: '#B99254',
      stroke: '#160D0A',
      textFill: '#160D0A',
      glyph: 'H',
      badgeLabel: 'Residence',
      radius: 12,
      dashed: false,
    };
  }
  if (isOwned) {
    return {
      fill: '#414B2A',
      stroke: '#E7D2AB',
      textFill: '#F2E3C5',
      glyph: '$',
      badgeLabel: 'Owned',
      radius: 12,
      dashed: false,
    };
  }
  if (isOfficial) {
    return {
      fill: '#34505B',
      stroke: '#E7D2AB',
      textFill: '#F2E3C5',
      glyph:
        prop.category === 'precinct'
          ? 'P'
          : prop.category === 'courthouse'
            ? 'C'
            : 'X',
      badgeLabel: 'Civic',
      radius: 11,
      dashed: false,
    };
  }
  if (hasOffer) {
    return {
      fill: '#651D20',
      stroke: '#EAD29E',
      textFill: '#F2E3C5',
      glyph: '!',
      badgeLabel: 'Offer',
      radius: 11.5,
      dashed: false,
    };
  }
  if (prop.forSale) {
    return {
      fill: '#5E3D22',
      stroke: '#D2B47A',
      textFill: '#F2E3C5',
      glyph: 'S',
      badgeLabel: 'For Sale',
      radius: 10.5,
      dashed: true,
    };
  }
  if (hasJob) {
    return {
      fill: '#463324',
      stroke: '#D2B47A',
      textFill: '#F2E3C5',
      glyph: 'W',
      badgeLabel: 'Hiring',
      radius: 10.5,
      dashed: false,
    };
  }
  return {
    fill: '#3B2820',
    stroke: '#E7D2AB',
    textFill: '#F2E3C5',
    glyph: '·',
    badgeLabel: 'Site',
    radius: 9.5,
    dashed: false,
  };
}

export function CityMapScreen({
  world,
  selectedPropertyId,
  onSelectProperty,
  onExecuteOfferDirect,
  onNegotiatePropertyOffer,
  onApplyForJob,
  onWorkShift,
  onPurchaseProperty,
  onRestAtHome,
  onAdvanceTimeHours,
  onOpenNpcDossier,
}: CityMapScreenProps) {
  const [street,setStreet]=useState(()=>!selectedPropertyId || !!findDistrict(selectedPropertyId));
  const [sheet,setSheet]=useState<'closed'|'review'|'property'>('closed');
  // Interactive pan/zoom viewport state in 1000x1000 SVG coordinate space
  const [camera, setCamera] = useState<MapCamera>(() => getDefaultMapCamera());
  const cameraRef = useRef<MapCamera>(camera);
  cameraRef.current = camera;

  const commitCamera = (next: MapCamera) => {
    cameraRef.current = next;
    setCamera(next);
  };

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [svgSize, setSvgSize] = useState({ width: 390, height: 520 });
  const [isDragging, setIsDragging] = useState(false);

  // Multi-pointer gesture refs (supports smooth 1-finger pan, 2-finger pinch, 2->1 transitions, double-tap)
  const activePointersRef = useRef<Map<number, MapPoint>>(new Map());
  const dragSessionRef = useRef<DragSession | null>(null);
  const pinchSessionRef = useRef<PinchSession | null>(null);
  const suppressTapRef = useRef(false);
  const lastBgTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const lastHandledPinPointerUpAtRef = useRef(0);

  const [overlay, setOverlay] = useState<OverlayMode>('territories');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'offers' | 'jobs' | 'for_sale'>('all');
  const [showResultsList, setShowResultsList] = useState(false);
  const [showLegend, setShowLegend] = useState(false);
  const [clusterCandidates, setClusterCandidates] = useState<Property[] | null>(null);
  const [reviewingOfferQty, setReviewingOfferQty] = useState<number | null>(null);
  const [selectedHoodId, setSelectedHoodId] = useState<NeighborhoodId | null>(null);

  const selectedProperty: Property | null = selectedPropertyId
    ? world.properties[selectedPropertyId] ?? null
    : null;

  // Measure SVG container so touch hit targets & coordinate math stay accurate across orientations & resize
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSvgSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateSize);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [street]);

  // Keep reviewingOfferQty strictly synchronized with live offer validity & available stock
  const activeOfferId = selectedProperty?.activeOffer?.id ?? null;
  const activeOfferVersion = selectedProperty?.activeOffer?.offerVersion ?? 0;
  const activeOfferQtyAvail = selectedProperty?.activeOffer?.quantityAvailable ?? 0;

  useEffect(() => {
    if (!activeOfferId || activeOfferQtyAvail <= 0) {
      setReviewingOfferQty(null);
      return;
    }
    setReviewingOfferQty((prev) => {
      if (prev === null) return null;
      return Math.max(1, Math.min(activeOfferQtyAvail, prev));
    });
  }, [selectedPropertyId, activeOfferId, activeOfferVersion, activeOfferQtyAvail]);

  const storage = getPlayerStorageSummary(world);
  const obligations = getUpcomingObligations(world);

  const visibleProperties = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return Object.values(world.properties).filter((prop) => {
      if (q) {
        const hoodName = world.neighborhoods[prop.neighborhoodId]?.name.toLowerCase() ?? '';
        const match =
          prop.name.toLowerCase().includes(q) ||
          prop.address.toLowerCase().includes(q) ||
          hoodName.includes(q);
        if (!match) return false;
      }
      if (categoryFilter === 'offers') return Boolean(prop.activeOffer);
      if (categoryFilter === 'jobs') return Boolean(prop.jobOpening);
      if (categoryFilter === 'for_sale') return prop.forSale;
      return true;
    });
  }, [world.properties, world.neighborhoods, searchQuery, categoryFilter]);

  const positionedVisibleProperties = useMemo(
    () =>
      visibleProperties.map((p) => ({
        id: p.id,
        name: p.name,
        mapX: p.x,
        mapY: p.y,
        property: p,
      })),
    [visibleProperties]
  );

  const hitRadiusMapUnits = useMemo(
    () => computeMarkerHitRadiusMapUnits(camera.zoom, svgSize, 44),
    [camera.zoom, svgSize]
  );

  const markerVisualScale = useMemo(
    () => computeMarkerVisualScale(camera.zoom),
    [camera.zoom]
  );

  const getSvgRect = () => {
    if (svgRef.current) {
      const r = svgRef.current.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      }
    }
    return { left: 0, top: 0, width: svgSize.width, height: svgSize.height };
  };

  const openProperty = (prop: Property, shouldCenter = false) => {
    setReviewingOfferQty(null);
    setClusterCandidates(null);
    setShowResultsList(false);
    setSelectedHoodId(prop.neighborhoodId);
    if (shouldCenter) {
      const nextZoom = Math.max(cameraRef.current.zoom, 1.55);
      commitCamera(centerMapOnPoint(prop.x, prop.y, nextZoom));
    }
    onSelectProperty(prop.id);
  };

  const handleMarkerActivation = (prop: Property) => {
    const rect = getSvgRect();
    const nearby = findNearbyPropertiesForTap(
      positionedVisibleProperties,
      prop.x,
      prop.y,
      cameraRef.current.zoom,
      rect,
      26
    );
    // If multiple pins overlap tightly at the current zoom on touch/small viewports, offer disambiguation
    if (nearby.length > 1 && cameraRef.current.zoom < 2.25) {
      setClusterCandidates(nearby.map((n) => n.property));
      setSelectedHoodId(prop.neighborhoodId);
      return;
    }
    openProperty(prop);
  };

  const handleZoomBy = (delta: number) => {
    commitCamera(applyZoomAtCenter(cameraRef.current, cameraRef.current.zoom + delta));
  };

  const handleCenterOnPlayer = () => {
    const apt = world.properties[world.player.residencePropertyId];
    setClusterCandidates(null);
    if (apt) {
      commitCamera(centerMapOnPoint(apt.x, apt.y, 1.55));
      openProperty(apt);
    } else {
      commitCamera(getDefaultMapCamera());
    }
  };

  const handleResetView = () => {
    setClusterCandidates(null);
    commitCamera(getDefaultMapCamera());
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // Only handle primary button for mouse; accept all touch/pen pointers for pinch
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const targetEl = e.target as Element | null;
    const pinEl = targetEl?.closest('[data-map-pin-id]');
    const hoodEl = targetEl?.closest('[data-hood-id]');
    const originPinId = pinEl?.getAttribute('data-map-pin-id') ?? null;
    const originHoodId = (hoodEl?.getAttribute('data-hood-id') as NeighborhoodId | null) ?? null;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture
    }

    const pt: MapPoint = { x: e.clientX, y: e.clientY };
    activePointersRef.current.set(e.pointerId, pt);

    if (activePointersRef.current.size === 1) {
      suppressTapRef.current = false;
      pinchSessionRef.current = null;
      dragSessionRef.current = {
        startClient: pt,
        startCamera: cameraRef.current,
        movedDistance: 0,
        originPinId,
        originHoodId,
      };
    } else if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const metrics = getTwoPointerMetrics(pts[0], pts[1]);
      suppressTapRef.current = true;
      dragSessionRef.current = null;
      setIsDragging(true);
      pinchSessionRef.current = {
        startCamera: cameraRef.current,
        startMidpoint: metrics.midpoint,
        startDistance: Math.max(8, metrics.distance),
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    const pt: MapPoint = { x: e.clientX, y: e.clientY };
    activePointersRef.current.set(e.pointerId, pt);

    const rect = getSvgRect();

    if (activePointersRef.current.size >= 2 && pinchSessionRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const cur = getTwoPointerMetrics(pts[0], pts[1]);
      const nextCamera = applyPinchTransform(
        pinchSessionRef.current.startCamera,
        pinchSessionRef.current.startMidpoint,
        pinchSessionRef.current.startDistance,
        cur.midpoint,
        cur.distance,
        rect
      );
      commitCamera(nextCamera);
      return;
    }

    if (activePointersRef.current.size === 1 && dragSessionRef.current) {
      const dx = pt.x - dragSessionRef.current.startClient.x;
      const dy = pt.y - dragSessionRef.current.startClient.y;
      const dist = Math.hypot(dx, dy);
      dragSessionRef.current.movedDistance = Math.max(dragSessionRef.current.movedDistance, dist);

      if (dragSessionRef.current.movedDistance >= 6) {
        suppressTapRef.current = true;
        if (!isDragging) setIsDragging(true);
        const nextPan = applyPanDelta(
          dragSessionRef.current.startCamera.pan,
          dx,
          dy,
          rect,
          dragSessionRef.current.startCamera.zoom
        );
        commitCamera({
          zoom: dragSessionRef.current.startCamera.zoom,
          pan: nextPan,
        });
      }
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<SVGSVGElement>) => {
    const isCancel = e.type === 'pointercancel';
    activePointersRef.current.delete(e.pointerId);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic events
    }

    // Smooth 2-finger -> 1-finger transition without jumping
    if (activePointersRef.current.size === 1) {
      const remaining = Array.from(activePointersRef.current.values())[0];
      pinchSessionRef.current = null;
      suppressTapRef.current = true;
      dragSessionRef.current = {
        startClient: { ...remaining },
        startCamera: cameraRef.current,
        movedDistance: 10, // Keep tap suppressed until all fingers lift
        originPinId: null,
        originHoodId: null,
      };
      return;
    }

    if (activePointersRef.current.size === 0) {
      const session = dragSessionRef.current;
      const wasCleanTap =
        !isCancel && !suppressTapRef.current && session !== null && session.movedDistance < 8;

      dragSessionRef.current = null;
      pinchSessionRef.current = null;
      suppressTapRef.current = false;
      setIsDragging(false);

      if (wasCleanTap && session) {
        if (session.originPinId) {
          const prop = world.properties[session.originPinId];
          if (prop) {
            lastHandledPinPointerUpAtRef.current = Date.now();
            handleMarkerActivation(prop);
          }
          return;
        }

        // Background tap: handle double-tap zoom on touch/mouse and neighborhood focus
        const now = Date.now();
        const prevTap = lastBgTapRef.current;
        if (
          prevTap &&
          now - prevTap.time <= 320 &&
          Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) <= 36
        ) {
          lastBgTapRef.current = null;
          const rect = getSvgRect();
          const curZoom = cameraRef.current.zoom;
          const targetZoom = curZoom >= 2.25 ? 1.1 : curZoom + 0.55;
          commitCamera(
            applyZoomAtClientPoint(cameraRef.current, targetZoom, e.clientX, e.clientY, rect)
          );
          return;
        }
        lastBgTapRef.current = { time: now, x: e.clientX, y: e.clientY };
        setClusterCandidates(null);
        if (session.originHoodId) {
          setSelectedHoodId(session.originHoodId);
        }
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const step = e.deltaY < 0 ? 0.18 : -0.18;
    const rect = getSvgRect();
    commitCamera(
      applyZoomAtClientPoint(cameraRef.current, cameraRef.current.zoom + step, e.clientX, e.clientY, rect)
    );
  };

  const selectedHood = selectedProperty
    ? world.neighborhoods[selectedProperty.neighborhoodId]
    : selectedHoodId
      ? world.neighborhoods[selectedHoodId]
      : world.neighborhoods[world.player.homeNeighborhoodId];

  // Forecast for active offer review
  const activeOfferForecast = useMemo(() => {
    if (!selectedProperty?.activeOffer || reviewingOfferQty === null) return null;
    const offer = selectedProperty.activeOffer;
    const comm = world.market[offer.commodityId];
    if (offer.side !== 'sell_to_player') return null;
    return buildPurchaseForecast(
      world,
      reviewingOfferQty * offer.unitPriceCents,
      reviewingOfferQty * (comm?.unitStorageSize ?? 1)
    );
  }, [world, selectedProperty, reviewingOfferQty]);

  const playerOwnedQtyOfOffer = useMemo(() => {
    if (!selectedProperty?.activeOffer) return 0;
    const cid = selectedProperty.activeOffer.commodityId;
    return world.inventory
      .filter((lot) => lot.commodityId === cid)
      .reduce((sum, lot) => sum + lot.quantity, 0);
  }, [world.inventory, selectedProperty]);

  const enterDistrict=(id:string|null=null)=>{
    activePointersRef.current.clear();
    dragSessionRef.current=null;
    pinchSessionRef.current=null;
    setIsDragging(false);
    setShowResultsList(false);
    setClusterCandidates(null);
    setSheet('closed');
    onSelectProperty(id);
    setStreet(true);
  };
  useEffect(()=>{
    if(street || selectedPropertyId || camera.zoom<2.7)return;
    const x=(500-camera.pan.x)/camera.zoom;
    const y=(500-camera.pan.y)/camera.zoom;
    if(x>346 && x<515 && y>372 && y<504)enterDistrict();
    if(x>160 && x<320 && y>448 && y<567)enterDistrict('prop_taylor_tavern');
    if(x>595 && x<767 && y>490 && y<602)enterDistrict('prop_lasalle_accounting');
  },[camera,street,selectedPropertyId]);
  useEffect(()=>{
    if(street && sheet==='review')document.getElementById('street-review')?.scrollIntoView({block:'start'});
  },[street,sheet,selectedPropertyId]);

  const shouldShowSearchDrawer = showResultsList;

  return (
    <div className="relative flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-[#1D1510]">
      {street ? <WestLoop world={world} initial={selectedPropertyId} onVisit={onSelectProperty}
        onAtlas={()=>{
          commitCamera(centerMapOnPoint(selectedProperty?.x??446,selectedProperty?.y??425,1.5));
          setStreet(false);
          setSheet('closed');
          onSelectProperty(null);
        }}
        details={(id,review)=>{
          openProperty(world.properties[id]);
          if(review)setReviewingOfferQty(1);
          setSheet(review?'review':'property');
        }}
        negotiate={onNegotiatePropertyOffer}
      /> : (
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* Compact Atlas Controls Toolbar (Mobile-Friendly 44px Targets, Zero Horizontal Overflow) */}
        <div className="shrink-0 bg-[#24140F]/95 border-b border-[#B99254]/35 px-2.5 sm:px-3 py-1.5 flex flex-col gap-1 z-10">
          {/* Row 1: Search Input + Accessible Location List Button */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#B99254] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => {
                  if (searchQuery.trim().length > 0) setShowResultsList(true);
                }}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setShowResultsList(e.target.value.trim().length > 0);
                }}
                placeholder="Find street, depot, district..."
                aria-label="Search Chicago locations"
                className="w-full min-h-[44px] pl-9 pr-10 bg-[#160D0A] border border-[#B99254]/40 text-[#F2E3C5] placeholder-[#877C69] font-typewriter text-xs focus:border-[#D2B47A] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setShowResultsList(false);
                  }}
                  aria-label="Clear search"
                  className="absolute right-0 top-0 bottom-0 w-10 flex items-center justify-center text-[#D2B47A] hover:text-[#F2E3C5]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowResultsList((v) => !v)}
              aria-expanded={shouldShowSearchDrawer}
              aria-label={`Toggle location list (${visibleProperties.length} places)`}
              className={`min-h-[44px] px-3 font-typewriter text-[11px] uppercase tracking-wider border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors duration-150 ${
                shouldShowSearchDrawer
                  ? 'bg-[#651D20] text-[#F2E3C5] border-[#D2B47A]'
                  : 'bg-[#160D0A]/80 text-[#D2B47A] border-[#B99254]/40 hover:border-[#D2B47A]'
              }`}
            >
              <List className="w-4 h-4 shrink-0" />
              <span>Places ({visibleProperties.length})</span>
            </button>
          </div>

          {/* Row 2: Building Filters & Map Overlays */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
            <div
              className="grid grid-cols-4 sm:flex items-center gap-1"
              role="group"
              aria-label="Filter buildings"
            >
              {(
                [
                  ['all', 'All'],
                  ['offers', 'Deals'],
                  ['jobs', 'Work'],
                  ['for_sale', 'For Sale'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCategoryFilter(key)}
                  aria-pressed={categoryFilter === key}
                  className={`min-h-[44px] sm:min-h-[40px] px-2 sm:px-2.5 font-typewriter text-[11px] uppercase tracking-wide border transition-colors duration-150 text-center whitespace-nowrap ${
                    categoryFilter === key
                      ? 'bg-[#651D20] text-[#F2E3C5] border-[#D2B47A]/80 font-semibold'
                      : 'bg-[#160D0A]/75 text-[#D2B47A] border-[#B99254]/30 hover:border-[#B99254]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div
              className="grid grid-cols-3 sm:flex items-center gap-1 sm:ml-auto"
              role="group"
              aria-label="Map overlay"
            >
              {(
                [
                  ['territories', 'Families'],
                  ['offers', 'Markets'],
                  ['police', 'Police'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setOverlay(mode)}
                  aria-pressed={overlay === mode}
                  className={`min-h-[44px] sm:min-h-[40px] px-2 sm:px-2.5 font-typewriter text-[11px] border transition-colors duration-150 text-center whitespace-nowrap ${
                    overlay === mode
                      ? 'bg-[#B99254]/25 text-[#F2E3C5] border-[#D2B47A] font-semibold'
                      : 'bg-[#160D0A]/45 text-[#B99254]/85 border-[#B99254]/25 hover:text-[#E7D2AB]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* SVG Vintage 1986 Chicago Atlas Canvas */}
        <div className="relative flex-1 min-h-0 overflow-hidden bg-[#261F19]">
          <svg
            ref={svgRef}
            data-testid="chicago-atlas-svg"
            data-zoom={camera.zoom.toFixed(3)}
            data-pan-x={camera.pan.x.toFixed(1)}
            data-pan-y={camera.pan.y.toFixed(1)}
            viewBox="0 0 1000 1000"
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUpOrCancel}
            onPointerCancel={handlePointerUpOrCancel}
            onWheel={handleWheel}
            className={`w-full h-full touch-none select-none ${
              isDragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
            role="application"
            aria-label="Interactive 1986 Chicago Street Atlas"
          >
            <defs>
              <pattern id="atlasGrid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path
                  d="M 40 0 L 0 0 0 40"
                  fill="none"
                  stroke="#B99254"
                  strokeOpacity="0.09"
                  strokeWidth="0.7"
                />
              </pattern>
              <pattern id="lakeWaves" width="32" height="16" patternUnits="userSpaceOnUse">
                <path
                  d="M 0 8 Q 8 5 16 8 T 32 8"
                  fill="none"
                  stroke="#E7D2AB"
                  strokeOpacity="0.09"
                  strokeWidth="0.8"
                />
              </pattern>
            </defs>

            <g
              data-testid="chicago-atlas-transform"
              transform={`translate(${camera.pan.x}, ${camera.pan.y}) scale(${camera.zoom})`}
            >
              {/* Base aged atlas land parchment (extended generously for tall portrait & wide desktop viewports) */}
              <rect x="-800" y="-800" width="2600" height="2600" fill="#2A2019" />
              <rect x="0" y="0" width="1000" height="1000" fill="url(#atlasGrid)" />

              {/* Lake Michigan (East Shoreline) */}
              <polygon
                points="720,-240 1600,-240 1600,1360 865,1360 830,860 795,620 790,455 760,240"
                fill="#34505B"
              />
              <polygon
                points="720,-240 1600,-240 1600,1360 865,1360 830,860 795,620 790,455 760,240"
                fill="url(#lakeWaves)"
              />
              {/* Shoreline brass border */}
              <polyline
                points="720,-240 760,240 790,455 795,620 830,860 865,1360"
                fill="none"
                stroke="#B99254"
                strokeOpacity="0.65"
                strokeWidth="2.2"
              />
              <text
                x="892"
                y="340"
                fill="#D2B47A"
                fillOpacity="0.6"
                style={{
                  fontFamily: '"Playfair Display", Georgia, serif',
                  fontSize: '26px',
                  letterSpacing: '0.32em',
                  fontStyle: 'italic',
                }}
                transform="rotate(82, 892, 340)"
              >
                LAKE MICHIGAN
              </text>

              {/* 12 Persistent Chicago Neighborhood Polygons */}
              {Object.values(world.neighborhoods).map((hood) => {
                const org = hood.controllingOrgId ? world.organizations[hood.controllingOrgId] : null;
                let fill = '#342820';
                let fillOpacity = 0.72;

                if (overlay === 'territories' && org) {
                  fill = org.colorHex;
                  fillOpacity = 0.44;
                } else if (overlay === 'police') {
                  fill =
                    hood.policePresence > 68
                      ? '#34505B'
                      : hood.policePresence > 50
                        ? '#4A4336'
                        : '#33261E';
                  fillOpacity = 0.64;
                } else if (overlay === 'offers') {
                  fill = hood.commercialDemand > 75 ? '#414B2A' : '#3A2B20';
                  fillOpacity = 0.56;
                }

                const isSelectedHood = selectedHood?.id === hood.id;
                const pts = hood.polygon.map(([px, py]) => `${px},${py}`).join(' ');

                return (
                  <g key={hood.id} data-hood-id={hood.id} className="cursor-pointer">
                    <polygon
                      points={pts}
                      fill={fill}
                      fillOpacity={fillOpacity}
                      stroke={isSelectedHood ? '#EAD29E' : '#B99254'}
                      strokeOpacity={isSelectedHood ? 0.95 : 0.48}
                      strokeWidth={isSelectedHood ? 2.4 : 1.15}
                    />
                  </g>
                );
              })}

              {/* Chicago River Main Stem + North & South Branches */}
              <path
                d="M 790 456 L 585 456 L 542 365 L 485 215 L 420 40"
                fill="none"
                stroke="#34505B"
                strokeWidth="15"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M 585 456 L 560 585 L 520 695 L 415 765 L 250 865 L 120 945"
                fill="none"
                stroke="#34505B"
                strokeWidth="16"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* River brass embankment highlights */}
              <path
                d="M 790 456 L 585 456 L 560 585 L 520 695 L 415 765 L 250 865"
                fill="none"
                stroke="#B99254"
                strokeOpacity="0.35"
                strokeWidth="1.2"
              />

              {/* Major 1986 Chicago Arterial Roads (Thin Gold Lines) */}
              <g stroke="#B99254" strokeOpacity="0.45" strokeWidth="1.4" fill="none">
                <line x1="742" y1="65" x2="778" y2="935" />
                <line x1="650" y1="65" x2="650" y2="935" />
                <line x1="510" y1="80" x2="510" y2="935" />
                <line x1="352" y1="120" x2="352" y2="935" />
                <line x1="210" y1="165" x2="210" y2="935" />
                <line x1="75" y1="225" x2="755" y2="225" />
                <line x1="75" y1="315" x2="765" y2="315" />
                <line x1="75" y1="455" x2="790" y2="455" strokeWidth="2" strokeOpacity="0.6" />
                <line x1="130" y1="585" x2="792" y2="585" />
                <line x1="160" y1="745" x2="820" y2="745" />
              </g>

              {/* Railroad & Elevated Loop Tracks */}
              <path
                d="M 105 415 L 440 415 L 598 485 L 718 485 L 718 572 L 598 572 L 598 485"
                fill="none"
                stroke="#160D0A"
                strokeWidth="3.2"
                strokeDasharray="6 4"
              />

              {/* Bridges across Chicago River */}
              {[
                [690, 456],
                [620, 456],
                [574, 520],
                [542, 632],
                [468, 730],
              ].map(([bx, by], idx) => (
                <rect
                  key={idx}
                  x={bx - 7}
                  y={by - 4}
                  width="14"
                  height="8"
                  fill="#B99254"
                  stroke="#160D0A"
                  strokeWidth="1"
                />
              ))}

              {/* Subtle Dark Building Footprints */}
              {camera.zoom >= 1.0 && (
                <g
                  fill="#19110D"
                  fillOpacity="0.55"
                  stroke="#B99254"
                  strokeOpacity="0.14"
                  strokeWidth="0.6"
                >
                  {[
                    [622, 468, 22, 16],
                    [680, 468, 28, 18],
                    [678, 535, 32, 20],
                    [420, 385, 28, 18],
                    [472, 392, 24, 16],
                    [362, 430, 30, 18],
                    [220, 436, 26, 18],
                    [268, 495, 22, 16],
                    [486, 700, 32, 18],
                    [318, 610, 24, 16],
                    [630, 310, 28, 18],
                    [610, 128, 26, 16],
                  ].map(([rx, ry, rw, rh], idx) => (
                    <rect key={idx} x={rx} y={ry} width={rw} height={rh} />
                  ))}
                </g>
              )}

              {/* Legible Vintage District Labels (halo stroke for crisp contrast over all overlays) */}
              {Object.values(world.neighborhoods).map((hood) => {
                const org = hood.controllingOrgId ? world.organizations[hood.controllingOrgId] : null;
                return (
                  <g key={`lbl_${hood.id}`} className="pointer-events-none select-none">
                    <text
                      x={hood.labelPos[0]}
                      y={hood.labelPos[1]}
                      textAnchor="middle"
                      fill="#F2E3C5"
                      fillOpacity="0.86"
                      stroke="#160D0A"
                      strokeWidth="3.2"
                      paintOrder="stroke"
                      style={{
                        fontFamily: '"Playfair Display", Georgia, serif',
                        fontSize: '15.5px',
                        fontWeight: 700,
                        letterSpacing: '0.13em',
                      }}
                    >
                      {hood.name.toUpperCase()}
                    </text>
                    {overlay === 'territories' && org && (
                      <text
                        x={hood.labelPos[0]}
                        y={hood.labelPos[1] + 16}
                        textAnchor="middle"
                        fill="#EAD29E"
                        fillOpacity="0.88"
                        stroke="#160D0A"
                        strokeWidth="2.6"
                        paintOrder="stroke"
                        style={{
                          fontFamily: '"IBM Plex Mono", monospace',
                          fontSize: '10px',
                          fontWeight: 600,
                          letterSpacing: '0.12em',
                        }}
                      >
                        {org.shortName.toUpperCase()}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Interactive Property Markers (Adaptive >=44px Touch Hitboxes + Distinct Category Glyphs) */}
              {visibleProperties.map((prop) => {
                const isSelected = prop.id === selectedPropertyId;
                const isHome = prop.id === world.player.residencePropertyId;
                const meta = getPropertyMarkerMeta(prop, world, isSelected);
                const visualR = meta.radius * markerVisualScale;

                return (
                  <g
                    key={prop.id}
                    data-map-pin="true"
                    data-map-pin-id={prop.id}
                    transform={`translate(${prop.x}, ${prop.y})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      // Prevent double firing right after pointerup already handled the clean tap
                      if (Date.now() - lastHandledPinPointerUpAtRef.current < 260) return;
                      handleMarkerActivation(prop);
                    }}
                    className="cursor-pointer"
                    role="button"
                    tabIndex={0}
                    aria-label={`${prop.name} (${prop.address}) — ${meta.badgeLabel}`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openProperty(prop, true);
                      }
                    }}
                  >
                    {/* Invisible Zoom-Adaptive Touch Target (>= 44px CSS diameter on phones) */}
                    <circle r={hitRadiusMapUnits} fill="transparent" />

                    {/* Selected Halo Ring */}
                    {isSelected && (
                      <>
                        <circle
                          r={visualR + 8.5 * markerVisualScale}
                          fill="#EAD29E"
                          fillOpacity="0.16"
                        />
                        <circle
                          r={visualR + 6 * markerVisualScale}
                          fill="none"
                          stroke="#EAD29E"
                          strokeWidth={2.2 * markerVisualScale}
                          strokeDasharray="4 3"
                        />
                      </>
                    )}

                    {/* Pin Body */}
                    <circle
                      r={visualR}
                      fill={meta.fill}
                      stroke={meta.stroke}
                      strokeWidth={(isSelected ? 2.4 : 1.6) * markerVisualScale}
                      strokeDasharray={meta.dashed ? '3 2' : undefined}
                    />
                    <text
                      y={3.6 * markerVisualScale}
                      textAnchor="middle"
                      fill={meta.textFill}
                      className="pointer-events-none select-none"
                      style={{
                        fontFamily: '"IBM Plex Mono", monospace',
                        fontSize: `${(10 * markerVisualScale).toFixed(1)}px`,
                        fontWeight: 700,
                      }}
                    >
                      {meta.glyph}
                    </text>

                    {/* Clean Building Label Plate when zoomed in, selected, or Residence */}
                    {(camera.zoom >= 1.38 || isSelected || isHome) && (
                      <g
                        transform={`translate(0, ${(visualR + 11 * markerVisualScale).toFixed(1)})`}
                        className="pointer-events-none"
                      >
                        <rect
                          x={-(prop.name.length * 3.25 + 7) * markerVisualScale}
                          y={-9 * markerVisualScale}
                          width={(prop.name.length * 6.5 + 14) * markerVisualScale}
                          height={15.5 * markerVisualScale}
                          fill="#160D0A"
                          fillOpacity="0.92"
                          stroke={isSelected ? '#EAD29E' : '#B99254'}
                          strokeOpacity={isSelected ? '0.95' : '0.55'}
                          strokeWidth={0.9 * markerVisualScale}
                        />
                        <text
                          y={1.6 * markerVisualScale}
                          textAnchor="middle"
                          fill={isSelected ? '#F2E3C5' : '#E7D2AB'}
                          style={{
                            fontFamily: '"IBM Plex Mono", monospace',
                            fontSize: `${(8.8 * markerVisualScale).toFixed(1)}px`,
                            fontWeight: isSelected ? 700 : 500,
                          }}
                        >
                          {prop.name}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Accessible Search / Filtered Properties Dropdown List */}
          {shouldShowSearchDrawer && (
            <div
              role="region"
              aria-label="Matching Chicago locations"
              data-testid="map-search-results"
              className="absolute inset-x-2.5 top-2.5 z-20 max-h-[62%] bg-[#1A110C]/98 border border-[#D2B47A]/70 shadow-[0_12px_32px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden max-w-md"
            >
              <div className="shrink-0 px-3 py-2 bg-[#24140F] border-b border-[#B99254]/35 flex items-center justify-between gap-2">
                <span className="font-typewriter text-[11px] uppercase tracking-wider text-[#D2B47A]">
                  Matching Locations ({visibleProperties.length})
                </span>
                <button
                  type="button"
                  onClick={() => setShowResultsList(false)}
                  aria-label="Close location list"
                  className="min-w-[44px] min-h-[44px] -my-1.5 -mr-1.5 flex items-center justify-center text-[#D2B47A] hover:text-[#F2E3C5]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-[#B99254]/20">
                {visibleProperties.length === 0 ? (
                  <p className="p-4 font-typewriter text-xs text-[#E7D2AB]/80">
                    No Chicago locations match your current search or filter.
                  </p>
                ) : (
                  visibleProperties.map((prop) => {
                    const meta = getPropertyMarkerMeta(prop, world, false);
                    return (
                      <button
                        key={prop.id}
                        type="button"
                        onClick={() => openProperty(prop, true)}
                        className="w-full min-h-[48px] px-3 py-2 text-left hover:bg-[#361614]/75 flex items-center justify-between gap-2.5 transition-colors duration-150"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-6 h-6 shrink-0 flex items-center justify-center font-typewriter text-[11px] font-bold border border-[#E7D2AB]/60"
                            style={{ backgroundColor: meta.fill, color: meta.textFill }}
                            aria-hidden="true"
                          >
                            {meta.glyph}
                          </span>
                          <div className="min-w-0">
                            <span className="block font-serif-body text-xs font-bold text-[#F2E3C5] truncate">
                              {prop.name}
                            </span>
                            <span className="block font-typewriter text-[10px] text-[#E7D2AB]/75 truncate">
                              {world.neighborhoods[prop.neighborhoodId]?.name} · {prop.address}
                            </span>
                          </div>
                        </div>
                        <span className="font-typewriter text-[10px] uppercase text-[#D2B47A] shrink-0">
                          {prop.activeOffer
                            ? 'Offer'
                            : prop.forSale
                              ? formatCents(prop.valueCents)
                              : prop.jobOpening
                                ? 'Hiring'
                                : meta.badgeLabel}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Overlapping Marker Disambiguation Picker (When Tapping Closely Spaced Pins) */}
          {clusterCandidates && clusterCandidates.length > 1 && (
            <div
              role="dialog"
              aria-label="Choose nearby Chicago property"
              data-testid="map-cluster-picker"
              className="absolute left-3 right-16 bottom-16 sm:left-4 sm:right-auto sm:w-80 z-20 vintage-paper border-2 border-[#261B16] shadow-[0_12px_32px_rgba(0,0,0,0.75)] overflow-hidden"
            >
              <div className="px-3 py-2 bg-[#24140F] text-[#F2E3C5] flex items-center justify-between gap-2">
                <span className="font-typewriter text-[11px] uppercase tracking-wider text-[#D2B47A]">
                  Nearby Locations ({clusterCandidates.length})
                </span>
                <button
                  type="button"
                  onClick={() => setClusterCandidates(null)}
                  aria-label="Close nearby locations picker"
                  className="min-w-[44px] min-h-[44px] -my-2 -mr-2 flex items-center justify-center text-[#D2B47A] hover:text-[#F2E3C5]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-[#261B16]/20">
                {clusterCandidates.map((cand) => {
                  const meta = getPropertyMarkerMeta(cand, world, false);
                  return (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => openProperty(cand, true)}
                      className="w-full min-h-[46px] px-3 py-2 text-left hover:bg-[#DFC89D] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="block font-serif-body text-xs font-bold text-[#261B16] truncate">
                          {cand.name}
                        </span>
                        <span className="block font-typewriter text-[10px] text-[#261B16]/75 truncate">
                          {cand.address}
                        </span>
                      </div>
                      <span className="font-typewriter text-[10px] uppercase text-[#651D20] font-semibold shrink-0">
                        {meta.badgeLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Compact Atlas Zoom, Apartment Center & Reset View Controls (Right Side, >=44x44px) */}
          <div className="absolute right-2.5 top-2.5 flex flex-col gap-1.5 z-10">
            <button
              type="button"
              onClick={() => handleZoomBy(0.3)}
              aria-label="Zoom in map"
              className="w-11 h-11 bg-[#160D0A]/92 hover:bg-[#24140F] border border-[#B99254]/60 text-[#F2E3C5] flex items-center justify-center transition-colors duration-150"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleZoomBy(-0.3)}
              aria-label="Zoom out map"
              className="w-11 h-11 bg-[#160D0A]/92 hover:bg-[#24140F] border border-[#B99254]/60 text-[#F2E3C5] flex items-center justify-center transition-colors duration-150"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleCenterOnPlayer}
              aria-label="Center map on your apartment"
              className="w-11 h-11 bg-[#160D0A]/92 hover:bg-[#24140F] border border-[#B99254]/60 text-[#D2B47A] flex items-center justify-center transition-colors duration-150"
            >
              <Compass className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleResetView}
              aria-label="Reset map view"
              className="w-11 h-11 bg-[#160D0A]/92 hover:bg-[#24140F] border border-[#B99254]/60 text-[#E7D2AB] flex items-center justify-center transition-colors duration-150"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <div className="bg-[#160D0A]/85 border border-[#B99254]/40 px-1 py-0.5 text-center font-typewriter text-[10px] text-[#D2B47A] tabular-nums">
              {camera.zoom.toFixed(1)}x
            </div>
          </div>

          {/* Bottom-Left District Info & Toggleable Map Key Legend */}
          <div className="absolute left-2.5 right-16 bottom-2.5 flex flex-col items-start gap-1.5 pointer-events-none z-10">
            {showLegend && (
              <div
                data-testid="map-legend-panel"
                className="pointer-events-auto bg-[#160D0A]/95 border border-[#B99254]/60 px-3 py-2 text-[11px] font-typewriter text-[#E7D2AB] grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-1.5 max-w-sm shadow-[0_6px_20px_rgba(0,0,0,0.6)]"
              >
                <span className="flex items-center gap-1.5">
                  <span className="w-4 h-4 bg-[#B99254] text-[#160D0A] text-[9px] font-bold inline-flex items-center justify-center">
                    H
                  </span>
                  Residence
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-4 h-4 bg-[#414B2A] text-[#F2E3C5] text-[9px] font-bold inline-flex items-center justify-center border border-[#E7D2AB]/60">
                    $
                  </span>
                  Owned
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-4 h-4 bg-[#651D20] text-[#F2E3C5] text-[9px] font-bold inline-flex items-center justify-center border border-[#EAD29E]/70">
                    !
                  </span>
                  Trade Offer
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-4 h-4 bg-[#463324] text-[#F2E3C5] text-[9px] font-bold inline-flex items-center justify-center border border-[#D2B47A]/60">
                    W
                  </span>
                  Employment
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-4 h-4 bg-[#5E3D22] text-[#F2E3C5] text-[9px] font-bold inline-flex items-center justify-center border border-dashed border-[#D2B47A]">
                    S
                  </span>
                  For Sale
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-4 h-4 bg-[#34505B] text-[#F2E3C5] text-[9px] font-bold inline-flex items-center justify-center border border-[#E7D2AB]/60">
                    P
                  </span>
                  Civic / Law
                </span>
              </div>
            )}

            <div className="pointer-events-auto max-w-full bg-[#160D0A]/92 border border-[#B99254]/50 px-2.5 py-1.5 text-[11px] font-typewriter text-[#E7D2AB] flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span>
                <strong className="text-[#F2E3C5]">{selectedHood?.name}</strong>
              </span>
              <span className="text-[#B99254]/50" aria-hidden="true">·</span>
              <span>Dem {selectedHood?.commercialDemand}</span>
              <span className="text-[#B99254]/50" aria-hidden="true">·</span>
              <span>CPD {selectedHood?.policePresence}</span>
              <button
                type="button"
                onClick={() => setShowLegend((v) => !v)}
                aria-expanded={showLegend}
                aria-label="Toggle map legend"
                className="min-h-[36px] px-2 -my-1 border border-[#B99254]/40 bg-[#24140F] text-[#D2B47A] hover:text-[#F2E3C5] inline-flex items-center gap-1 text-[10px] uppercase"
              >
                <Info className="w-3.5 h-3.5" />
                <span>Key</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  enterDistrict();
                }}
                className="min-h-[36px] px-1.5 -my-1 underline text-[#D2B47A] hover:text-[#F2E3C5]"
              >
                Enter West Loop
              </button>
            </div>
          </div>
        </div>
      </div>

      )}
      {/* Right Desk Folio (Desktop) / Contextual Vintage Paper Bottom Sheet (Mobile, strictly inside <main> above BottomNav) */}
      {(!street||sheet!=='closed')&& <aside
        aria-label="Selected Chicago Property Dossier"
        data-testid="property-dossier-sheet"
        className={`${
          selectedProperty
            ? 'absolute inset-x-0 bottom-0 max-h-[74%] lg:static lg:max-h-none z-30'
            : 'hidden lg:flex'
        } lg:w-[400px] xl:w-[430px] shrink-0 vintage-paper border-t-2 lg:border-t-0 lg:border-l border-[#877C69] flex flex-col overflow-hidden shadow-[0_-12px_34px_rgba(0,0,0,0.68)] lg:shadow-none`}
      >
        {selectedProperty ? (
          <>
            {/* Sticky Sheet Header (Always Visible Close Button >=44x44px) */}
            <div className="shrink-0 px-4 sm:px-5 pt-2.5 pb-3 border-b border-[#261B16]/25 bg-[#E7D2AB]">
              <div className="lg:hidden flex justify-center mb-2" aria-hidden="true">
                <div className="w-12 h-1 bg-[#877C69]/75" />
              </div>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-typewriter text-[11px] uppercase tracking-[0.16em] text-[#651D20]">
                    {world.neighborhoods[selectedProperty.neighborhoodId]?.name} ·{' '}
                    {selectedProperty.category.replace(/_/g, ' ')}
                  </p>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-[#261B16] leading-tight mt-0.5 break-words">
                    {selectedProperty.name}
                  </h2>
                  <p className="font-typewriter text-xs text-[#261B16]/75 mt-0.5">
                    {selectedProperty.address}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {setSheet('closed');if(!street)onSelectProperty(null)}}
                  aria-label="Close property dossier"
                  className="min-w-[44px] min-h-[44px] shrink-0 flex items-center justify-center text-[#261B16] hover:bg-[#261B16]/10 border border-[#261B16]/35 bg-[#F2E3C5]/70"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Independently Scrollable Dossier Body */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
              {/* Archival Plate / Photo */}
              <VintagePropertyPhoto
                imageKey={selectedProperty.imageKey}
                name={selectedProperty.name}
                category={selectedProperty.category}
              />

              <p className="text-xs leading-relaxed text-[#261B16]/90">
                {selectedProperty.description}
              </p>

              {/* Core Simulation Stats Grid */}
              <div className="border-y border-[#261B16]/25 py-3 grid grid-cols-2 gap-x-4 gap-y-2 font-typewriter text-xs">
                <div>
                  <span className="text-[#261B16]/65 block text-[10px] uppercase">Owner</span>
                  <span className="font-semibold text-[#261B16]">{selectedProperty.ownerName}</span>
                </div>
                <div>
                  <span className="text-[#261B16]/65 block text-[10px] uppercase">Your Storage</span>
                  <span className="font-semibold text-[#261B16] tabular-nums">
                    {storage.usedUnits} / {storage.capacityUnits} units
                  </span>
                </div>
                {selectedProperty.valueCents > 0 && (
                  <div>
                    <span className="text-[#261B16]/65 block text-[10px] uppercase">Valuation</span>
                    <span className="font-semibold text-[#261B16] tabular-nums">
                      {formatCents(selectedProperty.valueCents)}
                    </span>
                  </div>
                )}
                <div>
                  <span className="text-[#261B16]/65 block text-[10px] uppercase">Due Tonight</span>
                  <span className="font-semibold text-[#8B211F] tabular-nums block">
                    {formatCents(obligations.totalCents)}
                  </span>
                  <span className="text-[10px] text-[#261B16]/70 block break-words">
                    {obligations.label}
                  </span>
                </div>
              </div>

              {/* Active Wholesale / Spot Trade Offer */}
              {selectedProperty.activeOffer && (() => {
                const offer = selectedProperty.activeOffer;
                const comm = world.market[offer.commodityId];
                const defaultQty =
                  offer.side === 'buy_from_player'
                    ? Math.max(1, Math.min(offer.quantityAvailable, playerOwnedQtyOfOffer || 1))
                    : Math.min(offer.quantityAvailable, 6);
                const qty = Math.max(
                  1,
                  Math.min(offer.quantityAvailable, reviewingOfferQty ?? defaultQty)
                );
                const totalCost = qty * offer.unitPriceCents;

                return (
                  <div id="street-review" className="bg-[#F2E3C5] border border-[#261B16]/35 p-3.5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-typewriter text-[10px] uppercase tracking-wider text-[#651D20] block">
                          {offer.side === 'sell_to_player'
                            ? offer.isUnderground
                              ? 'Off-Manifest Offer · Elevated Police Heat'
                              : 'Wholesale Supply Offer'
                            : 'Active Spot Buyer'}
                        </span>
                        <h3 className="font-display font-bold text-sm text-[#261B16]">
                          {offer.quantityAvailable} {comm.unitLabel}(s) · {comm.name}
                        </h3>
                      </div>
                      <span className="font-typewriter text-sm font-semibold text-[#261B16] tabular-nums shrink-0">
                        {formatCents(offer.unitPriceCents)}/{comm.unitLabel}
                      </span>
                    </div>

                    <p className="text-xs italic text-[#261B16]/80">"{offer.note}"</p>

                    {reviewingOfferQty === null ? (
                      <button
                        type="button"
                        onClick={() => setReviewingOfferQty(defaultQty)}
                        className="w-full min-h-[46px] bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] font-display tracking-[0.14em] text-xs font-semibold transition-colors"
                      >
                        REVIEW OFFER ({formatCents(defaultQty * offer.unitPriceCents)})
                      </button>
                    ) : (
                      <div className="space-y-3 pt-2 border-t border-[#261B16]/25">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label htmlFor="offer-qty" className="font-typewriter text-xs text-[#261B16]">
                            Quantity ({comm.unitLabel}s):
                          </label>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setReviewingOfferQty(Math.max(1, qty - 1))}
                              aria-label="Decrease quantity"
                              className="min-w-[44px] min-h-[44px] border border-[#261B16]/45 bg-[#E7D2AB] hover:bg-[#DFC495] font-typewriter text-base font-semibold"
                            >
                              −
                            </button>
                            <input
                              id="offer-qty"
                              type="number"
                              inputMode="numeric"
                              min={1}
                              max={offer.quantityAvailable}
                              value={qty}
                              onChange={(e) =>
                                setReviewingOfferQty(
                                  Math.max(
                                    1,
                                    Math.min(offer.quantityAvailable, Number(e.target.value) || 1)
                                  )
                                )
                              }
                              className="w-14 min-h-[44px] text-center bg-[#F2E3C5] border border-[#261B16]/45 font-typewriter text-sm tabular-nums"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setReviewingOfferQty(Math.min(offer.quantityAvailable, qty + 1))
                              }
                              aria-label="Increase quantity"
                              className="min-w-[44px] min-h-[44px] border border-[#261B16]/45 bg-[#E7D2AB] hover:bg-[#DFC495] font-typewriter text-base font-semibold"
                            >
                              +
                            </button>
                          </div>
                        </div>

                        {/* Exact Financial Pre-Confirmation Forecast (Unified Obligations + Handling Time) */}
                        {activeOfferForecast && (
                          <div className="bg-[#E7D2AB]/85 border border-[#261B16]/30 p-2.5 font-typewriter text-xs space-y-1">
                            <div className="flex justify-between gap-2">
                              <span>Cash on hand</span>
                              <span className="tabular-nums">
                                {formatCents(activeOfferForecast.cashOnHandCents)}
                              </span>
                            </div>
                            {activeOfferForecast.obligationBreakdown.items.map((item, idx) => (
                              <div
                                key={`${item.category}_${idx}`}
                                className="flex justify-between gap-2 text-[11px] text-[#8B211F]/90"
                              >
                                <span className="min-w-0 break-words">{item.label}</span>
                                <span className="tabular-nums shrink-0">
                                  -{formatCents(item.amountCents)}
                                </span>
                              </div>
                            ))}
                            <div className="flex justify-between gap-2 text-[#8B211F]">
                              <span>Offer total ({qty}x)</span>
                              <span className="tabular-nums">
                                -{formatCents(activeOfferForecast.purchaseCostCents)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-2 text-[#261B16]/75 text-[11px]">
                              <span>Loading & handling time</span>
                              <span className="tabular-nums">
                                {getTradeHandlingMinutes(
                                  world.player.currentNeighborhoodId,
                                  selectedProperty.neighborhoodId
                                )}{' '}
                                min
                              </span>
                            </div>
                            <div className="flex justify-between gap-2 border-t border-[#261B16]/30 pt-1 font-semibold">
                              <span>Projected balance</span>
                              <span
                                className={`tabular-nums ${
                                  activeOfferForecast.projectedBalanceCents < 0
                                    ? 'text-[#8B211F]'
                                    : 'text-[#414B2A]'
                                }`}
                              >
                                {formatCents(activeOfferForecast.projectedBalanceCents)}
                              </span>
                            </div>
                            {activeOfferForecast.warnings.map((w, idx) => (
                              <p key={idx} className="text-[11px] text-[#8B211F] pt-1 leading-snug break-words">
                                {w}
                              </p>
                            ))}
                          </div>
                        )}

                        {offer.side === 'buy_from_player' && (
                          <div className="bg-[#E7D2AB]/85 border border-[#261B16]/30 p-2.5 font-typewriter text-xs space-y-1">
                            <div className="flex justify-between gap-2">
                              <span>Your stock in storage</span>
                              <span className="tabular-nums">
                                {playerOwnedQtyOfOffer} {comm.unitLabel}(s)
                              </span>
                            </div>
                            <div className="flex justify-between gap-2 text-[#261B16]/75 text-[11px]">
                              <span>Loading & handling time</span>
                              <span className="tabular-nums">
                                {getTradeHandlingMinutes(
                                  world.player.currentNeighborhoodId,
                                  selectedProperty.neighborhoodId
                                )}{' '}
                                min
                              </span>
                            </div>
                            <div className="flex justify-between gap-2 text-[#414B2A] font-semibold">
                              <span>Cash payout</span>
                              <span className="tabular-nums">+{formatCents(totalCost)}</span>
                            </div>
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onExecuteOfferDirect(selectedProperty.id, qty);
                              setReviewingOfferQty(null);
                            }}
                            className="min-h-[46px] px-3 py-2 bg-[#414B2A] hover:bg-[#333C20] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                          >
                            {offer.side === 'sell_to_player' ? 'Pay Cash Now' : 'Sell Stock Now'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onNegotiatePropertyOffer(selectedProperty.id, qty);
                              setReviewingOfferQty(null);
                            }}
                            className="min-h-[46px] px-3 py-2 bg-[#24140F] hover:bg-[#3A2118] text-[#D2B47A] border border-[#B99254]/60 font-typewriter text-xs uppercase tracking-wider"
                          >
                            Negotiate Terms
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Home Apartment Rest Action */}
              {selectedProperty.id === world.player.residencePropertyId && (
                <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-3.5 space-y-2.5">
                  <h3 className="font-display font-bold text-sm text-[#261B16]">Your Residence</h3>
                  <p className="text-xs text-[#261B16]/80">
                    Fatigue is at {world.player.fatigue}%. Rest to recover stamina before long shifts or trade runs.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={onRestAtHome}
                      className="min-h-[46px] px-3 bg-[#24140F] hover:bg-[#361E16] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                    >
                      Rest 8 Hours
                    </button>
                    <button
                      type="button"
                      onClick={() => onAdvanceTimeHours(2)}
                      className="min-h-[46px] px-3 bg-[#E7D2AB] hover:bg-[#DFC495] text-[#261B16] border border-[#261B16]/40 font-typewriter text-xs uppercase tracking-wider"
                    >
                      Pass 2 Hours
                    </button>
                  </div>
                </div>
              )}

              {/* Legitimate Employment Shift / Application */}
              {selectedProperty.jobOpening && (
                <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-bold text-sm text-[#261B16] flex items-center gap-1.5">
                      <Briefcase className="w-4 h-4 text-[#651D20] shrink-0" />
                      {selectedProperty.jobOpening.title}
                    </span>
                    <span className="font-typewriter text-xs font-semibold text-[#414B2A] tabular-nums shrink-0">
                      {formatCents(selectedProperty.jobOpening.shiftWageCents)} / shift
                    </span>
                  </div>
                  <p className="font-typewriter text-[11px] text-[#261B16]/75">
                    {selectedProperty.jobOpening.shiftHours}h shift · Builds {selectedProperty.jobOpening.primarySkill}
                  </p>
                  {world.player.employment?.propertyId === selectedProperty.id ? (
                    <button
                      type="button"
                      onClick={onWorkShift}
                      className="w-full min-h-[46px] bg-[#414B2A] hover:bg-[#333C20] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                    >
                      Clock In & Work Shift ({selectedProperty.jobOpening.shiftHours}h)
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onApplyForJob(selectedProperty.id)}
                      className="w-full min-h-[46px] bg-[#24140F] hover:bg-[#3A2118] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                    >
                      Apply for Position
                    </button>
                  )}
                </div>
              )}

              {/* Property / Business Acquisition */}
              {selectedProperty.forSale && selectedProperty.ownerId !== 'player' && (
                <div className="bg-[#F2E3C5] border border-[#261B16]/35 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display font-bold text-sm text-[#261B16] flex items-center gap-1.5">
                      <Store className="w-4 h-4 text-[#651D20] shrink-0" />
                      Commercial Deed Available
                    </span>
                    <span className="font-typewriter text-xs font-semibold text-[#261B16] tabular-nums shrink-0">
                      {formatCents(selectedProperty.valueCents)}
                    </span>
                  </div>
                  <p className="text-xs text-[#261B16]/80">
                    Adds +{selectedProperty.storageCapacity} storage units and daily business income managed from the Ledger.
                  </p>
                  <button
                    type="button"
                    onClick={() => onPurchaseProperty(selectedProperty.id)}
                    className="w-full min-h-[46px] bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                  >
                    Buy Deed ({formatCents(selectedProperty.valueCents)})
                  </button>
                </div>
              )}

              {/* Manager / Contact Shortcut */}
              {selectedProperty.managerNpcId && world.npcs[selectedProperty.managerNpcId] && (
                <button
                  type="button"
                  onClick={() => onOpenNpcDossier(selectedProperty.managerNpcId!)}
                  className="w-full min-h-[46px] px-3 py-2 border border-[#261B16]/40 bg-[#E7D2AB] hover:bg-[#DFC495] text-[#261B16] font-typewriter text-xs flex items-center justify-between gap-2"
                >
                  <span className="text-left">
                    On-Site Contact: {world.npcs[selectedProperty.managerNpcId].firstName}{' '}
                    {world.npcs[selectedProperty.managerNpcId].lastName}
                  </span>
                  <span className="underline text-[#651D20] shrink-0">Open Dossier</span>
                </button>
              )}
            </div>
          </>
        ) : (
          /* Desktop Empty-Selection Chicago Street Directory & Neighborhood Briefing */
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            <div className="border-b-2 border-[#261B16] pb-3">
              <p className="font-typewriter text-[11px] uppercase tracking-[0.18em] text-[#651D20]">
                1986 Chicago Street Atlas
              </p>
              <h2 className="font-display text-xl font-bold text-[#261B16] mt-0.5">
                {selectedHood?.name ?? 'Chicago Overview'}
              </h2>
              <p className="text-xs text-[#261B16]/80 mt-1">
                {selectedHood?.recentIncident}
              </p>
            </div>

            {selectedHood && (
              <div className="grid grid-cols-2 gap-3 font-typewriter text-xs border-b border-[#261B16]/20 pb-4">
                <div>
                  <span className="text-[10px] uppercase text-[#261B16]/65 block">Controlling Family</span>
                  <span className="font-semibold text-[#261B16]">
                    {selectedHood.controllingOrgId
                      ? world.organizations[selectedHood.controllingOrgId]?.name
                      : 'Independent / Contested'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-[#261B16]/65 block">Rent Index</span>
                  <span className="font-semibold text-[#261B16] tabular-nums">
                    {formatCents(selectedHood.rentLevelCents)}/day
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-[#261B16]/65 block">Commercial Demand</span>
                  <span className="font-semibold text-[#414B2A] tabular-nums">
                    {selectedHood.commercialDemand}/100
                  </span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-[#261B16]/65 block">Police Presence</span>
                  <span className="font-semibold text-[#34505B] tabular-nums">
                    {selectedHood.policePresence}/100
                  </span>
                </div>
              </div>
            )}

            {/* Quick List of Key Interactive Properties */}
            <div className="space-y-2">
              <h3 className="font-display text-sm font-bold text-[#261B16] flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-[#651D20]" />
                Active Chicago Locations ({visibleProperties.length})
              </h3>
              <div className="divide-y divide-[#261B16]/15 border-y border-[#261B16]/20">
                {visibleProperties.slice(0, 9).map((prop) => (
                  <button
                    key={prop.id}
                    type="button"
                    onClick={() => openProperty(prop, true)}
                    className="w-full min-h-[48px] py-2.5 px-1 text-left hover:bg-[#261B16]/5 flex items-center justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <span className="block font-serif-body text-xs font-bold text-[#261B16] truncate">
                        {prop.name}
                      </span>
                      <span className="block font-typewriter text-[11px] text-[#261B16]/65 truncate">
                        {world.neighborhoods[prop.neighborhoodId]?.name} · {prop.address}
                      </span>
                    </div>
                    <span className="font-typewriter text-[11px] text-[#651D20] shrink-0">
                      {prop.activeOffer
                        ? 'Offer'
                        : prop.forSale
                          ? formatCents(prop.valueCents)
                          : prop.jobOpening
                            ? 'Hiring'
                            : 'Inspect'}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {world.player.heat >= 20 && (
              <div className="border border-[#8B211F]/60 bg-[#8B211F]/10 p-3 text-xs text-[#8B211F] flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Police attention is elevated ({world.player.heat}/100). Lay low or retain counsel at Goldstein & Callahan Law in the Loop.
                </span>
              </div>
            )}
          </div>
        )}
      </aside>}
    </div>
  );
}
