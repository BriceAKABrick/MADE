/**
 * Main Screen — CITY (Interactive 1986 Chicago Vintage Street Atlas)
 * Supports pan, zoom, double-tap zoom, neighborhood territories, building selection,
 * filters, overlays, live Property Dossier sheet, and pre-confirmation Purchase Forecast.
 */

import React, { useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Compass,
  Minus,
  Plus,
  Search,
  ShieldAlert,
  Store,
  X,
} from 'lucide-react';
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

type OverlayMode = 'territories' | 'offers' | 'businesses' | 'police';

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
  // Interactive pan/zoom viewport state (SVG coordinate space 0..1000)
  const [zoom, setZoom] = useState(1.18);
  const [pan, setPan] = useState({ x: -75, y: -115 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const [overlay, setOverlay] = useState<OverlayMode>('territories');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'offers' | 'jobs' | 'for_sale'>('all');
  const [reviewingOfferQty, setReviewingOfferQty] = useState<number | null>(null);
  const [selectedHoodId, setSelectedHoodId] = useState<NeighborhoodId | null>(null);

  const selectedProperty: Property | null = selectedPropertyId
    ? world.properties[selectedPropertyId] ?? null
    : null;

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

  const handleZoomBy = (delta: number) => {
    setZoom((z) => Math.max(0.85, Math.min(2.6, Number((z + delta).toFixed(2)))));
  };

  const handleCenterOnPlayer = () => {
    const apt = world.properties[world.player.residencePropertyId];
    if (apt) {
      setZoom(1.45);
      setPan({ x: 500 - apt.x * 1.45, y: 460 - apt.y * 1.45 });
      onSelectProperty(apt.id);
    } else {
      setZoom(1.1);
      setPan({ x: -50, y: -70 });
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // Only pan when clicking map canvas background (not a marker button)
    if ((e.target as HTMLElement).closest('[data-map-pin="true"]')) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPan({
      x: Math.max(-900, Math.min(420, dragStartRef.current.panX + dx)),
      y: Math.max(-950, Math.min(420, dragStartRef.current.panY + dy)),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isDragging) {
      setIsDragging(false);
      dragStartRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if pointer already released
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    const step = e.deltaY < 0 ? 0.14 : -0.14;
    handleZoomBy(step);
  };

  const openProperty = (prop: Property) => {
    setReviewingOfferQty(null);
    setSelectedHoodId(prop.neighborhoodId);
    onSelectProperty(prop.id);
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

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-[#1D1510]">
      {/* Left/Main Interactive Vintage Chicago Street Atlas */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* Compact Atlas Controls Toolbar */}
        <div className="shrink-0 bg-[#24140F]/95 border-b border-[#B99254]/35 px-3 py-2 flex flex-wrap items-center gap-2 z-10">
          <div className="relative flex-1 min-w-[140px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-[#B99254] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find street, depot, district..."
              aria-label="Search Chicago locations"
              className="w-full min-h-[36px] pl-8 pr-2.5 bg-[#160D0A] border border-[#B99254]/35 text-[#F2E3C5] placeholder-[#877C69] font-typewriter text-xs focus:border-[#D2B47A] focus:outline-none"
            />
          </div>

          {/* Interactive Filter Tabs */}
          <div className="flex items-center gap-1" role="group" aria-label="Filter buildings">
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
                className={`min-h-[36px] px-2.5 font-typewriter text-[11px] uppercase tracking-wider border transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === key
                    ? 'bg-[#651D20] text-[#F2E3C5] border-[#D2B47A]/70'
                    : 'bg-[#160D0A]/75 text-[#D2B47A] border-[#B99254]/30 hover:border-[#B99254]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Map Overlay Toggle (accessible on both mobile and desktop) */}
          <div className="flex items-center gap-1 sm:ml-auto" role="group" aria-label="Map overlay">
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
                className={`min-h-[34px] sm:min-h-[36px] px-2 sm:px-2.5 font-typewriter text-[10px] sm:text-[11px] border transition-colors whitespace-nowrap shrink-0 ${
                  overlay === mode
                    ? 'bg-[#B99254]/25 text-[#F2E3C5] border-[#D2B47A]'
                    : 'bg-transparent text-[#B99254]/80 border-[#B99254]/25 hover:text-[#E7D2AB]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* SVG Vintage 1986 Chicago Atlas Canvas */}
        <div className="relative flex-1 min-h-[320px] overflow-hidden bg-[#261F19]">
          <svg
            data-testid="chicago-atlas-svg"
            viewBox="0 0 1000 1000"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            onDoubleClick={() => handleZoomBy(0.32)}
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

            <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
              {/* Base aged atlas land parchment (dark moody vintage street atlas) */}
              <rect x="-250" y="-250" width="1500" height="1500" fill="#2A2019" />
              <rect x="0" y="0" width="1000" height="1000" fill="url(#atlasGrid)" />

              {/* Lake Michigan (East Shoreline) */}
              <polygon
                points="720,-80 1200,-80 1200,1120 865,1120 830,860 795,620 790,455 760,240"
                fill="#34505B"
              />
              <polygon
                points="720,-80 1200,-80 1200,1120 865,1120 830,860 795,620 790,455 760,240"
                fill="url(#lakeWaves)"
              />
              {/* Shoreline brass border */}
              <polyline
                points="720,-80 760,240 790,455 795,620 830,860 865,1120"
                fill="none"
                stroke="#B99254"
                strokeOpacity="0.65"
                strokeWidth="2.2"
              />
              <text
                x="892"
                y="340"
                fill="#D2B47A"
                fillOpacity="0.55"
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
                  fillOpacity = 0.42;
                } else if (overlay === 'police') {
                  fill = hood.policePresence > 68 ? '#34505B' : hood.policePresence > 50 ? '#4A4336' : '#33261E';
                  fillOpacity = 0.62;
                } else if (overlay === 'offers') {
                  fill = hood.commercialDemand > 75 ? '#414B2A' : '#3A2B20';
                  fillOpacity = 0.55;
                }

                const isSelectedHood = selectedHood?.id === hood.id;
                const pts = hood.polygon.map(([px, py]) => `${px},${py}`).join(' ');

                return (
                  <g
                    key={hood.id}
                    onClick={() => setSelectedHoodId(hood.id)}
                    className="cursor-pointer"
                  >
                    <polygon
                      points={pts}
                      fill={fill}
                      fillOpacity={fillOpacity}
                      stroke={isSelectedHood ? '#EAD29E' : '#B99254'}
                      strokeOpacity={isSelectedHood ? 0.95 : 0.45}
                      strokeWidth={isSelectedHood ? 2.2 : 1.1}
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
                {/* Michigan / State / Halsted / Ashland / Western N-S avenues */}
                <line x1="742" y1="65" x2="778" y2="935" />
                <line x1="650" y1="65" x2="650" y2="935" />
                <line x1="510" y1="80" x2="510" y2="935" />
                <line x1="352" y1="120" x2="352" y2="935" />
                <line x1="210" y1="165" x2="210" y2="935" />
                {/* Fullerton / Division / Madison / Roosevelt / 18th / 31st / 71st E-W */}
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

              {/* Subtle Dark Building Footprints (Revealed cleanly at medium/high zoom) */}
              {zoom >= 1.0 && (
                <g fill="#19110D" fillOpacity="0.55" stroke="#B99254" strokeOpacity="0.14" strokeWidth="0.6">
                  {[
                    [622, 468, 22, 16], [680, 468, 28, 18], [678, 535, 32, 20],
                    [420, 385, 28, 18], [472, 392, 24, 16], [362, 430, 30, 18],
                    [220, 436, 26, 18], [268, 495, 22, 16], [486, 700, 32, 18],
                    [318, 610, 24, 16], [630, 310, 28, 18], [610, 128, 26, 16],
                  ].map(([rx, ry, rw, rh], idx) => (
                    <rect key={idx} x={rx} y={ry} width={rw} height={rh} />
                  ))}
                </g>
              )}

              {/* Faded Vintage District Labels */}
              {Object.values(world.neighborhoods).map((hood) => {
                const org = hood.controllingOrgId ? world.organizations[hood.controllingOrgId] : null;
                return (
                  <g key={`lbl_${hood.id}`} className="pointer-events-none select-none">
                    <text
                      x={hood.labelPos[0]}
                      y={hood.labelPos[1]}
                      textAnchor="middle"
                      fill="#E7D2AB"
                      fillOpacity="0.72"
                      style={{
                        fontFamily: '"Playfair Display", Georgia, serif',
                        fontSize: '15px',
                        fontWeight: 700,
                        letterSpacing: '0.14em',
                      }}
                    >
                      {hood.name.toUpperCase()}
                    </text>
                    {overlay === 'territories' && org && (
                      <text
                        x={hood.labelPos[0]}
                        y={hood.labelPos[1] + 15}
                        textAnchor="middle"
                        fill="#D2B47A"
                        fillOpacity="0.68"
                        style={{
                          fontFamily: '"IBM Plex Mono", monospace',
                          fontSize: '9.5px',
                          letterSpacing: '0.12em',
                        }}
                      >
                        {org.shortName.toUpperCase()}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Interactive Property Markers */}
              {visibleProperties.map((prop) => {
                const isSelected = prop.id === selectedPropertyId;
                const isHome = prop.id === world.player.residencePropertyId;
                const isOwned = prop.ownerId === 'player';
                const hasOffer = Boolean(prop.activeOffer);
                const isOfficial =
                  prop.category === 'precinct' ||
                  prop.category === 'courthouse' ||
                  prop.category === 'prison';

                const pinColor = isSelected
                  ? '#EAD29E'
                  : isOwned
                    ? '#414B2A'
                    : isHome
                      ? '#B99254'
                      : isOfficial
                        ? '#34505B'
                        : hasOffer
                          ? '#651D20'
                          : '#3B2820';

                return (
                  <g
                    key={prop.id}
                    data-map-pin="true"
                    transform={`translate(${prop.x}, ${prop.y})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      openProperty(prop);
                    }}
                    className="cursor-pointer"
                    role="button"
                    tabIndex={0}
                    aria-label={`${prop.name} (${prop.address})`}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openProperty(prop);
                      }
                    }}
                  >
                    {isSelected && (
                      <circle
                        r="19"
                        fill="none"
                        stroke="#EAD29E"
                        strokeWidth="2"
                        strokeDasharray="4 3"
                      />
                    )}
                    <circle
                      r={isSelected ? '13' : isHome || hasOffer ? '11' : '9.5'}
                      fill={pinColor}
                      stroke={isSelected ? '#160D0A' : '#E7D2AB'}
                      strokeWidth={isSelected ? '2.2' : '1.4'}
                    />
                    <text
                      y="3.5"
                      textAnchor="middle"
                      fill={isSelected ? '#160D0A' : '#F2E3C5'}
                      style={{
                        fontFamily: '"IBM Plex Mono", monospace',
                        fontSize: '9px',
                        fontWeight: 700,
                      }}
                    >
                      {isHome
                        ? 'H'
                        : isOwned
                          ? '$'
                          : prop.category === 'precinct'
                            ? 'P'
                            : prop.category === 'prison'
                              ? 'X'
                              : hasOffer
                                ? '!'
                                : '·'}
                    </text>

                    {/* Reveal clean building labels when zoomed in or selected */}
                    {(zoom >= 1.25 || isSelected || isHome) && (
                      <g transform="translate(0, 22)" className="pointer-events-none">
                        <rect
                          x={-(prop.name.length * 3.2 + 7)}
                          y="-9"
                          width={prop.name.length * 6.4 + 14}
                          height="15"
                          fill="#160D0A"
                          fillOpacity="0.88"
                          stroke="#B99254"
                          strokeOpacity={isSelected ? '0.9' : '0.45'}
                          strokeWidth="0.8"
                        />
                        <text
                          y="1.5"
                          textAnchor="middle"
                          fill={isSelected ? '#F2E3C5' : '#E7D2AB'}
                          style={{
                            fontFamily: '"IBM Plex Mono", monospace',
                            fontSize: '8.5px',
                            fontWeight: isSelected ? 600 : 400,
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

          {/* Compact Atlas Zoom & Center Controls (Right Side) */}
          <div className="absolute right-3 top-3 flex flex-col gap-1.5 z-10">
            <button
              type="button"
              onClick={() => handleZoomBy(0.25)}
              aria-label="Zoom in map"
              className="w-10 h-10 bg-[#160D0A]/90 hover:bg-[#24140F] border border-[#B99254]/55 text-[#E7D2AB] flex items-center justify-center"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => handleZoomBy(-0.25)}
              aria-label="Zoom out map"
              className="w-10 h-10 bg-[#160D0A]/90 hover:bg-[#24140F] border border-[#B99254]/55 text-[#E7D2AB] flex items-center justify-center"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleCenterOnPlayer}
              aria-label="Center map on your apartment"
              className="w-10 h-10 bg-[#160D0A]/90 hover:bg-[#24140F] border border-[#B99254]/55 text-[#D2B47A] flex items-center justify-center"
            >
              <Compass className="w-4 h-4" />
            </button>
          </div>

          {/* Subtle Bottom-Left Map Legend & Quick Jump Bar */}
          <div className="absolute left-3 bottom-3 max-w-[82%] bg-[#160D0A]/90 border border-[#B99254]/45 px-3 py-2 text-[11px] font-typewriter text-[#E7D2AB] flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              District: <strong className="text-[#F2E3C5]">{selectedHood?.name}</strong>
            </span>
            <span className="text-[#B99254]/50">·</span>
            <span>Demand {selectedHood?.commercialDemand}/100</span>
            <span className="text-[#B99254]/50">·</span>
            <span>Police {selectedHood?.policePresence}/100</span>
            <span className="text-[#B99254]/50">·</span>
            <button
              type="button"
              onClick={() => {
                const depot = world.properties['prop_west_loop_depot'];
                if (depot) openProperty(depot);
              }}
              className="underline text-[#D2B47A] hover:text-[#F2E3C5]"
            >
              West Loop Depot
            </button>
          </div>
        </div>
      </div>

      {/* Right Desk Folio (Desktop) / Contextual Vintage Paper Bottom Sheet (Mobile) */}
      <aside
        aria-label="Selected Chicago Property Dossier"
        className={`${
          selectedProperty
            ? 'fixed inset-x-0 bottom-[56px] max-h-[58vh] lg:static lg:max-h-none z-20'
            : 'hidden lg:flex'
        } lg:w-[400px] xl:w-[430px] shrink-0 vintage-paper border-t-2 lg:border-t-0 lg:border-l border-[#877C69] flex flex-col overflow-hidden shadow-[0_-10px_30px_rgba(0,0,0,0.6)] lg:shadow-none`}
      >
        {selectedProperty ? (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {/* Subtle mobile sheet brass pull bar */}
            <div className="lg:hidden flex justify-center -mt-1 mb-1" aria-hidden="true">
              <div className="w-12 h-1 bg-[#877C69]/70" />
            </div>
            {/* Property Header */}
            <div className="flex items-start justify-between gap-2 border-b border-[#261B16]/25 pb-3">
              <div>
                <p className="font-typewriter text-[11px] uppercase tracking-[0.16em] text-[#651D20]">
                  {world.neighborhoods[selectedProperty.neighborhoodId]?.name} ·{' '}
                  {selectedProperty.category.replace(/_/g, ' ')}
                </p>
                <h2 className="font-display text-xl font-bold text-[#261B16] leading-tight mt-0.5">
                  {selectedProperty.name}
                </h2>
                <p className="font-typewriter text-xs text-[#261B16]/75 mt-0.5">
                  {selectedProperty.address}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectProperty(null)}
                aria-label="Close property dossier"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#261B16] hover:bg-[#261B16]/10 border border-[#261B16]/25"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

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
                <span className="text-[10px] text-[#261B16]/70 block truncate" title={obligations.label}>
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
              const qty = reviewingOfferQty ?? defaultQty;
              const totalCost = qty * offer.unitPriceCents;

              return (
                <div className="bg-[#F2E3C5] border border-[#261B16]/35 p-3.5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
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
                    <span className="font-typewriter text-sm font-semibold text-[#261B16] tabular-nums">
                      {formatCents(offer.unitPriceCents)}/{comm.unitLabel}
                    </span>
                  </div>

                  <p className="text-xs italic text-[#261B16]/80">"{offer.note}"</p>

                  {reviewingOfferQty === null ? (
                    <button
                      type="button"
                      onClick={() => setReviewingOfferQty(defaultQty)}
                      className="w-full min-h-[44px] bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] font-display tracking-[0.14em] text-xs font-semibold transition-colors"
                    >
                      REVIEW OFFER ({formatCents(defaultQty * offer.unitPriceCents)})
                    </button>
                  ) : (
                    <div className="space-y-3 pt-2 border-t border-[#261B16]/25">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="offer-qty" className="font-typewriter text-xs text-[#261B16]">
                          Quantity ({comm.unitLabel}s):
                        </label>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setReviewingOfferQty(Math.max(1, qty - 1))}
                            aria-label="Decrease quantity"
                            className="w-8 h-8 border border-[#261B16]/45 bg-[#E7D2AB] font-typewriter text-sm"
                          >
                            −
                          </button>
                          <input
                            id="offer-qty"
                            type="number"
                            min={1}
                            max={offer.quantityAvailable}
                            value={qty}
                            onChange={(e) =>
                              setReviewingOfferQty(
                                Math.max(1, Math.min(offer.quantityAvailable, Number(e.target.value) || 1))
                              )
                            }
                            className="w-12 h-8 text-center bg-[#F2E3C5] border border-[#261B16]/45 font-typewriter text-xs tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setReviewingOfferQty(Math.min(offer.quantityAvailable, qty + 1))
                            }
                            aria-label="Increase quantity"
                            className="w-8 h-8 border border-[#261B16]/45 bg-[#E7D2AB] font-typewriter text-sm"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      {/* Exact Financial Pre-Confirmation Forecast (Unified Obligations + Handling Time) */}
                      {activeOfferForecast && (
                        <div className="bg-[#E7D2AB]/85 border border-[#261B16]/30 p-2.5 font-typewriter text-xs space-y-1">
                          <div className="flex justify-between">
                            <span>Cash on hand</span>
                            <span className="tabular-nums">{formatCents(activeOfferForecast.cashOnHandCents)}</span>
                          </div>
                          {activeOfferForecast.obligationBreakdown.items.map((item, idx) => (
                            <div key={`${item.category}_${idx}`} className="flex justify-between text-[11px] text-[#8B211F]/90">
                              <span>{item.label}</span>
                              <span className="tabular-nums">-{formatCents(item.amountCents)}</span>
                            </div>
                          ))}
                          <div className="flex justify-between text-[#8B211F]">
                            <span>Offer total ({qty}x)</span>
                            <span className="tabular-nums">-{formatCents(activeOfferForecast.purchaseCostCents)}</span>
                          </div>
                          <div className="flex justify-between text-[#261B16]/75 text-[11px]">
                            <span>Loading & handling time</span>
                            <span className="tabular-nums">
                              {getTradeHandlingMinutes(
                                world.player.currentNeighborhoodId,
                                selectedProperty.neighborhoodId
                              )}{' '}
                              min
                            </span>
                          </div>
                          <div className="flex justify-between border-t border-[#261B16]/30 pt-1 font-semibold">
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
                            <p key={idx} className="text-[11px] text-[#8B211F] pt-1 leading-snug">
                              {w}
                            </p>
                          ))}
                        </div>
                      )}

                      {offer.side === 'buy_from_player' && (
                        <div className="bg-[#E7D2AB]/85 border border-[#261B16]/30 p-2.5 font-typewriter text-xs space-y-1">
                          <div className="flex justify-between">
                            <span>Your stock in storage</span>
                            <span className="tabular-nums">{playerOwnedQtyOfOffer} {comm.unitLabel}(s)</span>
                          </div>
                          <div className="flex justify-between text-[#261B16]/75 text-[11px]">
                            <span>Loading & handling time</span>
                            <span className="tabular-nums">
                              {getTradeHandlingMinutes(
                                world.player.currentNeighborhoodId,
                                selectedProperty.neighborhoodId
                              )}{' '}
                              min
                            </span>
                          </div>
                          <div className="flex justify-between text-[#414B2A] font-semibold">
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
                          className="min-h-[44px] px-3 py-2 bg-[#414B2A] hover:bg-[#333C20] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                        >
                          {offer.side === 'sell_to_player' ? 'Pay Cash Now' : 'Sell Stock Now'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onNegotiatePropertyOffer(selectedProperty.id, qty);
                            setReviewingOfferQty(null);
                          }}
                          className="min-h-[44px] px-3 py-2 bg-[#24140F] hover:bg-[#3A2118] text-[#D2B47A] border border-[#B99254]/60 font-typewriter text-xs uppercase tracking-wider"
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
                    className="min-h-[44px] px-3 bg-[#24140F] hover:bg-[#361E16] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                  >
                    Rest 8 Hours
                  </button>
                  <button
                    type="button"
                    onClick={() => onAdvanceTimeHours(2)}
                    className="min-h-[44px] px-3 bg-[#E7D2AB] hover:bg-[#DFC495] text-[#261B16] border border-[#261B16]/40 font-typewriter text-xs uppercase tracking-wider"
                  >
                    Pass 2 Hours
                  </button>
                </div>
              </div>
            )}

            {/* Legitimate Employment Shift / Application */}
            {selectedProperty.jobOpening && (
              <div className="bg-[#F2E3C5] border border-[#261B16]/30 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-sm text-[#261B16] flex items-center gap-1.5">
                    <Briefcase className="w-4 h-4 text-[#651D20]" />
                    {selectedProperty.jobOpening.title}
                  </span>
                  <span className="font-typewriter text-xs font-semibold text-[#414B2A] tabular-nums">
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
                    className="w-full min-h-[44px] bg-[#414B2A] hover:bg-[#333C20] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                  >
                    Clock In & Work Shift ({selectedProperty.jobOpening.shiftHours}h)
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onApplyForJob(selectedProperty.id)}
                    className="w-full min-h-[44px] bg-[#24140F] hover:bg-[#3A2118] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
                  >
                    Apply for Position
                  </button>
                )}
              </div>
            )}

            {/* Property / Business Acquisition */}
            {selectedProperty.forSale && selectedProperty.ownerId !== 'player' && (
              <div className="bg-[#F2E3C5] border border-[#261B16]/35 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-sm text-[#261B16] flex items-center gap-1.5">
                    <Store className="w-4 h-4 text-[#651D20]" />
                    Commercial Deed Available
                  </span>
                  <span className="font-typewriter text-xs font-semibold text-[#261B16] tabular-nums">
                    {formatCents(selectedProperty.valueCents)}
                  </span>
                </div>
                <p className="text-xs text-[#261B16]/80">
                  Adds +{selectedProperty.storageCapacity} storage units and daily business income managed from the Ledger.
                </p>
                <button
                  type="button"
                  onClick={() => onPurchaseProperty(selectedProperty.id)}
                  className="w-full min-h-[44px] bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] font-typewriter text-xs uppercase tracking-wider"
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
                className="w-full min-h-[44px] px-3 py-2 border border-[#261B16]/40 bg-[#E7D2AB] hover:bg-[#DFC495] text-[#261B16] font-typewriter text-xs flex items-center justify-between"
              >
                <span>
                  On-Site Contact: {world.npcs[selectedProperty.managerNpcId].firstName}{' '}
                  {world.npcs[selectedProperty.managerNpcId].lastName}
                </span>
                <span className="underline text-[#651D20]">Open Dossier</span>
              </button>
            )}
          </div>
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
                  <span className="font-semibold text-[#414B2A] tabular-nums">{selectedHood.commercialDemand}/100</span>
                </div>
                <div>
                  <span className="text-[10px] uppercase text-[#261B16]/65 block">Police Presence</span>
                  <span className="font-semibold text-[#34505B] tabular-nums">{selectedHood.policePresence}/100</span>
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
                    onClick={() => openProperty(prop)}
                    className="w-full py-2.5 px-1 text-left hover:bg-[#261B16]/5 flex items-center justify-between gap-2 transition-colors"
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
      </aside>
    </div>
  );
}
