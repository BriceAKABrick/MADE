/**
 * Character Creation — Vintage 1986 Personal Dossier Intake Document
 * Six balanced backgrounds, 12 Chicago neighborhoods, portrait choice, and real validation.
 */

import React, { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { BACKGROUNDS, STRENGTH_TRAITS, WEAKNESS_TRAITS } from '../core/config';
import { formatCents } from '../core/money';
import type { BackgroundId, Gender, NeighborhoodId } from '../core/types';
import type { CharacterCreationInput } from '../core/worldGen';
import { VintagePortrait } from './VintageArt';

const NEIGHBORHOOD_OPTIONS: Array<{ id: NeighborhoodId; label: string; rentNote: string }> = [
  { id: 'west_loop', label: 'West Loop', rentNote: '$46/day · Freight & Depots' },
  { id: 'little_italy', label: 'Little Italy', rentNote: '$42/day · Taylor Street' },
  { id: 'bridgeport', label: 'Bridgeport', rentNote: '$39/day · Docks & Unions' },
  { id: 'pilsen', label: 'Pilsen', rentNote: '$34/day · Garages & Grocers' },
  { id: 'wicker_park', label: 'Wicker Park', rentNote: '$38/day · Independent Strip' },
  { id: 'the_loop', label: 'The Loop', rentNote: '$78/day · Financial District' },
  { id: 'chinatown', label: 'Chinatown', rentNote: '$44/day · Dry Goods Exchange' },
  { id: 'near_north', label: 'Near North Side', rentNote: '$72/day · Rush Street' },
  { id: 'lincoln_park', label: 'Lincoln Park', rentNote: '$65/day · Lakefront' },
  { id: 'humboldt_park', label: 'Humboldt Park', rentNote: '$31/day · Affordable West Side' },
  { id: 'back_of_yards', label: 'Back of the Yards', rentNote: '$29/day · Stockyard Lofts' },
  { id: 'south_shore', label: 'South Shore', rentNote: '$35/day · 71st St Strip' },
];

const PORTRAIT_CHOICES = [
  { id: 'broker', label: 'West Loop Tweed' },
  { id: 'boss', label: 'Charcoal Fedora' },
  { id: 'silhouette_suit', label: 'Classic Suit' },
  { id: 'silhouette_woman', label: 'Tailored Coat' },
];

interface CharacterCreationProps {
  continuingWorldDay?: number | null;
  onBack: () => void;
  onComplete: (input: CharacterCreationInput) => void;
}

export function CharacterCreation({
  continuingWorldDay,
  onBack,
  onComplete,
}: CharacterCreationProps) {
  const [firstName, setFirstName] = useState(continuingWorldDay ? 'Elena' : 'Vincent');
  const [lastName, setLastName] = useState(continuingWorldDay ? 'Marchetti' : 'Bellucci');
  const [nickname, setNickname] = useState(continuingWorldDay ? 'Ellie' : 'Vinny');
  const [gender, setGender] = useState<Gender>('Male');
  const [age, setAge] = useState(28);
  const [backgroundId, setBackgroundId] = useState<BackgroundId>('bookkeeper');
  const [homeNeighborhoodId, setHomeNeighborhoodId] = useState<NeighborhoodId>('west_loop');
  const [strengthTrait, setStrengthTrait] = useState<string>(STRENGTH_TRAITS[0]);
  const [weaknessTrait, setWeaknessTrait] = useState<string>(WEAKNESS_TRAITS[0]);
  const [portraitId, setPortraitId] = useState<string>('broker');
  const [error, setError] = useState<string | null>(null);

  const selectedBg = BACKGROUNDS[backgroundId];

  const handleSelectBackground = (id: BackgroundId) => {
    setBackgroundId(id);
    setHomeNeighborhoodId(BACKGROUNDS[id].defaultNeighborhood);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim()) {
      setError('First name and surname are required on your Cook County personal dossier.');
      return;
    }
    if (age < 21 || age > 60) {
      setError('Starting adult age must be between 21 and 60.');
      return;
    }
    setError(null);
    onComplete({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      nickname: nickname.trim(),
      gender,
      age,
      backgroundId,
      homeNeighborhoodId,
      strengthTrait,
      weaknessTrait,
      portraitId,
    });
  };

  return (
    <div className="min-h-[100dvh] w-full overflow-x-hidden vintage-leather px-3.5 sm:px-8 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] overflow-y-auto">
      <div className="max-w-4xl mx-auto">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] px-3 py-2 flex items-center gap-2 text-xs font-typewriter tracking-wider uppercase text-[#D2B47A] hover:text-[#F2E3C5] border border-[#B99254]/35 bg-[#160D0A]/65"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>{continuingWorldDay ? 'Cancel Retirement' : 'Return to Title'}</span>
          </button>
          <span className="font-typewriter text-[11px] sm:text-xs text-[#B99254] tracking-widest uppercase">
            {continuingWorldDay
              ? `Persistent Chicago · Day ${continuingWorldDay}`
              : 'Form 86-A · Cook County Personal Intake'}
          </span>
        </div>

        {continuingWorldDay && (
          <div className="mb-4 px-4 py-3 bg-[#24140F] border border-[#D2B47A]/60 text-[#F2E3C5] font-typewriter text-xs">
            Continuing in the same living Chicago (Day {continuingWorldDay}). Your previous life will be archived to the Hall of Records while all families, markets, properties, and newspaper editions remain intact.
          </div>
        )}

        {/* Aged Paper Dossier Form */}
        <form
          onSubmit={handleSubmit}
          className="vintage-paper border border-[#877C69] shadow-[0_14px_40px_rgba(0,0,0,0.6)] p-5 sm:p-8"
        >
          {/* Document Header */}
          <div className="border-b-2 border-[#261B16] pb-4 mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="font-typewriter text-xs tracking-[0.2em] uppercase text-[#651D20]">
                Chicago, Illinois · October 14, 1986
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#261B16] mt-1">
                Personal Information Dossier
              </h1>
              <p className="text-xs sm:text-sm text-[#261B16]/75 mt-1">
                You enter Chicago as an unaffiliated civilian. Your name, background, and discipline shape what comes next.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <VintagePortrait
                portraitKey={portraitId}
                name={`${firstName || 'New'} ${lastName || 'Citizen'}`}
                size="md"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 p-3 border border-[#8B211F] bg-[#8B211F]/10 text-[#8B211F] text-sm font-typewriter"
            >
              {error}
            </div>
          )}

          {/* Section 1: Identity & Portrait */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pb-6 border-b border-[#261B16]/20">
            <div>
              <label htmlFor="char-first" className="block font-typewriter text-xs uppercase text-[#261B16]/75 mb-1">
                First Name *
              </label>
              <input
                id="char-first"
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                maxLength={24}
                className="w-full min-h-[44px] px-3 bg-[#F2E3C5] border border-[#261B16]/45 text-[#261B16] font-serif-body text-sm focus:border-[#651D20] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="char-last" className="block font-typewriter text-xs uppercase text-[#261B16]/75 mb-1">
                Surname *
              </label>
              <input
                id="char-last"
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                maxLength={24}
                className="w-full min-h-[44px] px-3 bg-[#F2E3C5] border border-[#261B16]/45 text-[#261B16] font-serif-body text-sm focus:border-[#651D20] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="char-nick" className="block font-typewriter text-xs uppercase text-[#261B16]/75 mb-1">
                Street Nickname
              </label>
              <input
                id="char-nick"
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                maxLength={18}
                placeholder="Optional"
                className="w-full min-h-[44px] px-3 bg-[#F2E3C5] border border-[#261B16]/45 text-[#261B16] font-serif-body text-sm focus:border-[#651D20] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="char-gender" className="block font-typewriter text-xs uppercase text-[#261B16]/75 mb-1">
                  Gender
                </label>
                <select
                  id="char-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as Gender)}
                  className="w-full min-h-[44px] px-2 bg-[#F2E3C5] border border-[#261B16]/45 text-[#261B16] font-typewriter text-xs"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </select>
              </div>
              <div>
                <label htmlFor="char-age" className="block font-typewriter text-xs uppercase text-[#261B16]/75 mb-1">
                  Age
                </label>
                <input
                  id="char-age"
                  type="number"
                  min={21}
                  max={60}
                  value={age}
                  onChange={(e) => setAge(Number(e.target.value))}
                  className="w-full min-h-[44px] px-2 bg-[#F2E3C5] border border-[#261B16]/45 text-[#261B16] font-typewriter text-sm tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Portrait Style Selector */}
          <div className="py-5 border-b border-[#261B16]/20">
            <span className="block font-typewriter text-xs uppercase text-[#261B16]/75 mb-2">
              Dossier Photograph Plate
            </span>
            <div className="flex flex-wrap gap-2">
              {PORTRAIT_CHOICES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPortraitId(p.id)}
                  className={`min-h-[44px] px-3.5 py-2 font-typewriter text-xs border transition-colors ${
                    portraitId === p.id
                      ? 'bg-[#24140F] text-[#F2E3C5] border-[#24140F]'
                      : 'bg-[#F2E3C5]/80 text-[#261B16] border-[#261B16]/35 hover:border-[#261B16]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Section 2: Six Balanced Backgrounds */}
          <div className="py-6 border-b border-[#261B16]/20">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
              <h2 className="font-display text-lg font-bold text-[#261B16]">
                Select Background
              </h2>
              <span className="font-typewriter text-xs text-[#651D20]">
                Starting Cash: {formatCents(selectedBg.startingCashCents)}
                {selectedBg.startingDebtCents > 0
                  ? ` · Existing Debt: ${formatCents(selectedBg.startingDebtCents)}`
                  : ' · Debt Free'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {(Object.keys(BACKGROUNDS) as BackgroundId[]).map((bgKey) => {
                const bg = BACKGROUNDS[bgKey];
                const active = backgroundId === bgKey;
                return (
                  <button
                    key={bgKey}
                    type="button"
                    onClick={() => handleSelectBackground(bgKey)}
                    className={`p-3.5 text-left border transition-colors flex flex-col justify-between ${
                      active
                        ? 'bg-[#24140F] text-[#F2E3C5] border-[#651D20] shadow-[0_4px_12px_rgba(22,13,10,0.3)]'
                        : 'bg-[#F2E3C5]/85 text-[#261B16] border-[#261B16]/30 hover:border-[#261B16]/75'
                    }`}
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-display font-bold text-sm">{bg.title}</span>
                        <span
                          className={`font-typewriter text-xs font-semibold tabular-nums ${
                            active ? 'text-[#D2B47A]' : 'text-[#414B2A]'
                          }`}
                        >
                          {formatCents(bg.startingCashCents)}
                        </span>
                      </div>
                      <p className={`text-xs mt-2 leading-snug ${active ? 'text-[#E7D2AB]/90' : 'text-[#261B16]/80'}`}>
                        + {bg.advantages}
                      </p>
                      <p className={`text-xs mt-1 leading-snug ${active ? 'text-[#D2B47A]/80' : 'text-[#8B211F]/90'}`}>
                        − {bg.disadvantages}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Section 3: Neighborhood & Temperament */}
          <div className="py-6 grid grid-cols-1 md:grid-cols-3 gap-4 border-b border-[#261B16]/20">
            <div>
              <label htmlFor="char-hood" className="block font-typewriter text-xs uppercase text-[#261B16]/75 mb-1">
                Starting Neighborhood
              </label>
              <select
                id="char-hood"
                value={homeNeighborhoodId}
                onChange={(e) => setHomeNeighborhoodId(e.target.value as NeighborhoodId)}
                className="w-full min-h-[44px] px-3 bg-[#F2E3C5] border border-[#261B16]/45 text-[#261B16] font-typewriter text-xs"
              >
                {NEIGHBORHOOD_OPTIONS.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.label} ({n.rentNote})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="char-strength" className="block font-typewriter text-xs uppercase text-[#261B16]/75 mb-1">
                Personal Strength
              </label>
              <select
                id="char-strength"
                value={strengthTrait}
                onChange={(e) => setStrengthTrait(e.target.value)}
                className="w-full min-h-[44px] px-3 bg-[#F2E3C5] border border-[#261B16]/45 text-[#261B16] font-typewriter text-xs"
              >
                {STRENGTH_TRAITS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="char-weakness" className="block font-typewriter text-xs uppercase text-[#261B16]/75 mb-1">
                Personal Weakness
              </label>
              <select
                id="char-weakness"
                value={weaknessTrait}
                onChange={(e) => setWeaknessTrait(e.target.value)}
                className="w-full min-h-[44px] px-3 bg-[#F2E3C5] border border-[#261B16]/45 text-[#261B16] font-typewriter text-xs"
              >
                {WEAKNESS_TRAITS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Submit Row */}
          <div className="pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <p className="font-typewriter text-xs text-[#261B16]/75">
              World generates deterministically with 12 neighborhoods, 5 families, 32+ NPCs, and live markets.
            </p>
            <button
              type="submit"
              className="w-full sm:w-auto min-h-[50px] px-7 py-3 bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] border border-[#261B16] font-display tracking-[0.14em] text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              BEGIN LIFE IN CHICAGO
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
