import { useCallback, useEffect, useRef, useState } from 'react';

import { AppState } from 'react-native';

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
import { GLOW, keepCalm, newCalm, type Calm } from '@/lib/autoDj/calm';
import type { DjStage } from '@/lib/autoDj/director';
import { LEVEL, moveHeight, reliefsOf, type Relief } from '@/lib/autoDj/relief';
import {
  addCues,
  cuesOf,
  KICK,
  kickOf,
  liftBy,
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
// and only when it changes. Cues overlap, they never replace each other. A
// few of them lift the grid as well (`lib/autoDj/relief.ts`), so a pad is told
// how it stands too, and goes on moving for a moment after its light is out.
//
// WHAT WAS TURNED DOWN ON THE WAY HERE (Juan, 2026-12-15): light on every
// sound (the grid was always lit), one ring every eight bars (too seldom), the
// same ring on every beat (too much the same), figures on some beats only (not
// enough of a show), and a glow resting round the playing pad. ONLY THE PLAYING
// PAD STAYS LIT; the rest passes through.
// ---------------------------------------------------------------------------

/** Longer than any light lasts, a slow song's slowest sweep included. */
const STIRRED_MS = 8000;

/** False while another app, or the Lock Screen, is in front: nothing is seen. */
function useAwake(): boolean {
  const [awake, setAwake] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const listening = AppState.addEventListener('change', state =>
      setAwake(state !== 'background'),
    );
    return () => listening.remove();
  }, []);
  return awake;
}

export function usePadShow({
  active,
  box,
  lights,
  live,
  picks,
  playing,
  reliefs,
  scheme,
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
  /** One a pad, written here: how it stands. */
  reliefs: readonly SharedValue<Relief>[];
  scheme: 'light' | 'dark';
  stage: DjStage | null;
}): SharedValue<number> {
  const cues = useSharedValue<Cue[]>([]);
  const dark = useSharedValue(true);
  const spin = useSharedValue(0);
  const calm = useSharedValue<Calm>(newCalm());
  const calmAt = useSharedValue(0);
  const heights = useSharedValue<number[]>([]);
  const at = useSharedValue(-1);
  useEffect(() => {
    at.value = (active ?? 0) - 1;
  }, [active, at]);
  const kick = useSharedValue(0);
  const shown = live && active !== null && box !== null;
  const glow = GLOW[scheme];

  const onFrame = useCallback(
    ({ timeSincePreviousFrame, timestamp }: FrameInfo) => {
      'worklet';
      if (!cues.value.length && dark.value) return;
      const passed = (timeSincePreviousFrame ?? 16) / 1000;
      let next: Cue[] = [];
      if (cues.value.length) {
        spin.value = moveSpin(spin.value, cues.value, passed);
        next = moveCues(cues.value, passed);
        cues.value = next;
      }
      // What the show asks for, and what is safe to show of it (`calm.ts`).
      // Timed by the clock: no frame comes through here while the grid rests.
      const asked: number[] = [];
      for (let i = 0; i < lights.length; i += 1)
        asked.push(next.length ? Math.min(1, litBy(next, i, spin.value)) : 0);
      const shownLit = keepCalm(
        calm.value,
        asked,
        next,
        (timestamp - calmAt.value) / 1000,
        glow,
      );
      calm.value = shownLit;
      calmAt.value = timestamp;
      const high: number[] = [];
      for (let i = 0; i < lights.length; i += 1) {
        const lit = shownLit.lit[i];
        if (lights[i].value !== lit) lights[i].value = lit;
        const lift = next.length ? liftBy(next, i) : 0;
        high.push(moveHeight(heights.value[i] ?? 0, lift, passed));
      }
      heights.value = high;
      const stands = reliefsOf(high, at.value);
      dark.value = !next.length && !stands;
      for (let i = 0; i < reliefs.length; i += 1) {
        const relief = stands ? stands[i] : LEVEL;
        // LEVEL is one object: a pad that stays flat is told nothing.
        if (reliefs[i].value !== relief) reliefs[i].value = relief;
      }
    },
    [at, calm, calmAt, cues, dark, glow, heights, lights, reliefs, spin],
  );
  const clock = useFrameCallback(onFrame, false);
  // THE CLOCK RUNS WHILE THERE IS A LIGHT TO MOVE, and a while after the last:
  // it used to run for as long as his sheet was open, paused and dark too.
  const resting = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rest = useCallback(() => {
    if (resting.current === null) return;
    clearTimeout(resting.current);
    resting.current = null;
    clock.setActive(false);
  }, [clock]);
  const stir = useCallback(() => {
    if (resting.current === null) clock.setActive(true);
    else clearTimeout(resting.current);
    resting.current = setTimeout(rest, STIRRED_MS);
  }, [clock, rest]);
  const awake = useAwake();
  useEffect(() => {
    if (!shown) {
      rest();
      cues.value = [];
      heights.value = [];
      for (const light of lights) light.value = 0;
      for (const relief of reliefs) relief.value = LEVEL;
    }
  }, [cues, heights, lights, reliefs, rest, shown]);
  useEffect(() => rest, [rest]);

  const from = useRef<Origin>({ column: 0, row: 0, wide: 1, tall: 1 });
  if (active !== null && box) {
    from.current = originOf(active, box.width, box.height);
  }

  const send = useCallback(
    (call: Call, picked = false) => {
      stir();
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
    [cues, kick, stir],
  );

  // EVERY BEAT, sent a little ahead of itself to wait for it.
  useEffect(() => {
    if (!stage || !shown || !playing || !awake) return;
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
  }, [awake, cues, playing, send, shown, stage]);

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
