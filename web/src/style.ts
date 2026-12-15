import { useEffect } from 'react';

import { isStyleId } from '@app/lib/styles';

import { getSongMap } from './autoDj';
import type { Sound } from './library';
import { playerState, refitStyle, usePlayer } from './player';

/**
 * A SOUND'S TEMPO, FOR STYLES — the app's `lib/styleTempo.ts` and
 * `StyleDirector`, on the web's song maps. `undefined` is "not asked yet";
 * `null` is "asked, and the sound has no steady pulse", which leans nothing.
 */
const known = new Map<string, number | null>();

export const knownBpm = (soundId: string): number | null | undefined =>
  known.get(soundId);

export const forgetBpms = () => known.clear();

const resolveBpm = async (sound: Sound): Promise<number | null> => {
  const hit = known.get(sound.id);
  if (hit !== undefined) return hit;
  // A failed read is a miss, never a verdict: it may be asked again.
  const map = await getSongMap(sound);
  if (!map) return null;
  const bpm = map.bpm > 0 ? map.bpm : null;
  known.set(sound.id, bpm);
  return bpm;
};

/**
 * Fits the Style to each sound's own tempo as it becomes the playing one, and
 * reads the next sound's ahead, so a skip normally lands already fitted.
 */
export const useStyleDirector = () => {
  const style = usePlayer(s => s.style);
  const currentId = usePlayer(s => s.current?.id ?? null);

  useEffect(() => {
    const { current, queue } = playerState();
    if (!current || current.id !== currentId || !isStyleId(style)) return;

    let cancelled = false;
    const bpm = known.get(current.id);
    if (bpm !== undefined) refitStyle(bpm);
    else
      void resolveBpm(current).then(resolved => {
        if (!cancelled && playerState().current?.id === current.id)
          refitStyle(resolved);
      });

    const index = queue.findIndex(s => s.id === current.id);
    const next = index >= 0 ? queue[(index + 1) % queue.length] : undefined;
    if (next && next.id !== current.id) void resolveBpm(next);

    return () => {
      cancelled = true;
    };
  }, [currentId, style]);

  // Signing out (unmounting) keeps nothing of this library.
  useEffect(() => forgetBpms, []);
};
