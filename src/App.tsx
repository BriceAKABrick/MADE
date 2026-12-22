/**
 * MADE — Chicago 1986 (Alpha 0.1)
 * Main Application Shell, Authoritative State Controller & Persistence Bridge.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BottomNav, type MainTab } from './components/BottomNav';
import { CharacterCreation } from './components/CharacterCreation';
import { CityMapScreen } from './components/CityMapScreen';
import { LedgerScreen } from './components/LedgerScreen';
import { LifeScreen } from './components/LifeScreen';
import { InboxModal, NewspaperModal, SettingsModal } from './components/Modals';
import { PeopleScreen } from './components/PeopleScreen';
import { PrisonScreen } from './components/PrisonScreen';
import { TitleScreen } from './components/TitleScreen';
import { TopHeader } from './components/TopHeader';
import { TutorialGuide } from './components/TutorialGuide';
import { audioEngine } from './core/audio';
import { acceptContractFromNpc, completeContract } from './core/contracts';
import {
  acceptEmployment,
  buyCommodity,
  buyPossession,
  changeHousingTier,
  contributeBusinessCapital,
  payFamilyKickUp,
  purchaseProperty,
  repayDebt,
  restockPlayerBusiness,
  sellCommodity,
  sellPossession,
  transferBankFunds,
  withdrawBusinessFunds,
  workCurrentShift,
} from './core/economy';
import { getMarketBuyQuoteCents, getMarketSellQuoteCents } from './core/money';
import {
  converseWithNPC,
  evaluateNegotiationMove,
  requestFamilyAdvancement,
  startNegotiation,
} from './core/npcEngine';
import {
  defaultSaveCoordinator,
  type SaveCoordinatorStatus,
} from './core/saveCoordinator';
import {
  advanceSimulationTime,
  continueNewCharacterInExistingWorld,
  performPrisonRoutine,
  postBail,
  restAtApartment,
  retainDefenseAttorney,
  trainSkill,
} from './core/simulation';
import {
  cloneWorldState,
  runPassiveSimulationTick,
  runSafeOfflineCatchUp,
  SimulationClockController,
} from './core/simulationClock';
import type { CommodityId, HousingTierId, NegotiationSession, WorldState } from './core/types';
import { setTutorialVisible } from './core/tutorial';
import { type CharacterCreationInput, createNewWorld } from './core/worldGen';

type AppScreen = 'title' | 'character_creation' | 'playing';

export default function App() {
  const [saveStatus, setSaveStatus] = useState<SaveCoordinatorStatus>(() =>
    defaultSaveCoordinator.getStatus()
  );
  const [isLoadingSave, setIsLoadingSave] = useState(true);
  const [savedWorld, setSavedWorld] = useState<WorldState | null>(null);
  const [screen, setScreen] = useState<AppScreen>('title');
  const [world, setWorld] = useState<WorldState | null>(null);

  const worldRef = useRef<WorldState | null>(world);
  worldRef.current = world;
  const screenRef = useRef<AppScreen>(screen);
  screenRef.current = screen;
  const clockRef = useRef<SimulationClockController | null>(null);
  const hasBootstrappedRef = useRef(false);

  const [activeTab, setActiveTab] = useState<MainTab>('city');
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 1024 ? 'prop_west_loop_depot' : null
  );
  const [selectedNpcId, setSelectedNpcId] = useState<string | null>('npc_romano_broker');
  const [activeNegotiation, setActiveNegotiation] = useState<NegotiationSession | null>(null);
  const [lastDialogueNote, setLastDialogueNote] = useState<string | null>(null);
  const [showNewspaper, setShowNewspaper] = useState(false);
  const [showInbox, setShowInbox] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [isSuccessionMode, setIsSuccessionMode] = useState(false);
  const [muted, setMuted] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    text: string;
    tone: 'info' | 'success' | 'error';
  } | null>(null);

  // Mirror state machine to document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state =
      screen === 'title' ? 'title' : showSettings ? 'paused' : 'playing';
  }, [screen, showSettings]);

  // Configure procedural audio engine
  useEffect(() => {
    audioEngine.configure({ muted, sfxVolume: 0.55 });
  }, [muted]);

  // Show feedback banner briefly (never render empty toast strips)
  const showToast = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    if (!text || !text.trim()) return;
    setFeedbackBanner({ text: text.trim(), tone });
  }, []);

  useEffect(() => {
    if (!feedbackBanner) return;
    const t = window.setTimeout(() => setFeedbackBanner(null), 5200);
    return () => window.clearTimeout(t);
  }, [feedbackBanner]);

  // A boolean, not the summary object: every tick clones the world, so the object is always "new".
  const hasReturnSummary = Boolean(world?.pendingReturnSummary);

  // Open Inbox automatically if returning after offline progression produced a "WHILE YOU WERE AWAY" summary
  useEffect(() => {
    if (screen === 'playing' && hasReturnSummary) {
      setShowInbox(true);
    }
  }, [screen, hasReturnSummary]);

  // Synchronous atomic state mutation + async persistence bridge.
  // Critical player actions trigger immediate serialized save; routine actions can debounce.
  const mutateWorld = useCallback(
    (mutator: (draft: WorldState) => void, options?: { immediateSave?: boolean }) => {
      const current = worldRef.current;
      if (!current) return;
      const draft = cloneWorldState(current);
      mutator(draft);
      draft.lastRealTickEpochMs = Date.now();
      worldRef.current = draft;
      setWorld(draft);
      if (options?.immediateSave === false) {
        defaultSaveCoordinator.scheduleAutosave(draft);
      } else {
        void defaultSaveCoordinator.saveNow(draft);
      }
    },
    []
  );

  // Closing the inbox by any route counts as having seen the return summary.
  const closeInbox = useCallback(() => {
    setShowInbox(false);
    if (worldRef.current?.pendingReturnSummary) {
      mutateWorld((draft) => {
        draft.pendingReturnSummary = null;
      });
    }
  }, [mutateWorld]);

  // Global keyboard shortcuts (Esc to close modals, M to mute)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      if (e.key === 'Escape') {
        if (showNewspaper) setShowNewspaper(false);
        else if (showInbox) closeInbox();
        else if (showSettings) setShowSettings(false);
        else if (activeNegotiation) setActiveNegotiation(null);
      } else if (e.key.toLowerCase() === 'm' && screen === 'playing') {
        setMuted((m) => !m);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showNewspaper, showInbox, showSettings, activeNegotiation, screen, closeInbox]);

  // Subscribe to async SaveCoordinator status updates (cached metadata, zero storage reads on render)
  useEffect(() => {
    return defaultSaveCoordinator.subscribe((nextStatus) => {
      setSaveStatus(nextStatus);
      if (nextStatus.phase === 'error' && nextStatus.errorMessage) {
        showToast(nextStatus.errorMessage, 'error');
      } else if (nextStatus.phase === 'conflict' && nextStatus.errorMessage) {
        showToast(nextStatus.errorMessage, 'error');
      }
    });
  }, [showToast]);

  // Single-run async startup loader (IndexedDB primary + safe legacy localStorage migration)
  useEffect(() => {
    if (hasBootstrappedRef.current) return;
    hasBootstrappedRef.current = true;

    let cancelled = false;
    const bootstrap = async () => {
      setIsLoadingSave(true);
      const params = new URLSearchParams(window.location.search);
      const autostart = params.get('autostart') === '1';

      const loaded = await defaultSaveCoordinator.loadWorld();
      if (cancelled) return;

      if (loaded.ok && loaded.state) {
        setSavedWorld(loaded.state);
        if (loaded.recoveredFromBackup) {
          showToast(
            'Primary save was corrupted and automatically restored from your last known-good backup.',
            'info'
          );
        } else if (loaded.migratedFromLegacy) {
          showToast(
            'Migrated your Chicago ledger safely into asynchronous IndexedDB storage.',
            'success'
          );
        }

        if (autostart) {
          const next = cloneWorldState(loaded.state);
          const catchUp = runSafeOfflineCatchUp(next, Date.now());
          worldRef.current = next;
          setWorld(next);
          setSavedWorld(next);
          setScreen('playing');
          if (catchUp.applied) {
            void defaultSaveCoordinator.saveNow(next);
          }
        }
      } else if (autostart && loaded.ok && !loaded.state && !loaded.corruptedBoth && !loaded.unsupportedFutureVersion) {
        const created = createNewWorld(
          {
            firstName: 'Vincent',
            lastName: 'Bellucci',
            nickname: 'Vinny',
            gender: 'Male',
            age: 28,
            backgroundId: 'bookkeeper',
            homeNeighborhoodId: 'west_loop',
            strengthTrait: 'Sharp Memory for Figures',
            weaknessTrait: 'Slow to Trust',
            portraitId: 'broker',
            seed: 19861014,
          },
          Date.now()
        );
        worldRef.current = created;
        setWorld(created);
        setSavedWorld(created);
        setScreen('playing');
        void defaultSaveCoordinator.commitNewWorld(created);
      }

      setIsLoadingSave(false);
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  // Authoritative simulation clock + visibility/pagehide lifecycle handlers
  // Guarantees strictly one interval, idempotent resume catch-up, and best-effort flush on hide.
  useEffect(() => {
    if (screen !== 'playing' || !worldRef.current) return;

    if (!clockRef.current) {
      clockRef.current = new SimulationClockController(15_000);
    }
    const clock = clockRef.current;

    clock.start((nowEpochMs) => {
      const current = worldRef.current;
      if (!current || screenRef.current !== 'playing') return;
      const next = cloneWorldState(current);
      const tickRes = runPassiveSimulationTick(next, nowEpochMs, 15_000);
      if (!tickRes.advanced) return;
      worldRef.current = next;
      setWorld(next);
      // Routine passive ticks use debounced/coalesced autosave unless a full day crossed
      if (tickRes.daysCrossed > 0) {
        void defaultSaveCoordinator.saveNow(next);
      } else {
        defaultSaveCoordinator.scheduleAutosave(next);
      }
    });

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        defaultSaveCoordinator.flushBestEffort();
        return;
      }
      if (document.visibilityState === 'visible' && screenRef.current === 'playing') {
        clock.runSynchronized(() => {
          const current = worldRef.current;
          if (!current) return;
          const next = cloneWorldState(current);
          const catchUp = runSafeOfflineCatchUp(next, Date.now());
          if (catchUp.applied || catchUp.clockMovedBackward) {
            worldRef.current = next;
            setWorld(next);
            if (catchUp.applied) {
              void defaultSaveCoordinator.saveNow(next);
            }
          }
        });
      }
    };

    const handlePageHide = () => {
      defaultSaveCoordinator.flushBestEffort();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      clock.stop();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [screen, Boolean(world)]);

  // Character creation handler (new world OR persistent-world succession)
  const handleCreateCharacter = (input: CharacterCreationInput) => {
    if (isSuccessionMode && worldRef.current) {
      let successorName = input.firstName;
      let currentDay = worldRef.current.day;
      mutateWorld(
        (draft) => {
          continueNewCharacterInExistingWorld(draft, input);
          successorName = draft.player.firstName;
          currentDay = draft.day;
        },
        { immediateSave: true }
      );
      if (worldRef.current) {
        setSavedWorld(worldRef.current);
      }
      setIsSuccessionMode(false);
      setSelectedPropertyId(window.innerWidth >= 1024 ? 'prop_west_loop_depot' : null);
      setSelectedNpcId('npc_romano_broker');
      setActiveTab('city');
      setScreen('playing');
      audioEngine.playStampThud();
      showToast(
        `Day ${currentDay}: ${successorName} steps into ongoing Chicago. Prior life archived to the Hall of Records.`,
        'success'
      );
      return;
    }

    const fresh = createNewWorld(input, Date.now());
    worldRef.current = fresh;
    setWorld(fresh);
    setSavedWorld(fresh);
    setSelectedPropertyId(window.innerWidth >= 1024 ? 'prop_west_loop_depot' : null);
    setSelectedNpcId('npc_romano_broker');
    setActiveTab('city');
    setScreen('playing');
    audioEngine.playStampThud();
    void defaultSaveCoordinator.commitNewWorld(fresh);
    showToast(
      `Welcome to Chicago, ${fresh.player.firstName}. Follow the steps below to get started.`,
      'success'
    );
  };

  const handleContinue = async () => {
    let baseState = worldRef.current ?? savedWorld;
    if (!baseState) {
      const loaded = await defaultSaveCoordinator.loadWorld();
      baseState = loaded.state;
    }
    if (!baseState) {
      setScreen('character_creation');
      return;
    }
    const next = cloneWorldState(baseState);
    const catchUp = runSafeOfflineCatchUp(next, Date.now());
    worldRef.current = next;
    setWorld(next);
    setSavedWorld(next);
    setSelectedPropertyId(window.innerWidth >= 1024 ? 'prop_west_loop_depot' : null);
    setScreen('playing');
    audioEngine.playPaperTurn();
    if (catchUp.applied) {
      void defaultSaveCoordinator.saveNow(next);
    }
  };

  // Shared Settings Save Management Handlers
  const handleManualSave = useCallback(async () => {
    const target = worldRef.current ?? savedWorld;
    if (!target) {
      return {
        ok: false,
        revision: saveStatus.revision,
        savedAtEpochMs: saveStatus.lastSavedEpochMs,
        error: 'No active Chicago world to save.',
      };
    }
    const res = await defaultSaveCoordinator.saveNow(target);
    if (res.ok) {
      setSavedWorld(target);
    }
    return res;
  }, [savedWorld, saveStatus.revision, saveStatus.lastSavedEpochMs]);

  const handleForceSaveLocal = useCallback(async () => {
    const target = worldRef.current ?? savedWorld;
    if (!target) {
      return {
        ok: false,
        revision: saveStatus.revision,
        savedAtEpochMs: saveStatus.lastSavedEpochMs,
        error: 'No active world to save.',
      };
    }
    const res = await defaultSaveCoordinator.saveNow(target, { forceOverwriteConflict: true });
    if (res.ok) {
      setSavedWorld(target);
    }
    return res;
  }, [savedWorld, saveStatus.revision, saveStatus.lastSavedEpochMs]);

  const handleImportSave = useCallback(
    async (json: string) => {
      const res = await defaultSaveCoordinator.importJson(json);
      if (res.ok && res.state) {
        worldRef.current = res.state;
        setWorld(res.state);
        setSavedWorld(res.state);
        setShowSettings(false);
        setScreen('playing');
        showToast('Save snapshot verified and restored.', 'success');
        return { ok: true };
      }
      return { ok: false, error: res.error ?? 'Failed to import save snapshot.' };
    },
    [showToast]
  );

  const handleRestoreBackup = useCallback(async () => {
    const res = await defaultSaveCoordinator.restoreBackup();
    if (res.ok && res.state) {
      worldRef.current = res.state;
      setWorld(res.state);
      setSavedWorld(res.state);
      setShowSettings(false);
      setScreen('playing');
      showToast('Restored last known-good backup snapshot.', 'success');
      return { ok: true };
    }
    return { ok: false, error: res.error ?? 'No valid backup snapshot found.' };
  }, [showToast]);

  const handleReloadLatest = useCallback(async () => {
    const loaded = await defaultSaveCoordinator.loadWorld();
    if (loaded.ok && loaded.state) {
      worldRef.current = loaded.state;
      setWorld(loaded.state);
      setSavedWorld(loaded.state);
      showToast(`Reloaded latest save (Day ${loaded.state.day}).`, 'success');
    }
  }, [showToast]);

  const handleClearSave = useCallback(async () => {
    const deleted = await defaultSaveCoordinator.deleteAllSaves();
    if (!deleted.ok) {
      showToast(deleted.error ?? 'Delete failed. Your current game is still open.', 'error');
      return;
    }
    worldRef.current = null;
    setSavedWorld(null);
    setWorld(null);
    setShowSettings(false);
    setScreen('title');
    showToast('Local save and backup cleared.', 'info');
  }, [showToast]);

  // Property & Economy Handlers
  const handleExecuteOfferDirect = (propertyId: string, quantity: number) => {
    if (!world) return;
    const prop = world.properties[propertyId];
    const offer = prop?.activeOffer;
    if (!prop || !offer) return;
    const broker = world.npcs[offer.brokerNpcId];
    const brokerName = broker ? `${broker.firstName} ${broker.lastName}` : prop.ownerName;
    const txId = `offer_${prop.id}_${offer.offerVersion ?? 1}_${Date.now()}`;

    let resultMsg = '';
    let succeeded = false;
    mutateWorld((draft) => {
      const res =
        offer.side === 'sell_to_player'
          ? buyCommodity(draft, {
              commodityId: offer.commodityId,
              quantity,
              unitPriceCents: offer.unitPriceCents,
              expectedUnitPriceCents: offer.unitPriceCents,
              expectedOfferId: offer.id,
              expectedOfferVersion: offer.offerVersion ?? 1,
              sellerId: offer.brokerNpcId,
              sellerName: brokerName,
              counterpartyAccountId: offer.counterpartyAccountId,
              propertyId: prop.id,
              isUnderground: offer.isUnderground,
              heatImpact: offer.heatImpact,
              txId,
            })
          : sellCommodity(draft, {
              commodityId: offer.commodityId,
              quantity,
              unitPriceCents: offer.unitPriceCents,
              expectedUnitPriceCents: offer.unitPriceCents,
              expectedOfferId: offer.id,
              expectedOfferVersion: offer.offerVersion ?? 1,
              buyerId: offer.brokerNpcId,
              buyerName: brokerName,
              counterpartyAccountId: offer.counterpartyAccountId,
              propertyId: prop.id,
              isUnderground: offer.isUnderground,
              heatImpact: offer.heatImpact,
              txId,
            });
      resultMsg = res.message;
      succeeded = res.ok;
      if (res.ok && (res.handlingMinutes ?? 0) > 0 && !draft.prison.isImprisoned) {
        advanceSimulationTime(draft, res.handlingMinutes ?? 0);
      }
    });

    if (succeeded) {
      audioEngine.playCashRegister();
      showToast(resultMsg, 'success');
    } else {
      showToast(resultMsg, 'error');
    }
  };

  const handleNegotiatePropertyOffer = (propertyId: string, quantity: number) => {
    if (!world) return;
    const prop = world.properties[propertyId];
    const offer = prop?.activeOffer;
    if (!prop || !offer) return;

    const session = startNegotiation(world, {
      npcId: offer.brokerNpcId,
      kind: offer.side === 'sell_to_player' ? 'trade_buy' : 'trade_sell',
      propertyId: prop.id,
      commodityId: offer.commodityId,
      quantity,
      basePriceCents: offer.unitPriceCents,
      isUnderground: offer.isUnderground,
      heatImpact: offer.heatImpact,
    });
    if (session) {
      audioEngine.playPaperTurn();
      setSelectedNpcId(offer.brokerNpcId);
      setActiveNegotiation(session);
      setActiveTab('people');
    } else {
      showToast('This property offer is no longer active or has insufficient stock.', 'error');
    }
  };

  const handleApplyForJob = (propertyId: string) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = acceptEmployment(draft, propertyId);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playStampThud();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleWorkShift = () => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = workCurrentShift(draft);
      msg = res.message;
      ok = res.ok;
      if (res.ok && res.hoursWorked > 0) {
        advanceSimulationTime(draft, res.hoursWorked * 60);
      }
    });
    if (ok) audioEngine.playCashRegister();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handlePurchaseProperty = (propertyId: string) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = purchaseProperty(draft, propertyId);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playStampThud();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleRestAtHome = () => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = restAtApartment(draft, 8);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playPaperTurn();
    showToast(msg, ok ? 'info' : 'error');
  };

  const handleAdvanceTimeHours = (hours: number) => {
    mutateWorld((draft) => {
      advanceSimulationTime(draft, hours * 60);
    });
    audioEngine.playPaperTurn();
    showToast(`Advanced Chicago clock by ${hours} hour(s).`, 'info');
  };

  const handleAdvanceDay = () => {
    mutateWorld((draft) => {
      const minsTo8am = ((24 - draft.hour + 8) % 24 || 24) * 60 - draft.minute;
      advanceSimulationTime(draft, Math.max(60, minsTo8am));
    });
    audioEngine.playPaperTurn();
    showToast('Morning arrived. New edition of The Chicago Record is available.', 'info');
  };

  const handleTrainSkill = (
    skill: 'accounting' | 'negotiation' | 'legal' | 'endurance' | 'observation'
  ) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = trainSkill(draft, skill);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playTypewriterKey();
    showToast(msg, ok ? 'success' : 'error');
  };

  // Ledger Handlers
  const handleBankTransfer = (direction: 'deposit' | 'withdraw', amountCents: number) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = transferBankFunds(draft, direction, amountCents);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playCashRegister();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleRepayDebt = (debtId: string, amountCents: number) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = repayDebt(draft, debtId, amountCents);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playCashRegister();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handlePayKickUp = (amountCents: number) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = payFamilyKickUp(draft, amountCents);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playStampThud();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleMarketBuy = (commodityId: CommodityId, qty: number) => {
    if (!world) return;
    const comm = world.market[commodityId];
    const askCents = getMarketSellQuoteCents(world, commodityId);
    const txId = `spot_buy_${commodityId}_${qty}_${Date.now()}`;
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = buyCommodity(draft, {
        commodityId,
        quantity: qty,
        unitPriceCents: askCents,
        expectedUnitPriceCents: askCents,
        sellerId: 'chicago_exchange',
        sellerName: 'Chicago Spot Market',
        counterpartyAccountId: `market:${commodityId}`,
        propertyId: 'spot_market',
        isUnderground: comm.isRestricted,
        txId,
      });
      msg = res.message;
      ok = res.ok;
      if (res.ok && (res.handlingMinutes ?? 0) > 0 && !draft.prison.isImprisoned) {
        advanceSimulationTime(draft, res.handlingMinutes ?? 0);
      }
    });
    if (ok) audioEngine.playCashRegister();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleMarketSell = (commodityId: CommodityId, qty: number) => {
    if (!world) return;
    const comm = world.market[commodityId];
    const bidCents = getMarketBuyQuoteCents(world, commodityId);
    const txId = `spot_sell_${commodityId}_${qty}_${Date.now()}`;
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = sellCommodity(draft, {
        commodityId,
        quantity: qty,
        unitPriceCents: bidCents,
        expectedUnitPriceCents: bidCents,
        buyerId: 'chicago_exchange',
        buyerName: 'Chicago Spot Market',
        counterpartyAccountId: `market:${commodityId}`,
        propertyId: 'spot_market',
        isUnderground: comm.isRestricted,
        txId,
      });
      msg = res.message;
      ok = res.ok;
      if (res.ok && (res.handlingMinutes ?? 0) > 0 && !draft.prison.isImprisoned) {
        advanceSimulationTime(draft, res.handlingMinutes ?? 0);
      }
    });
    if (ok) audioEngine.playCashRegister();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleRestockBusiness = (businessId: string, units: number, useMarketCash: boolean) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = restockPlayerBusiness(draft, businessId, units, useMarketCash);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playCashRegister();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleContributeBusinessCapital = (
    businessId: string,
    amountCents: number,
    source: 'player_cash' | 'player_bank'
  ) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = contributeBusinessCapital(draft, businessId, amountCents, source);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playCashRegister();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleWithdrawBusinessFunds = (
    amountCents: number,
    dest: 'player_cash' | 'player_bank'
  ) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = withdrawBusinessFunds(draft, amountCents, dest);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playCashRegister();
    showToast(msg, ok ? 'success' : 'error');
  };

  // People & Negotiation Handlers
  const handleConverse = (npcId: string) => {
    let dialogue = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = converseWithNPC(draft, npcId);
      dialogue = res.dialogue;
      ok = res.ok;
    });
    audioEngine.playTypewriterKey();
    setLastDialogueNote(dialogue);
    if (!ok) showToast(dialogue, 'error');
  };

  const handleStartCreditNegotiation = (npcId: string) => {
    if (!world) return;
    const session = startNegotiation(world, {
      npcId,
      kind: 'credit_request',
      basePriceCents: 35000, // $350 7-day credit request
      quantity: 1,
    });
    if (session) {
      audioEngine.playPaperTurn();
      setActiveNegotiation(session);
    }
  };

  const handleStartTradeNegotiation = (npcId: string) => {
    if (!world) return;
    const npc = world.npcs[npcId];
    if (!npc) return;
    const workProp = npc.workPropertyId ? world.properties[npc.workPropertyId] : null;
    const offer = workProp?.activeOffer ?? null;
    if (!workProp || !offer || offer.quantityAvailable <= 0 || world.day > offer.expiresDay) {
      showToast(`${npc.firstName} has no active wholesale offer to negotiate right now.`, 'error');
      return;
    }
    const qty = Math.min(3, offer.quantityAvailable);
    const session = startNegotiation(world, {
      npcId,
      kind: offer.side === 'buy_from_player' ? 'trade_sell' : 'trade_buy',
      propertyId: workProp.id,
      commodityId: offer.commodityId,
      quantity: qty,
      basePriceCents: offer.unitPriceCents,
      isUnderground: offer.isUnderground,
      heatImpact: offer.heatImpact,
    });
    if (session) {
      audioEngine.playPaperTurn();
      setActiveNegotiation(session);
    } else {
      showToast(`${npc.firstName}'s wholesale offer is no longer available.`, 'error');
    }
  };

  const handleNegotiationAction = (
    action: 'accept' | 'counter' | 'request_credit' | 'walk_away',
    proposedUnitCents?: number
  ) => {
    if (!activeNegotiation) return;
    let updatedSession: NegotiationSession = activeNegotiation;
    let outcomeMessage = '';
    let completed = false;
    mutateWorld((draft) => {
      const res = evaluateNegotiationMove(draft, activeNegotiation, action, proposedUnitCents);
      updatedSession = res.session;
      outcomeMessage = res.outcomeMessage;
      completed = res.completedTrade;
    });
    setActiveNegotiation(updatedSession);
    if (completed) {
      audioEngine.playCashRegister();
      showToast(outcomeMessage, 'success');
    } else {
      audioEngine.playTypewriterKey();
      showToast(outcomeMessage, 'info');
    }
  };

  const handleRequestFamilyAdvancement = (npcId: string) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = requestFamilyAdvancement(draft, npcId);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playStampThud();
    setLastDialogueNote(msg);
    showToast(msg, ok ? 'success' : 'info');
  };

  const handleRetainLawyer = (npcId: string) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = retainDefenseAttorney(draft, npcId);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playStampThud();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handlePostBail = (caseId: string) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = postBail(draft, caseId);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playStampThud();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleBuyPossession = (catalogId: string) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = buyPossession(draft, catalogId);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playCashRegister();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleSellPossession = (possessionId: string) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = sellPossession(draft, possessionId);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playCashRegister();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleChangeHousingTier = (tierId: HousingTierId) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = changeHousingTier(draft, tierId);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playStampThud();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleAcceptContract = (npcId: string) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = acceptContractFromNpc(draft, npcId);
      msg = res.message;
      ok = res.ok;
    });
    if (ok) audioEngine.playStampThud();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleCompleteContract = (contractId: string) => {
    let msg = '';
    let ok = false;
    mutateWorld((draft) => {
      const res = completeContract(draft, contractId);
      msg = res.message;
      ok = res.ok;
      if (res.ok && res.hoursSpent > 0) {
        advanceSimulationTime(draft, res.hoursSpent * 60);
      }
    });
    if (ok) audioEngine.playCashRegister();
    showToast(msg, ok ? 'success' : 'error');
  };

  const handleStartDebtExtension = (npcId: string) => {
    if (!world) return;
    const debt = world.debts.find(
      (d) => d.status === 'active' && (d.creditorId === npcId || d.representativeNpcId === npcId)
    );
    if (!debt) {
      showToast('No active debt found with this contact.', 'error');
      return;
    }
    const fee = Math.max(2500, Math.round(debt.remainingCents * 0.08));
    const session = startNegotiation(world, {
      npcId,
      kind: 'debt_extension',
      basePriceCents: fee,
      quantity: 1,
    });
    if (session) {
      audioEngine.playPaperTurn();
      setActiveNegotiation(session);
    }
  };

  // Prison Action Handler
  const handlePrisonAction = (
    action: 'workshop' | 'yard' | 'library' | 'cafeteria' | 'visitation' | 'commissary' | 'parole_hearing'
  ) => {
    let msg = '';
    let ok = false;
    let released = false;
    mutateWorld((draft) => {
      const res = performPrisonRoutine(draft, action);
      msg = res.message;
      ok = res.ok;
      released = Boolean(res.released);
    });
    if (released) {
      audioEngine.playStampThud();
      showToast(msg, 'success');
    } else {
      audioEngine.playTypewriterKey();
      showToast(msg, ok ? 'info' : 'error');
    }
  };

  // Screen Routing
  if (screen === 'title') {
    return (
      <>
        <TitleScreen
          savedWorld={world ?? savedWorld}
          saveStatus={saveStatus}
          isLoadingSave={isLoadingSave}
          muted={muted}
          onToggleMute={() => setMuted((m) => !m)}
          onNewLife={() => {
            audioEngine.playPaperTurn();
            setScreen('character_creation');
          }}
          onContinue={() => {
            void handleContinue();
          }}
          onOpenSettings={() => setShowSettings(true)}
        />
        {showSettings && (
          <SettingsModal
            world={world ?? savedWorld}
            saveStatus={saveStatus}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
            onManualSave={handleManualSave}
            onImportSave={handleImportSave}
            onRestoreBackup={handleRestoreBackup}
            onReloadLatest={handleReloadLatest}
            onForceSaveLocal={handleForceSaveLocal}
            onResetToTitle={() => setShowSettings(false)}
            onClearSave={handleClearSave}
            onClose={() => setShowSettings(false)}
          />
        )}
      </>
    );
  }

  if (screen === 'character_creation' || !world) {
    return (
      <CharacterCreation
        continuingWorldDay={isSuccessionMode && world ? world.day : null}
        onBack={() => {
          if (isSuccessionMode && world) {
            setIsSuccessionMode(false);
            setScreen('playing');
          } else {
            setScreen('title');
          }
        }}
        onComplete={handleCreateCharacter}
      />
    );
  }

  return (
    <div className="h-[100dvh] w-full max-w-full overflow-hidden flex flex-col bg-[#160D0A] text-[#E7D2AB]">
      {/* Persistent Dark-Leather & Brass Top Header */}
      <TopHeader
        world={world}
        onTapStatus={() => {
          audioEngine.playPaperTurn();
          setActiveTab('life');
        }}
        onOpenNewspaper={() => {
          audioEngine.playPaperTurn();
          setShowNewspaper(true);
        }}
        onOpenInbox={() => {
          audioEngine.playPaperTurn();
          setShowInbox(true);
        }}
        onOpenSettings={() => setShowSettings(true)}
      />

      {/* Contextual Action Feedback Strip (Non-Blocking, Multi-Line Wrapping on Mobile) */}
      {feedbackBanner && (
        <div
          role="status"
          aria-live="polite"
          data-testid="feedback-banner"
          className={`shrink-0 pl-[max(0.875rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] py-1.5 text-xs font-typewriter border-b flex items-center justify-between gap-2 transition-colors duration-150 ${
            feedbackBanner.tone === 'error'
              ? 'bg-[#421216] border-[#8B211F] text-[#F2E3C5]'
              : feedbackBanner.tone === 'success'
                ? 'bg-[#2C331D] border-[#B99254]/50 text-[#F2E3C5]'
                : 'bg-[#24140F] border-[#B99254]/45 text-[#E7D2AB]'
          }`}
        >
          <span className="min-w-0 flex-1 whitespace-normal break-words leading-snug py-1">
            {feedbackBanner.text}
          </span>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            aria-label="Dismiss notification"
            className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center text-[11px] uppercase tracking-wider text-[#D2B47A] hover:text-[#F2E3C5] border border-[#B99254]/35 hover:border-[#D2B47A] bg-[#160D0A]/45 shrink-0 transition-colors duration-150"
          >
            Dismiss
          </button>
        </div>
      )}

      <TutorialGuide
        world={world}
        activeTab={activeTab}
        onGo={(tab) => {
          audioEngine.playPaperTurn();
          setActiveTab(tab);
        }}
        onHide={() => mutateWorld((draft) => setTutorialVisible(draft, false))}
      />

      {/* Main Active Screen Canvas */}
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {activeTab === 'city' &&
          (world.prison.isImprisoned ? (
            <PrisonScreen world={world} onPrisonAction={handlePrisonAction} />
          ) : (
            <CityMapScreen
              world={world}
              selectedPropertyId={selectedPropertyId}
              onSelectProperty={(id) => {
                audioEngine.playPaperTurn();
                setSelectedPropertyId(id);
              }}
              onExecuteOfferDirect={handleExecuteOfferDirect}
              onNegotiatePropertyOffer={handleNegotiatePropertyOffer}
              onApplyForJob={handleApplyForJob}
              onWorkShift={handleWorkShift}
              onPurchaseProperty={handlePurchaseProperty}
              onRestAtHome={handleRestAtHome}
              onAdvanceTimeHours={handleAdvanceTimeHours}
              onOpenNpcDossier={(npcId) => {
                setSelectedNpcId(npcId);
                setActiveTab('people');
              }}
            />
          ))}

        {activeTab === 'ledger' && (
          <LedgerScreen
            world={world}
            onBankTransfer={handleBankTransfer}
            onRepayDebt={handleRepayDebt}
            onPayKickUp={handlePayKickUp}
            onMarketBuy={handleMarketBuy}
            onMarketSell={handleMarketSell}
            onRestockBusiness={handleRestockBusiness}
            onContributeBusinessCapital={handleContributeBusinessCapital}
            onWithdrawBusinessFunds={handleWithdrawBusinessFunds}
          />
        )}

        {activeTab === 'people' && (
          <PeopleScreen
            world={world}
            selectedNpcId={selectedNpcId}
            activeNegotiation={activeNegotiation}
            lastDialogueNote={lastDialogueNote}
            onSelectNpc={(id) => {
              audioEngine.playPaperTurn();
              setSelectedNpcId(id);
              setLastDialogueNote(null);
            }}
            onConverse={handleConverse}
            onStartCreditNegotiation={handleStartCreditNegotiation}
            onStartDebtExtension={handleStartDebtExtension}
            onStartTradeNegotiation={handleStartTradeNegotiation}
            onAcceptContract={handleAcceptContract}
            onCompleteContract={handleCompleteContract}
            onRequestFamilyAdvancement={handleRequestFamilyAdvancement}
            onRetainLawyer={handleRetainLawyer}
            onNegotiationAction={handleNegotiationAction}
            onCloseNegotiation={() => setActiveNegotiation(null)}
          />
        )}

        {activeTab === 'life' && (
          <LifeScreen
            world={world}
            onWorkShift={handleWorkShift}
            onRestAtHome={handleRestAtHome}
            onAdvanceDay={handleAdvanceDay}
            onTrainSkill={handleTrainSkill}
            onBuyPossession={handleBuyPossession}
            onSellPossession={handleSellPossession}
            onChangeHousingTier={handleChangeHousingTier}
            onPostBail={handlePostBail}
            onCompleteContract={handleCompleteContract}
            onStartSuccession={() => {
              setIsSuccessionMode(true);
              setScreen('character_creation');
            }}
          />
        )}
      </main>

      {/* Persistent 4-Tab Vintage Brass Bottom Navigation */}
      <BottomNav
        activeTab={activeTab}
        onSelectTab={(tab) => {
          audioEngine.playPaperTurn();
          setActiveTab(tab);
        }}
        isImprisoned={world.prison.isImprisoned}
      />

      {/* Modals */}
      {showNewspaper && (
        <NewspaperModal world={world} onClose={() => setShowNewspaper(false)} />
      )}

      {showInbox && (
        <InboxModal
          world={world}
          onMarkAllRead={() => {
            mutateWorld((draft) => {
              for (const n of draft.notifications) n.read = true;
            });
          }}
          onDismissReturnSummary={() => {
            mutateWorld((draft) => {
              draft.pendingReturnSummary = null;
            });
          }}
          onClose={closeInbox}
        />
      )}

      {showSettings && (
        <SettingsModal
          world={world}
          saveStatus={saveStatus}
          muted={muted}
          onToggleMute={() => setMuted((m) => !m)}
          onToggleTutorial={(visible) => mutateWorld((draft) => setTutorialVisible(draft, visible))}
          onManualSave={handleManualSave}
          onImportSave={handleImportSave}
          onRestoreBackup={handleRestoreBackup}
          onReloadLatest={handleReloadLatest}
          onForceSaveLocal={handleForceSaveLocal}
          onResetToTitle={() => {
            if (worldRef.current) setSavedWorld(worldRef.current);
            defaultSaveCoordinator.flushBestEffort();
            setShowSettings(false);
            setScreen('title');
          }}
          onClearSave={handleClearSave}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
