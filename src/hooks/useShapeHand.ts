import { EFFECT_LEVELS, type EffectLevel } from '@/lib/audioEngine';
import { useAutoDjStore } from '@/store/autoDj';
import { useShaperStore } from '@/store/shaper';

/**
 * How a Shape control is moved BY HAND, so a move takes the same rules
 * wherever it is made.
 *
 * `byHand`: ANY CONTROL TAKES THE SHAPE BACK FROM THE DJ. Moving one while it
 * mixes would be overwritten on the next beat, which reads as the control not
 * working. So the DJ stops and the sound stays where it is — not restored,
 * because snapping back to the pre-DJ shape under the person's finger would
 * undo the move they just made. See `store/autoDj.ts`.
 *
 * `ownedByStyle`: A CONTROL A STYLE OWNS — the speed and the pitch switch —
 * TAKES THE STYLE AWAY. The Style row then reads Custom, the Presets row's own
 * idiom for a curve dragged off its preset. The add-ons (Reverb, Bass Boost,
 * 8D, Echo, Next Room) stack on a Style and never take it away.
 */
export function useShapeHand() {
  const stopDj = useAutoDjStore(s => s.stop);
  const leaveStyle = useShaperStore(s => s.leaveStyle);

  const byHand =
    <A extends unknown[]>(action: (...args: A) => void) =>
    (...args: A) => {
      if (useAutoDjStore.getState().on) stopDj({ restore: false });
      action(...args);
    };

  const ownedByStyle =
    <A extends unknown[]>(action: (...args: A) => void) =>
    (...args: A) => {
      leaveStyle();
      action(...args);
    };

  return { byHand, ownedByStyle };
}

/** A Picker hands back an unknown; only a known level may reach the engine. */
export const asLevel = (key: unknown): EffectLevel =>
  (EFFECT_LEVELS as readonly string[]).includes(String(key))
    ? (String(key) as EffectLevel)
    : 'off';
