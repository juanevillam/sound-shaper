// ---------------------------------------------------------------------------
// AUTO DJ — WHAT IS COMING, for the DJ's screen. Pure reads of the stage the
// director publishes (`DjStage`) at a playhead, shared by the app and the web.
// ---------------------------------------------------------------------------

import { EIGHT_D_LEVELS, type EffectLevel } from '../shapeDsp';

import { type DjStage } from './director';
import { type DjState } from './plan';
import { type SectionKind } from './sections';

/** A part of the song, or the cut: the segment ending. */
export type DjCue = {
  what: SectionKind | 'cut';
  /** Bars where the sound has a pulse, else seconds of the sound. */
  unit: 'bars' | 'seconds';
  count: number;
};

/** A part this close is already here. */
const ARRIVED_S = 0.05;

/** The next thing to happen after `positionS`. */
export function nextCue(stage: DjStage, positionS: number): DjCue {
  const next = stage.sections.find(
    s =>
      s.startS > positionS + ARRIVED_S && s.startS < stage.endS - ARRIVED_S * 2,
  );
  const aheadS = Math.max(0, (next?.startS ?? stage.endS) - positionS);
  const unitS = stage.beatS > 0 ? stage.beatS * 4 : 1;
  return {
    what: next?.kind ?? 'cut',
    unit: stage.beatS > 0 ? 'bars' : 'seconds',
    count: Math.max(1, Math.ceil(aheadS / unitS - 0.01)),
  };
}

/** A beat worth showing. */
export type Pulse = {
  atS: number;
  /** 0 to 1. */
  strength: number;
  /** A part of the song starting on it: shown however quiet it is. */
  arrival: boolean;
  /** Inside a drop. */
  peak: boolean;
  /** Whether the beat is certain here. Where it is not, nothing is shown. */
  sure: boolean;
  /** Climbing into a drop, and how far up it is, 0 to 1; 0 elsewhere. */
  rise: number;
  /** Which beat of the song this is, counting from its first bar. */
  beat: number;
};

const ARRIVES = { peak: 1, other: 0.75 };
const ON_THE_BAR = { peak: 0.7, other: 0.5 };
const ON_THE_BEAT = { peak: 0.45, other: 0.33 };
/** What stands in for the beat of a sound that has none, in seconds. */
const NO_PULSE_S = 1.2;

/**
 * THE NEXT BEAT after `positionS`, `every` so many, and how much it means: a
 * part of the song arriving on it, the first of a bar, or just a beat. All of
 * them mean more inside a drop.
 */
export function nextPulse(
  stage: DjStage,
  positionS: number,
  every: number,
): Pulse | null {
  const beatS = stage.beatS || NO_PULSE_S;
  const stepS = beatS * every;
  const step = Math.floor((positionS - stage.firstBarS) / stepS + 1e-6) + 1;
  const atS = stage.firstBarS + step * stepS;
  if (atS >= stage.endS) return null;
  const part = stage.sections.find(
    s => s.startS <= atS + beatS / 2 && s.endS > atS + beatS / 2,
  );
  const where = part?.kind === 'peak' ? 'peak' : 'other';
  const arrival = !!part && Math.abs(part.startS - atS) < beatS / 2;
  const onBar = (((step * every) % 4) + 4) % 4 === 0;
  const strength = arrival ? ARRIVES : onBar ? ON_THE_BAR : ON_THE_BEAT;
  return {
    atS,
    arrival,
    peak: where === 'peak',
    sure:
      stage.beatS > 0 &&
      !!stage.sure[Math.max(0, Math.floor((step * every) / 4 + 1e-6))],
    rise:
      part?.kind === 'build'
        ? Math.min(1, (atS - part.startS) / (part.endS - part.startS))
        : 0,
    beat: step * every,
    strength: strength[where],
  };
}

/** How a ripple moves: what the effects that are on look like. */
export type PulseGait = {
  /** Pads a second. */
  speed: number;
  /** How soft its front and its tail are, in pads. */
  edge: number;
  tail: number;
  /** How hard it lands. */
  weight: number;
  /** How far behind its repeat follows, in pads; 0 for none. */
  echoes: number;
  /** Whether its light goes round, and how long a lap takes. */
  circles: boolean;
  lapS: number;
};

/**
 * EACH EFFECT HAS ITS OWN STEP, the one it has in the ear: an edit's speed is
 * the ring's, a room leaves a tail, an echo comes twice, and 8D goes round.
 */
export function pulseGait(look: DjState | null): PulseGait {
  const speed = look?.speed ?? 'original';
  const { pace, edge } = {
    spedUp: { pace: 13, edge: 0.45 },
    original: { pace: 9, edge: 0.55 },
    slowed: { pace: 6, edge: 0.7 },
    ultraSlowed: { pace: 4, edge: 0.9 },
  }[speed];
  const on = (level?: EffectLevel) => !!level && level !== 'off';
  const bass = on(look?.bass);
  const eightD = look?.eightD ?? 'off';
  return {
    speed: pace,
    edge: edge * (bass ? 1.3 : 1),
    tail: (on(look?.reverb) ? 2 : 1.2) * (bass ? 1.25 : 1),
    weight: (bass ? 1.3 : 1) * (on(look?.nextRoom) ? 0.6 : 1),
    echoes: on(look?.echo) ? 2.4 : 0,
    circles: on(eightD),
    lapS: eightD === 'off' ? 1 : EIGHT_D_LEVELS[eightD].periodSeconds / 2,
  };
}

/** How many pads away, in rings — what a beat travels outward through. */
export const padDistance = (a: number, b: number, columns: number): number =>
  Math.max(
    Math.abs(((a - 1) % columns) - ((b - 1) % columns)),
    Math.abs(Math.floor((a - 1) / columns) - Math.floor((b - 1) / columns)),
  );

/**
 * THE SHUFFLE'S SWEEP: the pads the light runs over on its way to `to`. It
 * visits others at random and always ends on the one that will play.
 */
export function sweepPath(
  to: number,
  count: number,
  steps: number,
  random: () => number,
): number[] {
  const path: number[] = [];
  while (path.length < steps - 1) {
    const id = 1 + Math.floor(random() * count);
    if (id !== to && id !== path[path.length - 1]) path.push(id);
  }
  return [...path, to];
}

/** When each step of a sweep lands, in ms: quick, then settling. */
export const sweepTimes = (steps: number, totalMs: number): number[] =>
  Array.from(
    { length: steps },
    (_, i) => totalMs * (1 - Math.sqrt(1 - ((i + 1) / steps) ** 2)),
  ).map(ms => Math.round(ms));
