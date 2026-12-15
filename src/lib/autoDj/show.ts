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

import { rng, type DjState } from './plan';
import { DJ_COLUMNS, DJ_ROWS } from './setLibrary';
import { type Pulse, type PulseGait } from './stage';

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
  /** Seconds until its beat is heard. */
  wait: number;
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
  'figure' | 'strength' | 'flip' | 'seed' | 'step' | 'picture'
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
  const step = (figure: Figure, power: number): ShowStep => ({
    figure,
    strength: Math.min(1, power),
    flip: bar % 2 === 1,
    seed: setId * 101 + phrase * 13 + beat,
    step: inPhrase,
    picture: pictureFor(look),
  });
  const rig = pickFrom(RIG, setId, phrase);
  const sweep = pickFrom(SWEEPS[look?.speed ?? 'original'], setId, phrase);

  if (arrival) {
    return peak ? [step('bloom', 1), step('ring', 1)] : [step('picture', 0.85)];
  }
  // A drop's own first beat of the bar lights the whole grid, softly, under
  // the rig; the rest of it is the rig at full and a sweep every other beat.
  if (peak) {
    const hit = step(rig, 0.95 * ACCENT[beatOfBar]);
    if (beatOfBar === 0) return [step('bloom', 0.5), hit, step(sweep, 0.8)];
    return beatOfBar === 2 ? [hit, step(sweep, 0.6)] : [hit];
  }
  // A build climbs: the chase, harder every bar until the drop.
  if (rise) return [step('chase', (0.4 + 0.6 * rise) * ACCENT[beatOfBar])];
  // One calm phrase in four rests on the one and the three.
  if (((phrase % 4) + 4) % 4 === 3) {
    if (beatOfBar === 0) return [step(sweep, 0.5)];
    return beatOfBar === 2 ? [step(rig, 0.3)] : [];
  }
  const hit = step(rig, 0.74 * ACCENT[beatOfBar]);
  return beatOfBar === 0 ? [hit, step(sweep, 0.66)] : [hit];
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
