import { useCallback, useEffect, useRef } from 'react';

import { outputLatency } from '@modules/audio-session';
import {
  useFrameCallback,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
  type FrameInfo,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';

import { sampleAudio } from '@/lib/analyser';
import { audioEngine } from '@/lib/audioEngine';
import type { DjStage } from '@/lib/autoDj/director';
import {
  addCues,
  cuesOf,
  KICK,
  kickOf,
  litBy,
  LOOK_MS,
  moveCues,
  moveSpin,
  originOf,
  PICKED,
  watchBeats,
  type Call,
  type Cue,
  type Origin,
} from '@/lib/autoDj/show';
import { useAutoDjStore } from '@/store/autoDj';
import { usePlayerStore } from '@/store/player';

// ---------------------------------------------------------------------------
// THE LIGHT SHOW, RUN: `lib/autoDj/show.ts` says what each beat gets; this
// lands it on the beat, moves it, and hands the pads what they light from.
//
// ON THE BEAT IS A MATTER OF CLOCKS. The beat is timed against what the
// SPEAKER is playing (`audioEngine.heardPosition`), which runs up to a third of
// a second behind the playhead. The JS thread is sometimes busy, so a cue is
// sent EARLY with how long it has to wait, and the wait is counted out on the
// UI thread. Where the beat is not certain nothing is lit at all.
//
// THE GRID IS LIT ONCE A FRAME, here, and each pad is told only its own light,
// and only when it changes. Cues overlap, they never replace each other.
//
// WHAT WAS TURNED DOWN ON THE WAY HERE (Juan, 2026-12-15): light on every
// sound (the grid was always lit), one ring every eight bars (too seldom), the
// same ring on every beat (too much the same), figures on some beats only (not
// enough of a show), and a glow resting round the playing pad. ONLY THE PLAYING
// PAD STAYS LIT; the rest passes through.
// ---------------------------------------------------------------------------

export function usePadShow({
  active,
  box,
  lights,
  live,
  picks,
  playing,
  stage,
}: {
  /** The playing pad. */
  active: number | null;
  box: { width: number; height: number } | null;
  /** One a pad, written here: how lit it is, 0 to 1. */
  lights: readonly SharedValue<number>[];
  /** Off for Reduce Motion, and while a shuffle's own light runs. */
  live: boolean;
  /** Counts the taps, so the same pad picked again answers again. */
  picks: number;
  playing: boolean;
  stage: DjStage | null;
}): SharedValue<number> {
  const cues = useSharedValue<Cue[]>([]);
  const dark = useSharedValue(true);
  const spin = useSharedValue(0);
  const kick = useSharedValue(0);
  const shown = live && active !== null && box !== null;

  const onFrame = useCallback(
    ({ timeSincePreviousFrame }: FrameInfo) => {
      'worklet';
      if (!cues.value.length) {
        if (!dark.value) {
          dark.value = true;
          for (const light of lights) light.value = 0;
        }
        return;
      }
      const passed = (timeSincePreviousFrame ?? 16) / 1000;
      spin.value = moveSpin(spin.value, cues.value, passed);
      const next = moveCues(cues.value, passed);
      cues.value = next;
      dark.value = false;
      for (let i = 0; i < lights.length; i += 1) {
        const lit = litBy(next, i, spin.value);
        if (lights[i].value !== lit) lights[i].value = lit;
      }
    },
    [cues, dark, lights, spin],
  );
  const clock = useFrameCallback(onFrame, false);
  useEffect(() => {
    clock.setActive(shown);
    if (!shown) {
      cues.value = [];
      for (const light of lights) light.value = 0;
    }
  }, [clock, cues, lights, shown]);

  const from = useRef<Origin>({ column: 0, row: 0, wide: 1, tall: 1 });
  if (active !== null && box) {
    from.current = originOf(active, box.width, box.height);
  }

  const send = useCallback(
    (call: Call, picked = false) => {
      const add = cuesOf(call, useAutoDjStore.getState().look, from.current);
      // Added on the UI thread, where the cues move: read and written back
      // from here, the list would be a frame or two old.
      scheduleOnUI(() => {
        'worklet';
        cues.value = addCues(cues.value, add, picked);
      });
      kick.value = withDelay(
        call.wait * 1000,
        withSequence(
          withTiming(kickOf(add), { duration: KICK.upMs }),
          withTiming(0, { duration: KICK.downMs }),
        ),
      );
    },
    [cues, kick],
  );

  // EVERY BEAT, sent a little ahead of itself to wait for it.
  useEffect(() => {
    if (!stage || !shown || !playing) return;
    const beats = watchBeats(stage, sampleAudio);
    const look = () => {
      const { rate } = usePlayerStore.getState();
      const position = audioEngine.heardPosition(rate, outputLatency());
      if (position === null) return;
      const call = beats.next(position, rate, useAutoDjStore.getState().look);
      if (call) send(call);
    };
    const forget = () => {
      beats.forget();
      scheduleOnUI(() => {
        'worklet';
        cues.value = cues.value.filter(cue => cue.wait <= 0);
      });
    };
    look();
    const timer = setInterval(look, LOOK_MS);
    const unsubscribe = usePlayerStore.subscribe((now, before) => {
      // What is waiting was timed from the old place, or at the old speed.
      if (now.seekNonce !== before.seekNonce || now.rate !== before.rate) {
        forget();
      }
    });
    return () => {
      clearInterval(timer);
      forget();
      unsubscribe();
    };
  }, [cues, playing, send, shown, stage]);

  // A pad just picked, or that a shuffle or a cut landed on.
  const answered = useRef('');
  useEffect(() => {
    if (!shown) return;
    const pick = `${active}:${picks}`;
    if (answered.current === pick) return;
    answered.current = pick;
    send(PICKED, true);
  }, [active, picks, send, shown]);

  return kick;
}
