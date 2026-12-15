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
import { DJ_COLUMNS, DJ_ROWS } from '@/lib/autoDj/setLibrary';
import {
  directShow,
  lightAt,
  reachOf,
  type Cue,
  type ShowStep,
} from '@/lib/autoDj/show';
import { nextPulse, pulseGait } from '@/lib/autoDj/stage';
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

/** A pad just picked always answers with a ring this strong. */
const PICK = 0.9;
/** The most figures on the grid at once. */
const MOST = 12;
/** How much the playing pad jumps on a beat. */
const KICK = 0.07;
/** Below this share of the song's own peak, a beat is not worth lighting. */
const QUIET = 0.12;
/** How far ahead of its beat a cue is sent, to wait for it. */
const LOOKAHEAD_S = 0.3;
/** How often the next beat is looked for. */
const LOOK_MS = 60;
/** Beats closer than this, in real seconds, are lit one in two. */
const FASTEST_S = 0.34;
/** Where a ring starts, in pads, so it is ON the next pad on the beat. */
const RING_START = 0.9;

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
      const { lapS } = cues.value[cues.value.length - 1].gait;
      spin.value = (spin.value + (passed / lapS) * 2 * Math.PI) % (2 * Math.PI);
      const next: Cue[] = [];
      for (const cue of cues.value) {
        // A dropped frame may slow a wave; it may not put off a beat.
        const wait = cue.wait - passed;
        const moved = wait > 0 ? 0 : Math.min(0.05, Math.min(passed, -wait));
        const front = cue.front + moved * cue.gait.speed;
        if (front < reachOf(cue.figure)) next.push({ ...cue, front, wait });
      }
      cues.value = next;
      dark.value = false;
      for (let i = 0; i < lights.length; i += 1) {
        let lit = 0;
        for (const cue of next) {
          if (cue.wait > 0) continue;
          lit += lightAt(
            cue,
            i % DJ_COLUMNS,
            Math.floor(i / DJ_COLUMNS),
            spin.value,
          );
        }
        // Only what can be seen to have changed: a pad that is told nothing
        // does nothing.
        const seen = lit < 0.01 ? 0 : Math.round(lit * 64) / 64;
        if (lights[i].value !== seen) lights[i].value = seen;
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

  const from = useRef({ column: 0, row: 0, wide: 1, tall: 1 });
  if (active !== null && box) {
    const w = box.width / DJ_COLUMNS;
    const h = box.height / DJ_ROWS;
    from.current = {
      column: (active - 1) % DJ_COLUMNS,
      row: Math.floor((active - 1) / DJ_COLUMNS),
      wide: (w * 2) / (w + h),
      tall: (h * 2) / (w + h),
    };
  }

  const send = useCallback(
    (
      steps: ShowStep[],
      loud: number,
      levels: number[],
      wait: number,
      picked = false,
    ) => {
      if (!steps.length) return;
      const gait = pulseGait(useAutoDjStore.getState().look);
      const add = steps.flatMap((step): Cue[] => {
        const cue: Cue = {
          ...step,
          ...from.current,
          gait,
          levels,
          wait,
          strength: Math.min(1, step.strength * gait.weight * loud),
          front:
            step.figure === 'ring' || step.figure === 'cross' ? RING_START : 0,
        };
        // An echo is the same thing again, a step behind and fainter.
        return gait.echoes && step.figure !== 'picture'
          ? [
              {
                ...cue,
                front: cue.front - gait.echoes,
                strength: cue.strength * 0.55,
              },
              cue,
            ]
          : [cue];
      });
      // Added on the UI thread, where the cues move: read and written back
      // from here, the list would be a frame or two old.
      scheduleOnUI(() => {
        'worklet';
        // The pad that was left steps back, so the new one is the one seen.
        const before = picked
          ? cues.value.map(cue => ({ ...cue, strength: cue.strength * 0.35 }))
          : cues.value;
        cues.value = [...before, ...add].slice(-MOST);
      });
      const power = Math.max(...add.map(cue => cue.strength));
      kick.value = withDelay(
        wait * 1000,
        withSequence(
          withTiming(power * KICK, { duration: 50 }),
          withTiming(0, { duration: 260 }),
        ),
      );
    },
    [cues, kick],
  );

  // EVERY BEAT, sent a little ahead of itself to wait for it.
  useEffect(() => {
    if (!stage || !shown || !playing) return;
    const bands = new Float32Array(DJ_COLUMNS);
    let due = -1;
    let peak = 0.05;
    /** How loud the last beat's worth was: a beat is sent before it sounds. */
    let recent = 0;
    const look = () => {
      const { rate } = usePlayerStore.getState();
      const position = audioEngine.heardPosition(rate, outputLatency());
      if (position === null) return;
      const { active: heard, rms } = sampleAudio(bands, 45, 13500);
      peak = Math.max(0.02, rms, peak * 0.997);
      recent = Math.max(heard ? rms / peak : 0, recent * 0.89);
      const beatS = stage.beatS / rate;
      const every = beatS > 0 && beatS < FASTEST_S ? 2 : 1;
      const next = nextPulse(stage, Math.max(position, due + 0.05), every);
      if (!next) return;
      const inS = (next.atS - position) / rate;
      if (inS > LOOKAHEAD_S) return;
      due = next.atS;
      if (recent < QUIET && !next.arrival) return;
      send(
        directShow(stage.setId, useAutoDjStore.getState().look, next),
        0.6 + 0.4 * Math.min(1, recent),
        // Music falls away toward the treble; tilted back for the bars.
        Array.from(bands, (band, i) =>
          Math.min(1, band ** 1.3 * (0.85 + 0.2 * i)),
        ),
        Math.max(0, inS),
      );
    };
    const forget = () => {
      due = -1;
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
    send(
      [
        {
          figure: 'ring',
          strength: PICK,
          flip: false,
          seed: 0,
          step: 0,
          picture: 0,
        },
      ],
      1,
      [],
      0,
      true,
    );
  }, [active, picks, send, shown]);

  return kick;
}
