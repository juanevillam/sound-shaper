import type { DjStage } from '@app/lib/autoDj/director';
import { LOOK_MS, watchBeats, type Origin } from '@app/lib/autoDj/show';

import { sampleAudio } from '../analyser';
import { autoDjState } from '../djDesk';
import { heardPosition } from '../heard';
import { playerState, subscribePlayer } from '../player';

import type { PadStage } from './padStage';

/** Two clocks further apart than this have slipped; under it, it is noise. */
const SLIP_S = 0.005;

/**
 * EVERY BEAT of this part of the song, sent a little ahead of itself to wait
 * for it, and only where the page is certain what the speaker is playing
 * (`heard.ts`). Runs until the answer is called.
 */
export const lightPads = (
  stage: PadStage,
  part: DjStage,
  /** Where the light leaves from. */
  origin: () => Origin,
) => {
  const beats = watchBeats(part, sampleAudio);
  // A browser's sound can hiccup after a light has been sent to wait for it,
  // so the two clocks are compared every time, and what waits is put right.
  let before: { seen: number; ms: number } | null = null;
  const look = () => {
    const at = heardPosition();
    if (at === null) {
      before = null;
      return;
    }
    const { rate } = playerState();
    const { look: now } = autoDjState();
    const seen = at + stage.leadS() * rate;
    const ms = performance.now();
    if (before) {
      const due = before.seen + ((ms - before.ms) / 1000) * rate;
      const slipS = (due - seen) / rate;
      if (Math.abs(slipS) > SLIP_S) stage.slip(slipS);
    }
    before = { seen, ms };
    const call = beats.next(seen, rate, now);
    if (call) stage.send(call, now, origin());
  };
  const forget = () => {
    before = null;
    beats.forget();
    stage.forget();
  };
  look();
  const timer = setInterval(look, LOOK_MS);
  let was = playerState();
  const unsubscribe = subscribePlayer(() => {
    const now = playerState();
    if (now.seekNonce !== was.seekNonce || now.rate !== was.rate) forget();
    was = now;
  });
  return () => {
    clearInterval(timer);
    forget();
    unsubscribe();
  };
};
