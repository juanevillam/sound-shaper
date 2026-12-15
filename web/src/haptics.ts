/**
 * THE APP'S HAPTICS, where the browser has any: Android's do, Safari does not,
 * and a mouse has nothing to feel.
 */
const buzz = (ms: number) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // Not from a gesture: nothing worth an error.
  }
};

/** The closest two ticks may come, as the app's `lib/haptics.ts`. */
const TICK_GAP_MS = 55;
let lastTick = 0;

export const haptics = {
  /** A tick for a step of something slid over, never a buzz. */
  slide: () => {
    const now = performance.now();
    if (now - lastTick < TICK_GAP_MS) return;
    lastTick = now;
    buzz(4);
  },
  /** A pad let go on. */
  pick: () => buzz(10),
};
