import { getSongMap } from './autoDj/songMap';

// ---------------------------------------------------------------------------
// A SOUND'S TEMPO, FOR STYLES — read off the Auto DJ's song map, which already
// measures it offline and caches it per sound (`autoDj/songMap.ts`). This only
// keeps the one number a Style needs, in memory, so the second ask for a sound
// is synchronous: a Style picked on a sound whose tempo is known lands fitted
// on the first write, with no rate step a second later.
//
// `undefined` is "not asked yet"; `null` is "asked, and the sound has no steady
// pulse" — the map's own `bpm: 0` — which a Style reads as "lean nothing".
// ---------------------------------------------------------------------------

const known = new Map<string, number | null>();
const inFlight = new Map<string, Promise<number | null>>();

export const knownBpm = (soundId: string): number | null | undefined =>
  known.get(soundId);

export function resolveBpm(
  soundId: string,
  audioUrl: string,
): Promise<number | null> {
  if (known.has(soundId)) return Promise.resolve(known.get(soundId) ?? null);
  const pending = inFlight.get(soundId);
  if (pending) return pending;
  const promise = getSongMap(soundId, audioUrl)
    .then(map => {
      // A failed read is a miss, never a verdict — it may be asked again.
      if (!map) return null;
      const bpm = map.bpm > 0 ? map.bpm : null;
      known.set(soundId, bpm);
      return bpm;
    })
    .catch(() => null)
    .finally(() => inFlight.delete(soundId));
  inFlight.set(soundId, promise);
  return promise;
}

/** Sign-out — the same wipe the song maps themselves take. */
export function clearKnownBpms(): void {
  known.clear();
  inFlight.clear();
}
