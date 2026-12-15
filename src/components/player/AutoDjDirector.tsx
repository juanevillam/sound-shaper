import { useEffect } from 'react';

import { audioEngine } from '@/lib/audioEngine';
import { runDirector, type Deck, type DeckState } from '@/lib/autoDj/director';
import { getSongMap } from '@/lib/autoDj/songMap';
import { djFx, preloadDjFx } from '@/lib/djFx';
import { type Sound } from '@/services/firebase/sounds';
import { onDjSetPicked, useAutoDjStore } from '@/store/autoDj';
import { usePlayerStore } from '@/store/player';
import { useShaperStore } from '@/store/shaper';
import { useSoundsStore } from '@/store/sounds';

// ---------------------------------------------------------------------------
// AUTO DJ, AT THIS APP'S DECKS. The director itself is shared with the web
// (`lib/autoDj/director.ts`); this hands it the player, the shaper and the
// library. Headless, mounted beside <AudioEngine> so the DJ plays on whether
// or not its screen is open.
// ---------------------------------------------------------------------------

const deckState = (): DeckState<Sound> => usePlayerStore.getState();

const deck: Deck<Sound> = {
  state: deckState,
  subscribe: listener => usePlayerStore.subscribe(listener),
  library: () => useSoundsStore.getState().sounds,
  readMap: sound => getSongMap(sound.id, sound.audioUrl),
  playFromTop: () => {
    const player = usePlayerStore.getState();
    player.seek(0);
    if (!player.playing) player.toggle();
  },
  seek: seconds => usePlayerStore.getState().seek(seconds),
  cue: (sound, atS) => usePlayerStore.getState().cueSound(sound, atS),
  apply: patch => {
    const shaper = useShaperStore.getState();
    const player = usePlayerStore.getState();
    const { gains, nextRoom, echo, reverb, bass, eightD, rate, keepPitch } =
      patch;
    if (gains?.some((g, i) => g !== shaper.gains[i])) shaper.applyGains(gains);
    if (nextRoom !== undefined && nextRoom !== shaper.nextRoom)
      shaper.setNextRoom(nextRoom);
    if (echo !== undefined && echo !== shaper.echo) shaper.setEcho(echo);
    if (reverb !== undefined && reverb !== shaper.reverb)
      shaper.setReverb(reverb);
    if (bass !== undefined && bass !== shaper.bass) shaper.setBass(bass);
    if (eightD !== undefined && eightD !== shaper.eightD)
      shaper.setEightD(eightD);
    if (rate !== undefined && rate !== player.rate) player.setRate(rate);
    if (keepPitch !== undefined && keepPitch !== player.keepPitch)
      player.setKeepPitch(keepPitch);
  },
  shape: () => useShaperStore.getState(),
  setLevelDb: (db, rampS) => audioEngine.setLevelDb(db, rampS),
  fadeInNextLoad: seconds => audioEngine.fadeInNextLoad(seconds),
  fx: {
    preload: preloadDjFx,
    play: (name, cutInS, lengthS) => djFx.play(name, cutInS, lengthS),
    stopAll: () => djFx.stopAll(),
  },
};

export function AutoDjDirector() {
  const on = useAutoDjStore(s => s.on);
  const mode = useAutoDjStore(s => s.mode);

  useEffect(() => {
    const { setId, report } = useAutoDjStore.getState();
    if (!on || setId === null) return;
    const director = runDirector({ deck, mode, setId, report });
    const unsubscribe = onDjSetPicked(director.playSet);
    return () => {
      unsubscribe();
      director.stop(!useAutoDjStore.getState().on);
    };
  }, [on, mode]);

  return null;
}
