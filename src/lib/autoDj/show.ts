// ---------------------------------------------------------------------------
// AUTO DJ — THE LIGHT SHOW on the 70 pads (Juan, 2026-12-15: "in a drone show
// style: not always the same. Some rows, some columns, sometimes a wave"). It
// is choreography, as the mix is: `directShow` says which figures a beat gets,
// and `lightAt` draws one, so both can be tested without a screen.
//
// A CONCERT'S RIG, IN TWO LAYERS (Juan, the same day: "more recurrent and more
// on beat, like a light show at a concert"):
//   · THE RIG HITS ON EVERY BEAT. Its figures light IN PLACE, all at once, and
//     fade before the next: columns chasing, rows trading, one half and then
//     the other. A wave that travels is never seen as on the beat, because it
//     is somewhere else by the next one;
//   · OVER IT, A SWEEP ON THE BAR, the waves and rings, as fast as the effects
//     that are on.
// Every four bars both layers change, and never to what they just were. A
// build climbs, a drop lights everything, and one calm phrase in four rests.
//
// NEVER THE WHOLE GRID MORE THAN ONCE A BAR, and no faster than the beat: large
// flashes past three a second are what photosensitive people cannot watch.
//
// NOTHING HERE IS RANDOM: the same set over the same song is the same show.
// ---------------------------------------------------------------------------

import { type DjStage } from './director';
import { rng, type DjState } from './plan';
import { DJ_COLUMNS, DJ_ROWS } from './setLibrary';
import { nextPulse, pulseGait, type Pulse, type PulseGait } from './stage';

export type Figure =
  /** Out from the playing pad, all ways, or along its row and column. */
  | 'ring'
  | 'cross'
  /** Whole rows or whole columns, leaving the playing pad's. */
  | 'rows'
  | 'columns'
  /** A wave over the grid, side to side, top to bottom, corner to corner. */
  | 'across'
  | 'down'
  | 'diagonal'
  /** The border closing in, or opening out. */
  | 'frame'
  /** Every other pad, and the others next time. */
  | 'checker'
  /** The rig, hitting in place: a column chasing, columns or rows trading, a
   *  half at a time, a quarter at a time. */
  | 'chase'
  | 'beams'
  | 'stripes'
  | 'halves'
  | 'quarters'
  /** Seven bands, as high as they are loud. */
  | 'bars'
  /** Drops falling down some of the columns. */
  | 'rain'
  /** The whole grid, at once. */
  | 'bloom'
  /** A drawing, for a part of the song arriving. */
  | 'picture';

/** A figure on its way: what a beat sent, and how far it has got. */
export type Cue = {
  figure: Figure;
  /** How far it has travelled, in pads. */
  front: number;
  /** 0 to 1. */
  strength: number;
  gait: PulseGait;
  /** The pad it left from. */
  column: number;
  row: number;
  /** A pad's width and height against their middle, so a ring is round. */
  wide: number;
  tall: number;
  /** The other way round: right to left, upward, outward. */
  flip: boolean;
  seed: number;
  /** Which beat of its phrase sent it: what the rig trades on. */
  step: number;
  /** Whether one small swell rides it: see `liftAt`. */
  lifts: boolean;
  /** Seconds until its beat is heard. */
  wait: number;
  /** Seconds since. */
  age: number;
  /** An echo's copy of another, which is no beat of its own: see `calm.ts`. */
  again: boolean;
  /** `bars` only: how loud each band was, 0 to 1, bass first. */
  levels: number[];
  /** `picture` only: which of `PICTURES`. */
  picture: number;
};

const IN_PLACE: readonly Figure[] = [
  'checker',
  'chase',
  'beams',
  'stripes',
  'halves',
  'quarters',
  'bars',
  'bloom',
];

/** How far a cue goes before it is over, in pads. */
export function reachOf(figure: Figure): number {
  'worklet';
  return IN_PLACE.includes(figure) ? 9 : 18;
}

// --- The pictures ---------------------------------------------------------

const draw = (rows: string): boolean[] =>
  [...rows.replace(/\s/g, '')].map(c => c === '#');

/** Seven by ten, like the grid. */
export const PICTURES = {
  play: draw(`
    .#.....  .##....  .###...  .####..  .#####.
    .#####.  .####..  .###...  .##....  .#.....`),
  up: draw(`
    ...#...  ..###..  .##.##.  ##...##  .......
    ...#...  ..###..  .##.##.  ##...##  .......`),
  down: draw(`
    .......  ##...##  .##.##.  ..###..  ...#...
    .......  ##...##  .##.##.  ..###..  ...#...`),
  bolt: draw(`
    ....##.  ...##..  ..##...  ..#####  .#####.
    ...##..  ...##..  ..##...  ..#....  .#.....`),
  wave: draw(`
    .......  .#.....  #.#....  #.#...#  #.#...#
    ...#.#.  ...#.#.  ....#..  .......  .......`),
  orbit: draw(`
    ..###..  .#...#.  #.....#  #.....#  #..#..#
    #..#..#  #.....#  #.....#  .#...#.  ..###..`),
} as const;
const PICTURE_NAMES = Object.keys(PICTURES) as (keyof typeof PICTURES)[];
const PICTURE_LIST = PICTURE_NAMES.map(name => PICTURES[name]);

const isOn = (level?: string) => !!level && level !== 'off';

const pictureFor = (look: DjState | null): number => {
  const name: keyof typeof PICTURES = isOn(look?.eightD)
    ? 'orbit'
    : isOn(look?.bass)
      ? 'bolt'
      : isOn(look?.reverb) || isOn(look?.echo)
        ? 'wave'
        : look?.speed === 'spedUp'
          ? 'up'
          : look?.speed === 'slowed' || look?.speed === 'ultraSlowed'
            ? 'down'
            : 'play';
  return PICTURE_NAMES.indexOf(name);
};

// --- The choreography -----------------------------------------------------

const PHRASE_BEATS = 16;

/** What sweeps on the bar, by the edit that is on. */
const SWEEPS: Record<DjState['speed'], readonly Figure[]> = {
  spedUp: ['across', 'diagonal', 'columns', 'ring', 'frame'],
  original: ['ring', 'across', 'cross', 'rows', 'frame', 'diagonal'],
  slowed: ['down', 'ring', 'rain', 'rows', 'diagonal', 'frame'],
  ultraSlowed: ['down', 'ring', 'rows', 'rain', 'cross'],
};
/** What the rig does on the beat. */
const RIG: readonly Figure[] = [
  'chase',
  'stripes',
  'halves',
  'bars',
  'beams',
  'quarters',
  'checker',
];

/** How hard each beat of a bar lands: the one, then the backbeat. */
const ACCENT = [1, 0.7, 0.86, 0.7] as const;

/** A set's own order through `of`, turned by one each time round. */
const pickFrom = (
  of: readonly Figure[],
  setId: number,
  phrase: number,
): Figure => {
  const random = rng(setId * 7919 + of.length);
  const order = of
    .map(figure => ({ figure, at: random() }))
    .sort((a, b) => a.at - b.at)
    .map(({ figure }) => figure);
  const turn = phrase + Math.floor(phrase / order.length);
  return order[((turn % order.length) + order.length) % order.length];
};

/** What a beat gets, one or more figures at once. */
export type ShowStep = Pick<
  Cue,
  'figure' | 'strength' | 'flip' | 'seed' | 'step' | 'picture' | 'lifts'
>;

export function directShow(
  setId: number,
  look: DjState | null,
  { arrival, beat, peak, rise, sure }: Pulse,
): ShowStep[] {
  // DARK RATHER THAN WRONG (Juan, 2026-12-15): "it can be off, but I do not
  // want them to miss a beat".
  if (!sure) return [];
  const phrase = Math.floor(beat / PHRASE_BEATS);
  const inPhrase = beat - phrase * PHRASE_BEATS;
  const bar = Math.floor(inPhrase / 4);
  const beatOfBar = inPhrase % 4;
  const step = (figure: Figure, power: number, lifts = false): ShowStep => ({
    figure,
    lifts,
    strength: Math.min(1, power),
    flip: bar % 2 === 1,
    seed: setId * 101 + phrase * 13 + beat,
    step: inPhrase,
    picture: pictureFor(look),
  });
  const rig = pickFrom(RIG, setId, phrase);
  const sweep = pickFrom(SWEEPS[look?.speed ?? 'original'], setId, phrase);

  if (arrival) {
    return peak
      ? [step('bloom', 1), step('ring', 1, true)]
      : [step('picture', 0.85)];
  }
  // A drop's own first beat of the bar lights the whole grid, softly, under
  // the rig; the rest of it is the rig at full and a sweep every other beat.
  if (peak) {
    const hit = step(rig, 0.95 * ACCENT[beatOfBar]);
    if (beatOfBar === 0)
      return [step('bloom', 0.5), hit, step(sweep, 0.8, bar % 2 === 0)];
    return beatOfBar === 2 ? [hit, step(sweep, 0.6)] : [hit];
  }
  // A build climbs: the chase, harder every bar until the drop.
  if (rise) {
    const power = (0.4 + 0.6 * rise) * ACCENT[beatOfBar];
    return [step('chase', power, inPhrase === 0)];
  }
  // One calm phrase in four rests on the one and the three.
  if (((phrase % 4) + 4) % 4 === 3) {
    if (beatOfBar === 0) return [step(sweep, 0.5)];
    return beatOfBar === 2 ? [step(rig, 0.3)] : [];
  }
  const hit = step(rig, 0.74 * ACCENT[beatOfBar]);
  return beatOfBar === 0 ? [hit, step(sweep, 0.66, bar === 0)] : [hit];
}

// --- Drawing one ----------------------------------------------------------

/**
 * HOW LIT A PAD IS BY A CUE, 0 to 1. A worklet: it runs for every pad and
 * every cue on every frame.
 */
export function lightAt(
  cue: Cue,
  column: number,
  row: number,
  spin: number,
): number {
  'worklet';
  const { figure, flip, front, gait, seed, strength } = cue;
  const across = (column - cue.column) * cue.wide;
  const down = (row - cue.row) * cue.tall;
  const last = { column: DJ_COLUMNS - 1, row: DJ_ROWS - 1 };

  // Figures that light in place and fade.
  const fade = front < 0 ? 0 : Math.exp(-front * 0.36);
  switch (figure) {
    case 'checker':
      return (column + row + cue.step) % 2 === 0 ? strength * fade : 0;
    case 'chase': {
      // A column a beat, there and back, with the one it came from behind it.
      const lap = 2 * last.column;
      const turn = cue.step % lap;
      const at = turn > last.column ? lap - turn : turn;
      const behind = Math.abs(column - at);
      return behind > 1 ? 0 : strength * fade * (behind ? 0.4 : 1);
    }
    case 'beams':
      return (column + cue.step) % 2 === 0 ? strength * fade : 0;
    case 'stripes':
      return (row + cue.step) % 2 === 0 ? strength * fade : 0;
    case 'halves': {
      const side = column - last.column / 2;
      const here = cue.step % 2 === 0 ? side <= 0 : side >= 0;
      // Brightest at the edge it comes from.
      return here ? strength * fade * (0.45 + 0.18 * Math.abs(side)) : 0;
    }
    case 'quarters': {
      const right = column > last.column / 2 ? 1 : 0;
      const low = row > last.row / 2 ? 1 : 0;
      // Round the grid, clockwise.
      return (low ? 3 - right : right) === cue.step % 4 ? strength * fade : 0;
    }
    case 'bloom':
      return (
        strength * fade * Math.max(0.35, 1 - Math.hypot(across, down) * 0.07)
      );
    case 'bars': {
      const top = (cue.levels[column] ?? 0) * DJ_ROWS;
      const height = DJ_ROWS - row;
      if (height > top + 0.5) return 0;
      return strength * fade * (height > top - 0.5 ? 1 : 0.55);
    }
    case 'picture': {
      if (!PICTURE_LIST[cue.picture]?.[row * DJ_COLUMNS + column]) return 0;
      // Drawn from the foot up, then held a moment.
      const since = front - (last.row - row) * 0.3;
      if (since < 0) return 0;
      return strength * Math.min(1, since) * Math.exp(-since * 0.14);
    }
    default:
      break;
  }

  // Figures that travel: how far along the way this pad is.
  let way = 0;
  let shade = 1;
  if (figure === 'ring' || figure === 'cross') {
    if (figure === 'cross' && column !== cue.column && row !== cue.row)
      return 0;
    way = Math.hypot(across, down);
    if (way < 0.4) return 0;
    // A soft one dies a few pads out; a strong one crosses the grid.
    shade = Math.exp(-way * (0.5 - 0.42 * strength));
    if (gait.circles) {
      shade *=
        0.2 +
        0.8 *
          Math.pow((1 + Math.cos(Math.atan2(down, across) - spin)) / 2, 1.5);
    }
  } else if (figure === 'rows') {
    way = Math.abs(row - cue.row);
    shade = row % 2 ? 0.6 : 1;
  } else if (figure === 'columns') {
    way = Math.abs(column - cue.column) * 1.4;
    shade = column % 2 ? 0.6 : 1;
  } else if (figure === 'across') {
    way = (flip ? last.column - column : column) * 1.5;
  } else if (figure === 'down') {
    way = flip ? last.row - row : row;
  } else if (figure === 'diagonal') {
    way = (column + (flip ? last.row - row : row)) * 0.65;
  } else if (figure === 'frame') {
    const edge = Math.min(column, last.column - column, row, last.row - row);
    way = (flip ? 3 - edge : edge) * 2;
    shade = 1 - edge * 0.12;
  } else if (figure === 'rain') {
    const chance = Math.abs(Math.sin((column + 1) * 12.9898 + seed) * 43758.5);
    const own = chance - Math.floor(chance);
    if (own < 0.35) return 0;
    way = row + own * 5;
    shade = 0.55 + own * 0.45;
  }
  const off = way - front;
  const band = off > 0 ? off / gait.edge : off / gait.tail;
  if (band > 2.4 || band < -2.4) return 0;
  return strength * shade * Math.exp(-band * band);
}

/** How far round its middle a swell reaches, in pads: about a fingertip. */
const SWELL = 0.85;

/**
 * HOW HIGH A CUE LIFTS A PAD, 0 to 1 (`relief.ts`). COLOUR CARRIES THE BEAT AND
 * SIZE IS THE ACCENT (Juan, 2026-12-15): for one build every light lifted the
 * pads under it, so a lit column swelled whole and the grid never sat still,
 * "and it is tiring". Now one swell rides one wave, along the playing pad's own
 * row or column, or stands on the playing pad itself.
 */
export function liftAt(cue: Cue, column: number, row: number): number {
  'worklet';
  const { figure, flip, front, lifts, strength } = cue;
  if (!lifts) return 0;
  const last = { column: DJ_COLUMNS - 1, row: DJ_ROWS - 1 };
  // Where its middle is. The same way its light goes, in `lightAt`.
  let x = cue.column;
  let y = cue.row;
  let fade = 1;
  if (figure === 'across') {
    x = front / 1.5;
    if (flip) x = last.column - x;
  } else if (figure === 'down') {
    y = flip ? last.row - front : front;
  } else if (figure === 'diagonal') {
    const along = front / 0.65 / (last.column + last.row);
    x = along * last.column;
    y = (flip ? 1 - along : along) * last.row;
  } else if (figure === 'rain') {
    y = front;
  } else {
    // The rest leave from the playing pad, or close in on it.
    fade = Math.exp(-front * 0.36);
  }
  const apart = Math.hypot(column - x, row - y) / SWELL;
  if (apart > 2.4) return 0;
  return Math.min(1, strength * 1.4) * fade * Math.exp(-apart * apart);
}

// --- Running it -----------------------------------------------------------
//
// What the app's `usePadShow` and the web's `padShow` both do, apart from the
// clock they do it on.

/** A pad just picked always answers with a ring this strong. */
const PICK = 0.9;
/** The most figures on the grid at once. */
const MOST = 12;
/** How much the playing pad jumps on a beat. */
export const KICK = { size: 0.07, upMs: 50, downMs: 260 };
/** Below this share of the song's own peak, a beat is not worth lighting. */
const QUIET = 0.12;
/** How far ahead of its beat a cue is sent, to wait for it. */
const LOOKAHEAD_S = 0.3;
/** How often the next beat is looked for. */
export const LOOK_MS = 60;
/**
 * Beats closer than this, in real seconds, are lit one in two: three of them
 * have to take more than a second (`calm.ts`).
 */
const FASTEST_S = 0.375;
/** Where a ring starts, in pads, so it is ON the next pad on the beat. */
const RING_START = 0.9;
/** The part of the spectrum the bars are drawn from. */
const BAND_HZ = { low: 45, high: 13500 };

/** Where the light leaves from, and the shape of a pad, for round rings. */
export type Origin = Pick<Cue, 'column' | 'row' | 'wide' | 'tall'>;
export const originOf = (
  setId: number,
  width: number,
  height: number,
): Origin => {
  const w = width / DJ_COLUMNS;
  const h = height / DJ_ROWS;
  return {
    column: (setId - 1) % DJ_COLUMNS,
    row: Math.floor((setId - 1) / DJ_COLUMNS),
    wide: (w * 2) / (w + h),
    tall: (h * 2) / (w + h),
  };
};

/** What to light, how loud the moment is, and how long until it is heard. */
export type Call = {
  steps: ShowStep[];
  loud: number;
  levels: number[];
  wait: number;
};

/** A pad just picked, or one a shuffle or a cut landed on. */
export const PICKED: Call = {
  steps: [
    {
      figure: 'ring',
      lifts: true,
      strength: PICK,
      flip: false,
      seed: 0,
      step: 0,
      picture: 0,
    },
  ],
  loud: 1,
  levels: [],
  wait: 0,
};

/** A call, as the cues that light it. */
export function cuesOf(
  { levels, loud, steps, wait }: Call,
  look: DjState | null,
  origin: Origin,
): Cue[] {
  const gait = pulseGait(look);
  return steps.flatMap((step): Cue[] => {
    const cue: Cue = {
      ...step,
      ...origin,
      gait,
      levels,
      wait,
      age: 0,
      again: false,
      strength: Math.min(1, step.strength * gait.weight * loud),
      front: step.figure === 'ring' || step.figure === 'cross' ? RING_START : 0,
    };
    // An echo is the same thing again, a step behind and fainter.
    return gait.echoes && step.figure !== 'picture'
      ? [
          {
            ...cue,
            front: cue.front - gait.echoes,
            strength: cue.strength * 0.55,
            lifts: false,
            again: true,
          },
          cue,
        ]
      : [cue];
  });
}

/** How far the playing pad jumps for these. */
export const kickOf = (cues: readonly Cue[]): number =>
  Math.max(...cues.map(cue => cue.strength)) * KICK.size;

/** New cues over the ones still going. */
export function addCues(now: Cue[], add: Cue[], picked: boolean): Cue[] {
  'worklet';
  // The pad that was left steps back, so the new one is the one seen.
  const before = picked
    ? now.map(cue => ({ ...cue, strength: cue.strength * 0.35 }))
    : now;
  return [...before, ...add].slice(-MOST);
}

/** Every cue `passed` seconds on, without the ones that are over. */
export function moveCues(cues: readonly Cue[], passed: number): Cue[] {
  'worklet';
  const next: Cue[] = [];
  for (const cue of cues) {
    // A dropped frame may slow a wave; it may not put off a beat.
    const wait = cue.wait - passed;
    const moved = wait > 0 ? 0 : Math.min(0.05, Math.min(passed, -wait));
    const front = cue.front + moved * cue.gait.speed;
    if (front < reachOf(cue.figure))
      next.push({ ...cue, front, wait, age: cue.age + moved });
  }
  return next;
}

/** The lap 8D's light is on, `passed` seconds on from `spin`. */
export function moveSpin(
  spin: number,
  cues: readonly Cue[],
  passed: number,
): number {
  'worklet';
  const { lapS } = cues[cues.length - 1].gait;
  return (spin + (passed / lapS) * 2 * Math.PI) % (2 * Math.PI);
}

/**
 * How lit pad `i` (from 0) is, 0 to 1, in steps too small to see: a pad told
 * the same thing twice does nothing.
 */
export function litBy(cues: readonly Cue[], i: number, spin: number): number {
  'worklet';
  let lit = 0;
  for (const cue of cues) {
    if (cue.wait > 0) continue;
    lit += lightAt(cue, i % DJ_COLUMNS, Math.floor(i / DJ_COLUMNS), spin);
  }
  return lit < 0.01 ? 0 : Math.round(lit * 64) / 64;
}

/** How high pad `i` (from 0) is lifted, 0 to 1. */
export function liftBy(cues: readonly Cue[], i: number): number {
  'worklet';
  let lift = 0;
  for (const cue of cues) {
    if (cue.wait > 0 || !cue.lifts) continue;
    lift = Math.max(
      lift,
      liftAt(cue, i % DJ_COLUMNS, Math.floor(i / DJ_COLUMNS)),
    );
  }
  return lift < 0.01 ? 0 : lift;
}

/**
 * EVERY BEAT, CALLED A LITTLE AHEAD OF ITSELF to wait for it. Ask `next` every
 * `LOOK_MS` with the place the SPEAKER is at; it answers once a beat.
 */
export function watchBeats(
  stage: DjStage,
  sample: (
    bands: Float32Array,
    lowHz: number,
    highHz: number,
  ) => { active: boolean; rms: number },
) {
  const bands = new Float32Array(DJ_COLUMNS);
  let due = -1;
  let peak = 0.05;
  /** How loud the last beat's worth was: a beat is sent before it sounds. */
  let recent = 0;
  return {
    /** The place or the speed changed: what was called no longer stands. */
    forget: () => {
      due = -1;
    },
    next: (heardS: number, rate: number, look: DjState | null): Call | null => {
      const { active: heard, rms } = sample(bands, BAND_HZ.low, BAND_HZ.high);
      peak = Math.max(0.02, rms, peak * 0.997);
      recent = Math.max(heard ? rms / peak : 0, recent * 0.89);
      // A beat called from further on than anything is called from was called
      // from a place the song has left: for a moment after a jump the engine
      // still says the old one. Kept, the show stood dark until the song got
      // back there, two minutes in where he had been started at two minutes.
      if (due - heardS > 2 * LOOKAHEAD_S * rate) due = -1;
      const beatS = stage.beatS / rate;
      const every = beatS > 0 && beatS < FASTEST_S ? 2 : 1;
      const pulse = nextPulse(stage, Math.max(heardS, due + 0.05), every);
      if (!pulse) return null;
      const inS = (pulse.atS - heardS) / rate;
      if (inS > LOOKAHEAD_S) return null;
      due = pulse.atS;
      if (recent < QUIET && !pulse.arrival) return null;
      const steps = directShow(stage.setId, look, pulse);
      if (!steps.length) return null;
      return {
        steps,
        loud: 0.6 + 0.4 * Math.min(1, recent),
        // Music falls away toward the treble; tilted back for the bars.
        levels: Array.from(bands, (band, i) =>
          Math.min(1, band ** 1.3 * (0.85 + 0.2 * i)),
        ),
        wait: Math.max(0, inS),
      };
    },
  };
}
