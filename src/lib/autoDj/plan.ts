// ---------------------------------------------------------------------------
// AUTO DJ — THE MIX AS DATA. The types every part of Auto DJ shares, and the
// two reads the director makes of a timeline. What a set IS lives in
// `setLibrary.ts`; how one is played over a song is `choreography.ts`; which
// part of which song plays next is `set.ts`.
//
// A MIX IS DATA, NOT A RUNNING PROCESS. That is what makes starting mid-sound
// or after a scrub cheap — a fold of the timeline up to the playhead
// (`stateAt`) — and it is what makes a set repeatable: the same set over the
// same song is the same timeline every time.
// ---------------------------------------------------------------------------

import { type EffectLevel } from '../shapeDsp';
import { type StyleId } from '../styles';

/**
 * How DJ Juan plays: off, mixing only the playing sound in a loop (`sound`),
 * or cutting the whole library together as a night (`all`).
 */
export type AutoDjMode = 'off' | 'sound' | 'all';
export type ActiveAutoDjMode = Exclude<AutoDjMode, 'off'>;
export const ACTIVE_AUTO_DJ_MODES: readonly ActiveAutoDjMode[] = [
  'sound',
  'all',
];

export const isActiveAutoDjMode = (value: unknown): value is ActiveAutoDjMode =>
  typeof value === 'string' &&
  (ACTIVE_AUTO_DJ_MODES as readonly string[]).includes(value);

/** The speed edit a moment is in, by the name a person knows it by. */
export type DjSpeed = 'original' | StyleId;

/** Everything the DJ moves. */
export type DjState = {
  gains: number[];
  nextRoom: EffectLevel;
  echo: EffectLevel;
  reverb: EffectLevel;
  bass: EffectLevel;
  eightD: EffectLevel;
  rate: number;
  keepPitch: boolean;
  /** Which edit `rate` belongs to — what the DJ's screen prints. */
  speed: DjSpeed;
};

export type DjMove = { atS: number } & Partial<DjState>;

export type Mix = {
  /** The set this timeline plays (`setLibrary.ts`). */
  setId: number;
  /** Sorted by `atS`; the first carries the whole state it starts from. */
  moves: DjMove[];
};

/** An untouched sound. */
export const restState = (): DjState => ({
  gains: [0, 0, 0, 0, 0],
  nextRoom: 'off',
  echo: 'off',
  reverb: 'off',
  bass: 'off',
  eightD: 'off',
  rate: 1,
  keepPitch: true,
  speed: 'original',
});

/** mulberry32 — small, fast, and the same sequence for the same seed. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mean = (xs: number[]): number =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

/** Bars where the music comes back in hard after something quieter. */
export function findDrops(bars: number[]): number[] {
  const drops: number[] = [];
  for (let i = 4; i < bars.length - 1; i += 1) {
    const after = mean(bars.slice(i, i + 2));
    const before = mean(bars.slice(i - 4, i));
    if (after >= 0.75 && before <= after * 0.62) {
      if (!drops.length || i - drops[drops.length - 1] >= 8) drops.push(i);
    }
  }
  return drops;
}

/** The whole state the mix has reached by `atS` — a fold of its moves. */
export function stateAt(mix: Mix, atS: number): DjState {
  const state = restState();
  for (const move of mix.moves) {
    if (move.atS > atS) break;
    const { atS: _at, ...rest } = move;
    Object.assign(state, rest);
  }
  return state;
}

/** Index of the first move strictly after `atS`. */
export function nextMoveIndex(mix: Mix, atS: number): number {
  let lo = 0;
  let hi = mix.moves.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (mix.moves[mid].atS <= atS) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
