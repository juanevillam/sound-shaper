// ---------------------------------------------------------------------------
// AUTO DJ — THE 70 SETS. DJ Juan does not improvise (Juan, 2026-12-15): he
// plays one of these, and the only thing left to chance is WHICH. A set is a
// complete plan — what a verse, a drop, its second half and a breakdown each
// sound like, how he gets into a drop, what he does on a phrase line, and how
// he leaves — built from the same Styles and add-ons the Shape sheet has. The
// same set over the same song plays the same way every time, so a set somebody
// likes is one they can come back to by its number.
//
// 70 IS A 7 × 10 GRID, AND BOTH AXES MEAN SOMETHING. A column is what the set
// is built on (slowed, ultra slowed, sped up, bass, space, 8D, echo); a row is
// how hard it goes, calm at the top. That is also the grid the screen draws. It
// was 77 for a day, with a column of mixtures that was no one effect: ten rows
// give the pads more room, and Echo had no column (Juan, 2026-12-15).
//
// THREE RULES EVERY SET KEEPS (`test/unit/autoDjSetLibrary.test.ts`):
//   · a scene stacks at most three add-ons, and never falls so far under the
//     set's level that the leveller cannot hold it (`loudness.ts`);
//   · between two scenes at most two effects switch on or off, because each
//     switch is a short drop-out (`choreography.ts`);
//   · a column is true to its name.
//
// THE NAMES ARE PROPER NAMES, like song titles, so they are not translated. A
// word or two that says how the set feels. Some lean on what Juan likes (space,
// speed, games), but none may need explaining: the literal references were
// turned down (Juan, 2026-12-15).
// ---------------------------------------------------------------------------

import { EQ_PRESETS, type EffectLevel } from '../shapeDsp';
import { styleSettings, type StyleId, type StyleIntensity } from '../styles';

import { type DjSpeed } from './plan';

// --- Curves ---------------------------------------------------------------

export type Curve = readonly number[];

/** The DJ's own curves, beside the sheet's presets. Whole dB, like a slider. */
const OWN_CURVES = {
  // Kick and air up, the middle scooped: the club sound.
  smile: [4, 1, -2, 1, 3],
  // The low end pushed forward.
  punch: [4, 3, 0, -1, 1],
  // Bass taken out from under it: a breakdown's thin, far sound.
  thin: [-8, -5, 0, 2, 1],
  // Dark and heavy: the top rolled off.
  deep: [3, 3, -2, -5, -7],
  // Shimmer on top.
  air: [-2, -1, 0, 2, 5],
} as const;

type PresetKey = 'flat' | 'bass' | 'vocal' | 'treble' | 'warm' | 'bright';
export type CurveName = PresetKey | keyof typeof OWN_CURVES;

export const curve = (name: CurveName): number[] => [
  ...(name in OWN_CURVES
    ? OWN_CURVES[name as keyof typeof OWN_CURVES]
    : (EQ_PRESETS.find(p => p.i18nKey === name)?.gains ?? [0, 0, 0, 0, 0])),
];

// --- A set ----------------------------------------------------------------

/** The columns of the grid. */
export const DJ_FAMILIES = [
  'slowed',
  'ultra',
  'spedUp',
  'bass',
  'space',
  'orbit',
  'echo',
] as const;
export type DjFamily = (typeof DJ_FAMILIES)[number];

export const DJ_COLUMNS = DJ_FAMILIES.length;
export const DJ_ROWS = 10;

/** What one part of a song sounds like under a set. */
export type Scene = {
  speed: DjSpeed;
  intensity: StyleIntensity;
  eq: CurveName;
  reverb: EffectLevel;
  echo: EffectLevel;
  bass: EffectLevel;
  eightD: EffectLevel;
};

/** THE WAY INTO A DROP — the last bars before it. */
export type Into =
  /** The filter closes a beat at a time, and the drop opens it. */
  | 'filter'
  /** It walks next door, and the drop comes through the wall. */
  | 'wall'
  /** The speed sinks a step a bar. */
  | 'sink'
  /** The speed climbs a step a bar. */
  | 'climb'
  /** A vinyl brake over the last bar. */
  | 'brake'
  /** The filter slams shut and open on the beat. */
  | 'chop'
  /** The bass goes out from under it. */
  | 'hush'
  /** The filter closes while the speed climbs. */
  | 'launch'
  /** The filter closes, and the last bar brakes. */
  | 'dive';

/** WHAT HAPPENS ON A PHRASE LINE inside a long part — and is undone by its end. */
export type Phrase =
  /** The other curve for four bars. */
  | 'swap'
  /** Two bars next door. */
  | 'duck'
  /** Down to the next slower edit and back: slowed into ultra slowed. */
  | 'plunge'
  /** Up to the next faster one and back. */
  | 'lift'
  /** One bar of the filter on the beat. */
  | 'flick'
  /** The two beats before the line close, and it opens on it. */
  | 'tease'
  /** Four bars circling the head. */
  | 'lap'
  /** Four bars in a large room. */
  | 'bloom';

/** THE WAY OUT of a song. */
export type Out = 'room' | 'sweep' | 'brake' | 'cut';

export type DjSet = {
  /** 1…70, and the number on its pad. */
  id: number;
  name: string;
  family: DjFamily;
  /** 1 (calm) … 11 (wild): the pad's row. */
  heat: number;
  verse: Scene;
  drop: Scene;
  /** The second half of a long drop, and the curve `swap` reaches for. */
  turn: Scene;
  fall: Scene;
  into: Into;
  phrase: Phrase;
  out: Out;
};

// --- Writing one ----------------------------------------------------------

type AddOns = Partial<Pick<Scene, 'reverb' | 'echo' | 'bass' | 'eightD'>>;
const INTENSITY: readonly StyleIntensity[] = ['low', 'medium', 'high'];

const scene = (
  speed: DjSpeed,
  intensity: StyleIntensity,
  eq: CurveName,
  addOns: AddOns[],
): Scene => ({
  speed,
  intensity,
  eq,
  reverb: 'off',
  echo: 'off',
  bass: 'off',
  eightD: 'off',
  ...Object.assign({}, ...addOns),
});
const styled =
  (speed: StyleId) =>
  (step: 1 | 2 | 3, eq: CurveName, ...addOns: AddOns[]): Scene =>
    scene(speed, INTENSITY[step - 1], eq, addOns);

/** Original, Slowed, Ultra Slowed, Sped Up. */
const og = (eq: CurveName, ...addOns: AddOns[]) =>
  scene('original', 'medium', eq, addOns);
const sl = styled('slowed');
const ul = styled('ultraSlowed');
const up = styled('spedUp');

const R1: AddOns = { reverb: 'low' };
const R2: AddOns = { reverb: 'medium' };
const R3: AddOns = { reverb: 'high' };
const E1: AddOns = { echo: 'low' };
const B1: AddOns = { bass: 'low' };
const B2: AddOns = { bass: 'medium' };
const B3: AddOns = { bass: 'high' };
const O1: AddOns = { eightD: 'low' };
const O2: AddOns = { eightD: 'medium' };
const O3: AddOns = { eightD: 'high' };

type Row = [
  name: string,
  verse: Scene,
  drop: Scene,
  turn: Scene,
  fall: Scene,
  into: Into,
  phrase: Phrase,
  out: Out,
];

/** Each column from its calmest set to its wildest. */
// prettier-ignore
const COLUMNS: Record<DjFamily, readonly Row[]> = {
  // SLOWED. The edit everybody knows; its breakdowns fall into ultra slowed.
  slowed: [
    ['Velvet', sl(1, 'warm', R1), sl(1, 'bass', R1), sl(1, 'warm', R1), sl(2, 'vocal', R1), 'filter', 'swap', 'room'],
    ['Golden Hour', sl(1, 'vocal'), sl(1, 'bass', B1), sl(1, 'warm', B1), sl(2, 'warm', R1), 'wall', 'tease', 'room'],
    ['Low Tide', sl(2, 'warm', R1), sl(1, 'bass', R1), sl(1, 'smile', R1), ul(1, 'vocal', R2), 'filter', 'duck', 'sweep'],
    ['Undertow', sl(2, 'warm', R1), sl(2, 'bass', B1), sl(2, 'punch', B1), ul(1, 'deep', R1), 'hush', 'plunge', 'room'],
    ['Night Drive', sl(2, 'vocal', R2), sl(1, 'bright', R1), sl(1, 'warm', R1), ul(1, 'warm', R3), 'climb', 'swap', 'sweep'],
    ['Slow Burn', sl(3, 'warm'), sl(2, 'bass', B2), sl(1, 'punch', B2), ul(1, 'vocal', R1), 'climb', 'tease', 'brake'],
    ['Molasses', sl(3, 'deep', B1), sl(3, 'bass', B2), sl(2, 'punch', B2), ul(2, 'warm', R2), 'sink', 'plunge', 'brake'],
    ['Nightfall', sl(2, 'bright', R1), sl(3, 'bass', B2), sl(3, 'bass', B2, R1), ul(2, 'thin', R2), 'dive', 'plunge', 'room'],
    ['Free Fall', og('vocal'), sl(2, 'bass', B2), sl(3, 'deep', B2), ul(1, 'warm', R2), 'brake', 'plunge', 'sweep'],
    ['Blackout', sl(3, 'thin', R1), sl(2, 'bass', B3), ul(1, 'bass', B3), ul(3, 'deep', R3), 'brake', 'plunge', 'cut'],
  ],
  // ULTRA SLOWED. Deeper, heavier, further away.
  ultra: [
    ['Sleepwalk', ul(1, 'warm', R1), ul(1, 'bass', R1), ul(1, 'warm', R1), ul(2, 'vocal', R1), 'filter', 'swap', 'room'],
    ['Fathom', ul(1, 'vocal', R1), ul(1, 'bass', B1, R1), ul(1, 'warm', B1, R1), ul(2, 'warm', R2), 'wall', 'duck', 'room'],
    ['Quicksand', sl(2, 'warm', R1), ul(1, 'bass', B1), ul(2, 'bass', B1), ul(2, 'vocal', R1), 'sink', 'tease', 'room'],
    ['Deep Freeze', ul(1, 'air', R2), ul(1, 'bass', R1), ul(2, 'warm', R1), ul(3, 'vocal', R3), 'filter', 'bloom', 'sweep'],
    ['Cryosleep', ul(2, 'warm', R2), ul(1, 'punch', B1, R2), ul(2, 'bass', B1, R2), ul(3, 'warm', R2), 'hush', 'swap', 'room'],
    ['Gravity', sl(1, 'vocal'), ul(2, 'bass', B2), ul(1, 'punch', B2), ul(2, 'deep', R2), 'sink', 'plunge', 'brake'],
    ['Trench', ul(2, 'deep', B1), ul(2, 'bass', B2), ul(2, 'punch', B2), ul(3, 'thin', R2), 'dive', 'duck', 'sweep'],
    ['Eclipse', sl(3, 'bright', R1), ul(2, 'bass', B2, R1), ul(3, 'bass', B2, R1), ul(3, 'vocal', R3), 'brake', 'bloom', 'room'],
    ['Black Hole', og('thin'), ul(2, 'bass', B3), ul(3, 'deep', B3), ul(3, 'vocal', R3), 'brake', 'flick', 'cut'],
    ['Event Horizon', sl(1, 'air', O1), ul(3, 'bass', B3), ul(1, 'bass', B3), ul(3, 'warm', R3), 'dive', 'lift', 'brake'],
  ],
  // SPED UP. Brighter, lighter, never far from its next jump.
  spedUp: [
    ['Spark', up(1, 'bright'), up(1, 'smile'), up(1, 'bass'), up(1, 'vocal', R1), 'filter', 'swap', 'sweep'],
    ['Nitro', og('bright'), up(1, 'smile'), up(1, 'bright'), og('vocal', R1), 'climb', 'tease', 'cut'],
    ['Neon', up(1, 'vocal', R1), up(1, 'bright', R1), up(1, 'smile', R1), og('air', R2), 'filter', 'bloom', 'sweep'],
    ['Arcade', up(1, 'treble'), up(1, 'punch', B1), up(2, 'smile', B1), up(1, 'thin'), 'chop', 'flick', 'cut'],
    ['Slingshot', sl(1, 'warm'), up(1, 'smile', B1), up(1, 'bright', B1), sl(2, 'vocal', R1), 'sink', 'tease', 'cut'],
    ['Mach 5', up(1, 'bright'), up(2, 'bass', B1), up(1, 'punch', B1), up(1, 'vocal', E1), 'launch', 'lift', 'sweep'],
    ['Overclock', up(2, 'air'), up(2, 'smile', B1), up(3, 'bright', B1), og('thin', R1), 'launch', 'flick', 'cut'],
    ['The Grid', og('vocal'), up(2, 'punch', B2), up(1, 'smile', B2), sl(1, 'warm', R1), 'launch', 'duck', 'brake'],
    ['Hyperdrive', up(1, 'thin'), up(2, 'bass', B2), up(3, 'punch', B2), og('air', R2), 'launch', 'lift', 'cut'],
    ['Lightspeed', up(2, 'treble', O1), up(3, 'punch', B2), up(3, 'air', B2), ul(1, 'warm', R2), 'launch', 'flick', 'brake'],
  ],
  // BASS BOOSTED. The low end is the point, so the way in takes it away first.
  bass: [
    ['Rumble', og('warm'), og('bass', B1), og('warm', B1), og('vocal'), 'hush', 'swap', 'room'],
    ['Subway', og('vocal'), og('bass', B1), og('smile', B1), sl(1, 'warm'), 'wall', 'duck', 'room'],
    ['Basement', og('warm', B1), og('punch', B1), og('bass', B1), og('thin', R1), 'wall', 'tease', 'room'],
    ['Undercurrent', sl(1, 'warm', B1), og('bass', B2), og('punch', B2), sl(1, 'vocal', R1), 'climb', 'swap', 'sweep'],
    ['Tremor', og('thin'), og('bass', B2), og('smile', B2), sl(1, 'deep'), 'filter', 'flick', 'cut'],
    ['Thunder', og('vocal', R1), og('bass', B2), og('bass', B2, R1), sl(2, 'thin', R1), 'hush', 'bloom', 'sweep'],
    ['Heavy Hitter', sl(1, 'warm', B1), sl(1, 'bass', B2), og('punch', B2), sl(2, 'thin'), 'hush', 'plunge', 'brake'],
    ['Aftershock', og('bright'), og('punch', B3), sl(1, 'bass', B3), sl(2, 'vocal', E1), 'dive', 'flick', 'brake'],
    ['Earthquake', og('thin'), og('bass', B3), og('punch', B3), ul(1, 'warm', R1), 'brake', 'flick', 'cut'],
    ['Meltdown', sl(2, 'thin', R1), up(1, 'bass', B3), sl(1, 'bass', B3), ul(2, 'vocal', R2), 'launch', 'plunge', 'brake'],
  ],
  // SPACE. Reverb: the song in larger and larger rooms.
  space: [
    ['Pillars', og('vocal', R1), og('flat', R1), og('warm', R1), og('air', R2), 'filter', 'swap', 'room'],
    ['Stardust', og('warm', R1), og('warm', R2), og('vocal', R2), sl(1, 'warm', R2), 'wall', 'tease', 'room'],
    ['Cavern', og('vocal', R2), og('bass', R1), og('smile', R1), og('thin', R3), 'wall', 'duck', 'room'],
    ['Pulsar', og('air', R1), og('bright', R1), og('warm', R1), sl(1, 'vocal', R2), 'filter', 'lap', 'sweep'],
    ['Redshift', og('vocal', R1), og('smile'), og('bass'), og('thin', R2), 'hush', 'bloom', 'sweep'],
    ['First Light', sl(1, 'air', R2), og('bright', R1), og('smile', R1), sl(2, 'vocal', R3), 'climb', 'lift', 'sweep'],
    ['Deep Field', og('air', R2), og('bass', B1, R1), og('bright', B1, R1), sl(1, 'vocal', R2), 'filter', 'lap', 'room'],
    ['Stratosphere', up(1, 'air', R1), up(1, 'smile', B1, R1), og('bright', B1, R1), sl(2, 'air', R3), 'launch', 'lift', 'sweep'],
    ['Nebula', sl(2, 'vocal', R2), og('bass', B2, R1), sl(1, 'punch', B2, R1), ul(1, 'air', R3), 'dive', 'plunge', 'brake'],
    ['Supernova', og('thin', R2), up(1, 'punch', B2), up(2, 'bright', B2), ul(2, 'vocal', R3), 'launch', 'bloom', 'cut'],
  ],
  // ORBIT. 8D Audio: the song moves around the head.
  orbit: [
    ['Halo', og('warm', O1), og('flat', O1), og('warm', O1), og('vocal', O1, R1), 'filter', 'swap', 'room'],
    ['Drift', og('vocal', O1), og('bass', O1), og('smile', O1), sl(1, 'warm', O1, R1), 'filter', 'tease', 'room'],
    ['Moonwalk', sl(1, 'vocal', O1), sl(1, 'bass', O1), sl(1, 'warm', O1), sl(2, 'air', O1, R2), 'wall', 'duck', 'sweep'],
    ['Satellite', og('air', O1), og('smile', B1), og('bass', B1), og('vocal', O2), 'filter', 'lap', 'sweep'],
    ['Pendulum', sl(1, 'warm', O1), og('bass', O2), sl(1, 'punch', O2), sl(2, 'vocal', O2, R1), 'climb', 'plunge', 'sweep'],
    ['Carousel', og('bright', O2), up(1, 'smile', O2), up(1, 'bright', O2), og('vocal', O1, R1), 'climb', 'lift', 'cut'],
    ['Spiral', og('vocal', O1), og('bass', O2, B1), og('smile', O3, B1), sl(1, 'thin', O2), 'chop', 'flick', 'sweep'],
    ['Whirlpool', sl(2, 'warm', O2), sl(1, 'bass', O2, B2), sl(2, 'punch', O3, B2), ul(1, 'vocal', O1), 'sink', 'plunge', 'brake'],
    ['Cyclone', og('thin', O2), up(1, 'bass', O3, B1), up(2, 'smile', O3, B1), sl(2, 'air', O1), 'launch', 'flick', 'brake'],
    ['Vertigo', sl(2, 'air', O3), og('bass', O3, B2), ul(1, 'punch', O3, B2), ul(2, 'vocal', O1, R2), 'dive', 'lift', 'brake'],
  ],
  // ECHO. Every sound comes back a moment later, and the parts lean on
  // contrast: the repeat is what carries one speed into the next. Never past
  // Low, because Echo pays for its level in headroom (`loudness.ts`).
  echo: [
    ['Prologue', og('vocal', E1), og('smile', E1), og('bass', E1), sl(1, 'warm', E1, R1), 'filter', 'swap', 'room'],
    ['Liftoff', sl(1, 'warm', E1), og('bass', E1), up(1, 'bright', E1), sl(2, 'vocal', E1, R1), 'climb', 'tease', 'sweep'],
    ['Stealth', og('air', E1), og('punch', B1, E1), og('smile', B1, E1), sl(1, 'vocal', E1, R2), 'wall', 'bloom', 'room'],
    ['Side Quest', sl(2, 'vocal', E1), up(1, 'smile', E1), sl(1, 'bass', E1), og('thin', R1), 'climb', 'lift', 'cut'],
    ['Inversion', up(1, 'bright', E1), sl(1, 'bass', B1, E1), up(1, 'punch', B1, E1), sl(2, 'air', E1, R1), 'sink', 'tease', 'sweep'],
    ['Tightrope', og('thin', E1), sl(1, 'bass', B2, E1), og('punch', B2, E1), ul(1, 'vocal', E1, R1), 'hush', 'plunge', 'room'],
    ['Echo Chamber', og('warm', E1), og('punch', B1, E1), og('smile', B1, E1), sl(1, 'thin', E1, R1), 'chop', 'duck', 'cut'],
    ['Odyssey', sl(1, 'air', E1), up(1, 'punch', B2, E1), sl(1, 'bass', B2, E1), ul(1, 'vocal', E1, R2), 'launch', 'lift', 'brake'],
    ['Boss Fight', up(1, 'thin', E1), up(2, 'bass', B2, E1), sl(2, 'punch', B2, E1), ul(2, 'air', E1, R1), 'launch', 'plunge', 'brake'],
    ['Platinum', ul(1, 'vocal', E1), up(1, 'bass', B3, E1), og('smile', B3, E1), ul(3, 'air', E1, R2), 'dive', 'lift', 'brake'],
  ],
};

/** Every set, in pad order: across a row, then down. */
export const DJ_SETS: readonly DjSet[] = Array.from(
  { length: DJ_ROWS * DJ_COLUMNS },
  (_, i) => {
    const family = DJ_FAMILIES[i % DJ_COLUMNS];
    const row = Math.floor(i / DJ_COLUMNS);
    const [name, verse, drop, turn, fall, into, phrase, out] =
      COLUMNS[family][row];
    return {
      id: i + 1,
      name,
      family,
      heat: row + 1,
      verse,
      drop,
      turn,
      fall,
      into,
      phrase,
      out,
    };
  },
);

export const djSet = (id: number): DjSet => {
  const found = DJ_SETS[id - 1];
  if (!found) throw new RangeError(`No DJ set ${id}`);
  return found;
};

/** A set's number as its pad prints it: 007, 042. */
export const setNumber = (id: number): string => String(id).padStart(3, '0');

// --- Speed ----------------------------------------------------------------

/**
 * The speed a scene plays `bpm` at, before any tempo matching — the Style's
 * own recipe, so "Ultra Slowed" here is the Shape sheet's Ultra Slowed.
 */
export const sceneRate = (
  s: Pick<Scene, 'speed' | 'intensity'>,
  bpm: number,
): number =>
  s.speed === 'original' ? 1 : styleSettings(s.speed, s.intensity, bpm).rate;

// --- Choosing one ---------------------------------------------------------

/** How many of the last sets a pick stays away from. */
const MEMORY = 21;

/**
 * A SONG WITH A SET OF ITS OWN, for whoever finds it: DÁKITI is the song DJ Juan
 * is shown with, and a shuffle that starts him over it always lands on the same
 * one (Juan, 2026-12-16). Shuffle again and it is chance, as for any other.
 */
export const ownSet = (title: string | undefined): number | null =>
  (title ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .startsWith('dakiti')
    ? 33
    : null;

/**
 * WHICH SET COMES NEXT. Never one of the last few, and never the column the
 * last one came from, so two picks in a row are two different ideas. `cost`
 * lets the caller prefer some — a set whose way in matches the tempo the last
 * song left — and chance decides among the rest.
 */
export function pickSet(
  random: () => number,
  recent: readonly number[],
  cost: (set: DjSet) => number = () => 0,
): DjSet {
  const avoid = new Set(recent.slice(-MEMORY));
  const last = recent.length ? djSet(recent[recent.length - 1]) : undefined;
  const open = DJ_SETS.filter(
    s => !avoid.has(s.id) && s.family !== last?.family,
  );
  let best = open[0];
  let bestCost = Infinity;
  for (const s of open) {
    const c = cost(s) + random();
    if (c < bestCost) {
      bestCost = c;
      best = s;
    }
  }
  return best;
}
