import { isStyleId } from '@app/lib/styles';

import { getSongMap } from './djDesk';
import type { Sound } from './library';
import { playerState, refitStyle, subscribePlayer } from './player';

/**
 * A SOUND'S TEMPO, FOR STYLES — the app's `lib/styleTempo.ts` and
 * `StyleDirector`, on the web's song maps. No React: juanevillam.com runs it too. `undefined` is "not asked yet";
 * `null` is "asked, and the sound has no steady pulse", which leans nothing.
 */
const known = new Map<string, number | null>();

export const knownBpm = (soundId: string): number | null | undefined =>
  known.get(soundId);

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
 * reads the next sound's ahead, so a skip normally lands already fitted. Call
 * once; the answer stops it.
 */
export const fitStyles = () => {
  let seen = { id: null as string | null, style: null as unknown };
  const look = () => {
    const { current, queue, style } = playerState();
    const id = current?.id ?? null;
    if (id === seen.id && style === seen.style) return;
    seen = { id, style };
    if (!current || !isStyleId(style)) return;

    const bpm = known.get(current.id);
    if (bpm !== undefined) refitStyle(bpm);
    else {
      const asked = seen;
      void resolveBpm(current).then(resolved => {
        if (seen === asked) refitStyle(resolved);
      });
    }

    const index = queue.findIndex(s => s.id === current.id);
    const next = index >= 0 ? queue[(index + 1) % queue.length] : undefined;
    if (next && next.id !== current.id) void resolveBpm(next);
  };
  look();
  const unsubscribe = subscribePlayer(look);
  // Signing out (unmounting) keeps nothing of this library.
  return () => {
    unsubscribe();
    known.clear();
  };
};
