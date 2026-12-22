import React from 'react';
import { ChevronRight, X } from 'lucide-react';
import { TUTORIAL_COMPLETE_STEP, TUTORIAL_STEPS, type TutorialTab } from '../core/tutorial';
import type { WorldState } from '../core/types';

export function TutorialGuide({
  world,
  activeTab,
  onGo,
  onHide,
}: {
  world: WorldState;
  activeTab: string;
  onGo: (tab: TutorialTab) => void;
  onHide: () => void;
}) {
  if (!world.settings.showTutorialHints || world.prison.isImprisoned) return null;
  const finished = world.tutorialStep >= TUTORIAL_COMPLETE_STEP;
  const step = finished ? null : TUTORIAL_STEPS[world.tutorialStep];

  return (
    <section
      aria-label="Tutorial"
      data-testid="tutorial-guide"
      className="shrink-0 flex items-center gap-2 pl-[max(0.875rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] py-1.5 bg-[#E7D2AB] text-[#261B16] border-b border-[#B99254]"
    >
      <div className="min-w-0 flex-1 leading-snug">
        <p className="font-serif font-bold text-sm">
          {step ? step.title : 'You know the basics'}
          {step && (
            <span className="ml-2 font-typewriter font-normal text-[11px] text-[#651D20]">
              {world.tutorialStep + 1} of {TUTORIAL_COMPLETE_STEP}
            </span>
          )}
        </p>
        <p className="text-xs text-[#261B16]/85">
          {step
            ? step.hint
            : 'Next, earn a family’s trust. Open a family contact under People to see what they need from you.'}
        </p>
      </div>
      {step && step.tab !== activeTab && (
        <button
          type="button"
          onClick={() => onGo(step.tab)}
          className="min-h-[44px] pl-3 pr-2 flex items-center gap-1 bg-[#651D20] hover:bg-[#421216] text-[#F2E3C5] font-typewriter text-xs shrink-0"
        >
          Go <ChevronRight className="w-4 h-4" />
        </button>
      )}
      <button
        type="button"
        onClick={onHide}
        aria-label={finished ? 'Finish tutorial' : 'Hide tutorial'}
        className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#261B16]/75 hover:text-[#261B16] shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </section>
  );
}
