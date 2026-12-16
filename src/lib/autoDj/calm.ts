// ---------------------------------------------------------------------------
// AUTO DJ — THE SHOW, KEPT SAFE TO LOOK AT. A flash is light going up by a tenth
// of the brightest there is, and back; more than THREE IN A SECOND over a large
// area can set off a seizure (WCAG 2.3.1). The whole grid never did that, and it
// was thought to be enough. It is not: a rig, a sweep and an echo, each within
// the rule, flash over one another, and in a quick drop up to half of the 70
// sets broke it (worked out 2026-12-16; `test/unit/autoDjCalm.test.ts`).
//
// So every pad's light goes through here last, in the app and on the web:
// - MANY PADS GO UP TOGETHER ONLY ON A BEAT, three times a second at most.
// - Between beats a few may: the head of a wave, not a second flash.
// - No pad flashes more than three times a second.
// A pad that may not flash still glows, as far as is no flash, and keeps to it
// until its light falls again: let up late, it would be off the beat.
// ---------------------------------------------------------------------------

import { DJ_COLUMNS, DJ_ROWS } from './setLibrary';
import type { Cue } from './show';

const PADS = DJ_COLUMNS * DJ_ROWS;

/**
 * How far a pad's light may go up before it is a flash. Less in light mode: a
 * white pad darkening a little changes far more than a dark one lightening.
 */
export const GLOW = { dark: 0.28, light: 0.11 } as const;
/**
 * The most pads that go up together between beats: a row and one more, well
 * under a quarter of what the eye takes in at once. And what together is.
 */
const FEW = 8;
const TOGETHER_S = 0.12;
/** A light this young is its beat, and how long that stays open to others. */
const ON_BEAT_S = 0.07;
const OPEN_S = 0.035;
/** With a little over, for a frame that comes late. */
const SECOND = 1.1;
const LONG_AGO = 9;

/** How long a flash may take to reach its height. */
const RISE_S = 0.12;
/** Less than this is not yet a light going down. */
const TURNED = 0.04;

export type Calm = {
  /** What each pad shows. */
  lit: number[];
  /** The lowest, or while it flashes the highest, it has been since it turned. */
  turn: number[];
  /** 1 while it flashes, -1 while it may not, 0 between. */
  mood: number[];
  /** Seconds since each pad's last three flashes: three numbers a pad. */
  ages: number[];
  /** Seconds since the last three times many went up together. */
  beats: number[];
  /** Who went up just now, as [seconds ago, how many]. */
  rising: [number, number][];
};

export function newCalm(): Calm {
  'worklet';
  return {
    lit: Array<number>(PADS).fill(0),
    turn: Array<number>(PADS).fill(0),
    mood: Array<number>(PADS).fill(0),
    ages: Array<number>(PADS * 3).fill(LONG_AGO),
    beats: [LONG_AGO, LONG_AGO, LONG_AGO],
    rising: [],
  };
}

/**
 * One frame on. `wanted` is how lit the show would have each pad, `cues` what is
 * lighting them, `glow` one of `GLOW`.
 */
export function keepCalm(
  before: Calm,
  wanted: readonly number[],
  cues: readonly Cue[],
  passed: number,
  glow: number,
): Calm {
  'worklet';
  const lit = [...before.lit];
  const turn = [...before.turn];
  const mood = [...before.mood];
  const ages = before.ages.map(age => age + passed);
  let beats = before.beats.map(age => age + passed);
  const rising = before.rising
    .map(([age, many]): [number, number] => [age + passed, many])
    .filter(([age]) => age < TOGETHER_S);

  const asking: number[] = [];
  for (let i = 0; i < wanted.length; i += 1) {
    const want = wanted[i];
    // The brighter it is already, the more a little more is.
    const most = glow * (1 - turn[i] / 2);
    if (mood[i] === 1) {
      // Still the same flash, for as long as it takes to come up; what lights
      // it after that would be a second one on top.
      if (ages[i * 3] < RISE_S) turn[i] = Math.max(turn[i], want);
      lit[i] = Math.min(want, turn[i]);
      // On its way down: from here, up again is another.
      if (turn[i] - want > TURNED) {
        mood[i] = 0;
        turn[i] = want;
      }
    } else if (want - turn[i] <= most) {
      lit[i] = want;
      turn[i] = Math.min(turn[i], want);
      mood[i] = 0;
    } else {
      lit[i] = turn[i] + most;
      if (mood[i] === 0) asking.push(i);
    }
  }

  let room = FEW;
  let beat = false;
  for (const [, many] of rising) room -= many;
  if (asking.length > room) {
    const onBeat = cues.some(
      cue => !cue.again && cue.wait <= 0 && cue.age < ON_BEAT_S,
    );
    if (onBeat && beats[0] < OPEN_S) beat = true;
    else if (onBeat && beats[2] >= SECOND) {
      beats = [0, beats[0], beats[1]];
      beat = true;
    }
  }
  // All or none of them: part of a line is not a line.
  const may = beat || asking.length <= room;
  let risen = 0;
  for (const i of asking) {
    const own = i * 3;
    if (may && ages[own + 2] >= SECOND) {
      risen += 1;
      lit[i] = wanted[i];
      turn[i] = wanted[i];
      mood[i] = 1;
      ages[own + 2] = ages[own + 1];
      ages[own + 1] = ages[own];
      ages[own] = 0;
    } else mood[i] = -1;
  }
  if (risen && !beat) rising.push([0, risen]);
  return { lit, turn, mood, ages, beats, rising };
}
