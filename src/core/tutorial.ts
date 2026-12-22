/**
 * First-days tutorial progress.
 * Actions count in any order, so a player who buys goods before working a shift
 * is never asked to do it twice. `tutorialStep` mirrors the first unfinished step.
 */

import type { TutorialAction, WorldState } from './types';

export type TutorialTab = 'city' | 'people' | 'life';

export const TUTORIAL_STEPS: {
  id: TutorialAction;
  title: string;
  hint: string;
  tab: TutorialTab;
}[] = [
  {
    id: 'work_shift',
    title: 'Work a shift',
    hint: 'Tap Work Shift under Life. Rent and living costs come due every night.',
    tab: 'life',
  },
  {
    id: 'buy_goods',
    title: 'Buy some goods',
    hint: 'Tap Review Purchase on a City building, or buy from the Ledger market.',
    tab: 'city',
  },
  {
    id: 'talk_contact',
    title: 'Talk to a contact',
    hint: 'Pick someone under People and hold a conversation. It builds trust.',
    tab: 'people',
  },
  {
    id: 'take_assignment',
    title: 'Take an assignment',
    hint: 'Accept a job from a contact under People, then finish it before the deadline.',
    tab: 'people',
  },
];

export const TUTORIAL_COMPLETE_STEP = TUTORIAL_STEPS.length;

export function noteTutorialAction(state: WorldState, action: TutorialAction): void {
  const done = (state.tutorialDone ??= []);
  if (!done.includes(action)) done.push(action);
  const next = TUTORIAL_STEPS.findIndex((s) => !done.includes(s.id));
  state.tutorialStep = next === -1 ? TUTORIAL_COMPLETE_STEP : next;
}

export function setTutorialVisible(state: WorldState, visible: boolean): void {
  state.settings.showTutorialHints = visible;
  // Turning hints back on after finishing starts them over; otherwise there is nothing to show.
  if (visible && state.tutorialStep >= TUTORIAL_COMPLETE_STEP) {
    state.tutorialDone = [];
    state.tutorialStep = 0;
  }
}

/** Saves from before Alpha 0.2.5 have no action list. Established players are not shown the tutorial. */
export function backfillTutorial(state: WorldState): void {
  if (Array.isArray(state.tutorialDone)) return;
  if (state.day > 7 || state.player.rank !== 'Civilian') {
    state.tutorialDone = TUTORIAL_STEPS.map((s) => s.id);
    state.tutorialStep = TUTORIAL_COMPLETE_STEP;
    state.settings.showTutorialHints = false;
    return;
  }
  const step = Number.isInteger(state.tutorialStep) ? state.tutorialStep : 0;
  state.tutorialDone = TUTORIAL_STEPS.slice(0, Math.max(0, step)).map((s) => s.id);
  state.tutorialStep = state.tutorialDone.length;
  state.settings.showTutorialHints ??= true;
}
