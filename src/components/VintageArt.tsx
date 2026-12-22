/**
 * Bespoke Inline SVG Vintage Artwork, MADE Crest Lockup,
 * Polaroid Portraits, Building Engravings, and Brass Line-Art Nav Icons.
 */

import React from 'react';
import { GENERATED_ASSETS } from '../core/config';

export function MadeLogoSvg({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const heightClass = size === 'lg' ? 'h-16 sm:h-20' : size === 'sm' ? 'h-8' : 'h-10';
  return (
    <svg
      viewBox="0 0 280 76"
      className={`${heightClass} w-auto select-none`}
      role="img"
      aria-label="MADE — Chicago 1986"
    >
      <defs>
        <linearGradient id="brassInk" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#EAD29E" />
          <stop offset="52%" stopColor="#B99254" />
          <stop offset="100%" stopColor="#856332" />
        </linearGradient>
      </defs>
      {/* Top ornamental brass hairline rule */}
      <line x1="22" y1="8" x2="112" y2="8" stroke="#B99254" strokeWidth="1" strokeOpacity="0.65" />
      <polygon points="140,3 145,8 140,13 135,8" fill="#B99254" />
      <line x1="168" y1="8" x2="258" y2="8" stroke="#B99254" strokeWidth="1" strokeOpacity="0.65" />

      {/* Main engraved serif MADE title */}
      <text
        x="140"
        y="56"
        textAnchor="middle"
        fill="url(#brassInk)"
        style={{
          fontFamily: '"Playfair Display", Georgia, serif',
          fontWeight: 700,
          fontSize: '50px',
          letterSpacing: '0.2em',
        }}
      >
        MADE
      </text>

      {/* Subtle bottom hairline */}
      <line x1="48" y1="68" x2="232" y2="68" stroke="#B99254" strokeWidth="0.9" strokeOpacity="0.55" />
    </svg>
  );
}

export function NavIconCity({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 28 28" className="w-6 h-6" fill="none" aria-hidden="true">
      <path
        d="M3 24H25M5 24V13H9V24M10 24V6L12.5 4L15 6V24M16 24V10H20V24M21 24V15H24V24M12.5 1V4M12 10H13M12 14H13M12 18H13"
        stroke={active ? '#EAD29E' : '#A9926E'}
        strokeWidth={active ? '1.6' : '1.3'}
        strokeLinecap="square"
      />
    </svg>
  );
}

export function NavIconLedger({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 28 28" className="w-6 h-6" fill="none" aria-hidden="true">
      <path
        d="M14 7C11.5 5.4 7.5 5 4 6V21C7.5 20 11.5 20.4 14 22M14 7C16.5 5.4 20.5 5 24 6V21C20.5 20 16.5 20.4 14 22M14 7V22M7 10H11M7 14H11M17 10H21M17 14H21M17 17.5H20"
        stroke={active ? '#EAD29E' : '#A9926E'}
        strokeWidth={active ? '1.6' : '1.3'}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function NavIconPeople({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 28 28" className="w-6 h-6" fill="none" aria-hidden="true">
      <circle cx="14" cy="9.5" r="3.4" stroke={active ? '#EAD29E' : '#A9926E'} strokeWidth={active ? '1.6' : '1.3'} />
      <path
        d="M7.5 22.5C7.5 18.6 10.4 16 14 16C17.6 16 20.5 18.6 20.5 22.5"
        stroke={active ? '#EAD29E' : '#A9926E'}
        strokeWidth={active ? '1.6' : '1.3'}
        strokeLinecap="round"
      />
      <circle cx="6.8" cy="11.5" r="2.2" stroke={active ? '#EAD29E' : '#A9926E'} strokeWidth="1.2" />
      <path d="M3 21.5C3.2 18.8 4.8 17.2 7 16.8" stroke={active ? '#EAD29E' : '#A9926E'} strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="21.2" cy="11.5" r="2.2" stroke={active ? '#EAD29E' : '#A9926E'} strokeWidth="1.2" />
      <path d="M25 21.5C24.8 18.8 23.2 17.2 21 16.8" stroke={active ? '#EAD29E' : '#A9926E'} strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

export function NavIconLife({ active }: { active: boolean }) {
  return (
    <svg viewBox="0 0 28 28" className="w-6 h-6" fill="none" aria-hidden="true">
      <path
        d="M6 6H22L14 15.5L6 6ZM14 15.5V23M9.5 23H18.5M10.5 9.5H17.5"
        stroke={active ? '#EAD29E' : '#A9926E'}
        strokeWidth={active ? '1.6' : '1.3'}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function EnvelopeIcon({ hasUnread }: { hasUnread: boolean }) {
  return (
    <svg viewBox="0 0 26 20" className="w-6 h-5" fill="none" aria-hidden="true">
      <rect
        x="1.5"
        y="1.5"
        width="23"
        height="17"
        rx="1.5"
        fill={hasUnread ? '#361B15' : 'transparent'}
        stroke={hasUnread ? '#EAD29E' : '#B99254'}
        strokeWidth="1.4"
      />
      <path
        d="M2.5 3L13 11.2L23.5 3"
        stroke={hasUnread ? '#EAD29E' : '#B99254'}
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Vintage Polaroid Character Portrait using our generated 1986 film photography
 * or tailored sepia ink dossier engravings for secondary cast members.
 */
export function VintagePortrait({
  portraitKey,
  name,
  size = 'md',
}: {
  portraitKey: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [imgFailed, setImgFailed] = React.useState(false);

  const photoSrc =
    portraitKey === 'boss'
      ? GENERATED_ASSETS.portraitBoss
      : portraitKey === 'broker'
        ? GENERATED_ASSETS.portraitBroker
        : portraitKey === 'detective'
          ? GENERATED_ASSETS.portraitDetective
          : null;

  const boxSize =
    size === 'sm' ? 'w-12 h-14' : size === 'lg' ? 'w-28 h-32' : 'w-20 h-24';

  const initials = name
    .split(' ')
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <div
      className={`${boxSize} shrink-0 bg-[#F2E3C5] p-1 pb-2.5 shadow-[0_3px_10px_rgba(22,13,10,0.45)] border border-[#877C69]/55 flex flex-col`}
    >
      <div className="relative flex-1 w-full overflow-hidden bg-[#2A1D17] border border-[#261B16]/40">
        {photoSrc && !imgFailed ? (
          <img
            src={photoSrc}
            alt={`Portrait of ${name}`}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-top sepia-[0.18] contrast-[1.05]"
          />
        ) : (
          <svg
            viewBox="0 0 100 110"
            className="w-full h-full"
            aria-label={`Dossier silhouette for ${name}`}
          >
            <rect width="100" height="110" fill="#2A1E18" />
            <rect x="4" y="4" width="92" height="102" fill="none" stroke="#B99254" strokeOpacity="0.3" strokeWidth="1" />
            {portraitKey === 'silhouette_fedora' && (
              <>
                <ellipse cx="50" cy="31" rx="26" ry="5" fill="#160D0A" />
                <path d="M33 30 Q50 13 67 30 Z" fill="#160D0A" />
              </>
            )}
            <circle cx="50" cy="44" r="14" fill="#D2B47A" fillOpacity="0.72" />
            <path
              d={
                portraitKey === 'silhouette_woman'
                  ? 'M22 106 C24 76 35 66 50 66 C65 66 76 76 78 106 Z'
                  : 'M18 106 C20 72 32 64 50 64 C68 64 80 72 82 106 Z'
              }
              fill="#18100C"
            />
            {portraitKey !== 'silhouette_woman' && (
              <path d="M45 64 L50 86 L55 64 Z" fill="#651D20" />
            )}
            <text
              x="50"
              y="100"
              textAnchor="middle"
              fill="#B99254"
              style={{ fontSize: '10px', fontFamily: '"IBM Plex Mono", monospace', letterSpacing: '0.15em' }}
            >
              {initials}
            </text>
          </svg>
        )}
      </div>
    </div>
  );
}

/**
 * Vintage 1986 Architectural Illustration / Photo for Property Bottom Sheets.
 */
export function VintagePropertyPhoto({
  imageKey,
  name,
  category,
}: {
  imageKey: string;
  name: string;
  category: string;
}) {
  const [imgFailed, setImgFailed] = React.useState(false);

  if (imageKey === 'depot' && !imgFailed) {
    return (
      <div className="relative w-full h-36 sm:h-40 overflow-hidden border border-[#261B16]/45 bg-[#24140F]">
        <img
          src={GENERATED_ASSETS.propertyDepot}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover sepia-[0.15] contrast-[1.06]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#160D0A]/75 via-transparent to-transparent" />
        <span className="absolute bottom-2 left-2.5 text-[11px] font-typewriter tracking-wider uppercase text-[#F2E3C5]">
          Chicago Archival Plate · 1986
        </span>
      </div>
    );
  }

  // Bespoke vintage architectural ink engraving for other building categories
  return (
    <div className="relative w-full h-32 sm:h-36 overflow-hidden border border-[#261B16]/45 bg-[#2B1F19]">
      <svg viewBox="0 0 360 130" className="w-full h-full" role="img" aria-label={`Architectural plate of ${name}`}>
        <rect width="360" height="130" fill="#2A1D17" />
        <rect x="0" y="96" width="360" height="34" fill="#1D130E" />
        {/* Sky crosshatch */}
        <line x1="0" y1="22" x2="360" y2="22" stroke="#D2B47A" strokeOpacity="0.1" />
        <line x1="0" y1="42" x2="360" y2="42" stroke="#D2B47A" strokeOpacity="0.08" />
        {/* Background buildings */}
        <rect x="18" y="42" width="54" height="58" fill="#1F1510" stroke="#B99254" strokeOpacity="0.3" />
        <rect x="288" y="34" width="56" height="66" fill="#1F1510" stroke="#B99254" strokeOpacity="0.3" />
        {/* Primary focal building */}
        <rect x="86" y="24" width="188" height="76" fill="#3B271E" stroke="#D2B47A" strokeWidth="1.2" />
        <rect x="82" y="20" width="196" height="6" fill="#651D20" stroke="#D2B47A" strokeWidth="0.9" />
        {/* Windows grid */}
        {[104, 136, 168, 200, 232].map((wx) => (
          <g key={wx}>
            <rect x={wx} y="34" width="20" height="22" fill="#E7D2AB" fillOpacity="0.22" stroke="#B99254" strokeWidth="0.8" />
            <rect x={wx} y="64" width="20" height="18" fill="#E7D2AB" fillOpacity="0.16" stroke="#B99254" strokeWidth="0.8" />
          </g>
        ))}
        {/* Entryway awning */}
        <polygon points="148,84 212,84 218,98 142,98" fill="#651D20" stroke="#D2B47A" strokeWidth="0.8" />
        <text
          x="180"
          y="118"
          textAnchor="middle"
          fill="#D2B47A"
          style={{ fontSize: '10px', fontFamily: '"IBM Plex Mono", monospace', letterSpacing: '0.16em' }}
        >
          {category.replace(/_/g, ' ').toUpperCase()} · CHICAGO 1986
        </text>
      </svg>
    </div>
  );
}
