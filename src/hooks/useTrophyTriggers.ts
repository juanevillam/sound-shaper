import { useEffect } from 'react';

import {
  LIBRARY_SOUND_COUNT,
  LISTENING_MINUTES,
  SAVED_CLIP_COUNT,
  TROPHY_IDS,
} from '@/constants/trophies';
import { useClipsSavedStore } from '@/store/clipsSaved';
import { useListeningStore } from '@/store/listening';
import { usePlayerStore } from '@/store/player';
import { useShaperStore } from '@/store/shaper';
import { useSoundsStore } from '@/store/sounds';
import { awardTrophy, useTrophyStore } from '@/trophies';

/**
 * Awards every store-derived trophy straight from the live caches, rather than
 * instrumenting each call site. The engine is idempotent, so re-evaluating on
 * every snapshot is safe — already-earned trophies no-op. Waits for the engine
 * to hydrate AND the sounds subscription to settle, so a cold start never awards
 * off an empty list. Mount once, app-wide.
 *
 * (`first-clip` isn't derivable from the clips cache — it only holds the sounds
 * you have opened — so it is awarded where a clip is saved. The same save site
 * banks the running total `saved-clips` reads.)
 */
export const useTrophyTriggers = () => {
  const hydrated = useTrophyStore(state => state.hydrated);
  const sounds = useSoundsStore(state => state.sounds);
  const hasSettled = useSoundsStore(state => state.hasSettled);
  const clipsSaved = useClipsSavedStore(state => state.count);
  const listened = useListeningStore(state => state.seconds);

  // Shaping is "not default any more", whichever way you got there: a preset, a
  // dragged band, the speed moved off 1×, Next Room, Echo, Reverb or Bass
  // Boost switched on — or a Style, which only ever sets those. Rate counts
  // because this app already treats it as shaping everywhere else — the Shape
  // summary prints it beside the curve — so the trophy's own copy promises it.
  // It lives in the player store, not the shaper's, which is the only reason it
  // was missing here.
  //
  // THE TEST AND THE SUMMARY MUST NAME THE SAME THINGS. Anything the summary
  // is willing to print is by definition "not default", so a term added there
  // and not here makes the trophy quietly disagree with the screen.
  const gains = useShaperStore(state => state.gains);
  const nextRoom = useShaperStore(state => state.nextRoom);
  const echo = useShaperStore(state => state.echo);
  const reverb = useShaperStore(state => state.reverb);
  const bass = useShaperStore(state => state.bass);
  const eightD = useShaperStore(state => state.eightD);
  const rate = usePlayerStore(state => state.rate);

  useEffect(() => {
    if (!hydrated || !hasSettled) return;

    if (sounds.length >= 1) awardTrophy(TROPHY_IDS.firstSound);
    if (sounds.length >= LIBRARY_SOUND_COUNT) awardTrophy(TROPHY_IDS.library);
    if (clipsSaved >= SAVED_CLIP_COUNT) awardTrophy(TROPHY_IDS.savedClips);
    if (listened >= LISTENING_MINUTES * 60) awardTrophy(TROPHY_IDS.listening);

    const shaped =
      rate !== 1 ||
      nextRoom !== 'off' ||
      echo !== 'off' ||
      reverb !== 'off' ||
      bass !== 'off' ||
      eightD !== 'off' ||
      gains.some(gain => gain !== 0);
    if (shaped) awardTrophy(TROPHY_IDS.firstShape);
  }, [
    bass,
    clipsSaved,
    eightD,
    echo,
    gains,
    hasSettled,
    hydrated,
    listened,
    nextRoom,
    rate,
    reverb,
    sounds.length,
  ]);
};
