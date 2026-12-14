import { useEffect } from 'react';

import { isStyleId, styleFollowsTempo } from '@/lib/styles';
import { knownBpm, resolveBpm } from '@/lib/styleTempo';
import { usePlayerStore } from '@/store/player';
import { useShaperStore } from '@/store/shaper';

/**
 * FITS THE STYLE TO EACH SOUND'S TEMPO (`lib/styles.ts`). Mounted once,
 * app-wide, beside the Auto DJ's director; renders nothing.
 *
 * While a Style that moves the speed is on, every sound that becomes current
 * is refitted to its own tempo — so a Slowed library plays every song slowed
 * by what suits THAT song, not by one number. The NEXT sound's tempo is read
 * ahead, so a skip normally lands already fitted rather than stepping a
 * second in, which is what reading it on arrival would do for a sound whose
 * song map has never been built.
 */
export function StyleDirector() {
  const style = useShaperStore(s => s.style);
  const currentId = usePlayerStore(s => s.current?.id ?? null);

  useEffect(() => {
    if (!currentId || !isStyleId(style) || !styleFollowsTempo(style)) return;
    const { current, queue } = usePlayerStore.getState();
    if (!current) return;

    let cancelled = false;
    const bpm = knownBpm(current.id);
    if (bpm !== undefined) {
      useShaperStore.getState().refitStyle(bpm);
    } else {
      void resolveBpm(current.id, current.audioUrl).then(resolved => {
        if (cancelled) return;
        if (usePlayerStore.getState().current?.id !== current.id) return;
        useShaperStore.getState().refitStyle(resolved);
      });
    }

    const index = queue.findIndex(sound => sound.id === current.id);
    const next = index >= 0 ? queue[(index + 1) % queue.length] : undefined;
    if (next && next.id !== current.id) void resolveBpm(next.id, next.audioUrl);

    return () => {
      cancelled = true;
    };
  }, [currentId, style]);

  return null;
}
