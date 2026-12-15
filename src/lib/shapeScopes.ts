// ---------------------------------------------------------------------------
// THE SHAPE INSPECTOR'S SCOPES, AS NUMBERS — every curve, fade, pose and label
// the six scopes draw, with no platform in it. iOS strokes these paths with
// react-native-svg (`components/player/ShapeScopesIos.tsx`) and the web with
// the browser's own SVG (`web/src/ui/Scopes.tsx`). They were two copies until
// 2026-12-15, and the web's had fallen a redesign behind.
//
// Every trace stays within `[LINE_PAD_Y, SCOPE_HEIGHT - LINE_PAD_Y]`, clear of
// the controls above and below it.
// ---------------------------------------------------------------------------

import { stepEnvelope } from './envelope';
import { coefficientsFor, magnitudeAt } from './eqResponse';
import {
  BASS_BOOST_HZ,
  BASS_BOOST_LEVELS,
  ECHO_LEVELS,
  EIGHT_D_LEVELS,
  EQ_BANDS,
  EQ_MAX_DB,
  NEXT_ROOM_LEVELS,
  NEXT_ROOM_SHELF_HZ,
  REVERB_LEVELS,
  type EffectLevel,
} from './shapeDsp';

export const SCOPE_HEIGHT = 64;
const LINE_PAD_Y = 6.5;
/** A path runs this far past both edges, so its ends are never seen. */
const OVERSCAN_X = 14;
/** Where every fill and the live wave end: on the divider. */
const FILL_BOTTOM_Y = SCOPE_HEIGHT - 0.5;
/**
 * WHERE A CURVE THAT FALLS TO NOTHING RUNS FLAT: well clear of the divider, so
 * the whole wave is seen, with room under it for its fade (Juan, 2026-12-15).
 * Three tries got here. 6pt of room cut the fade short, and the wave looked
 * hung over a gap; standing the curves ON the divider closed the gap and hid
 * the foot of every wave in that line.
 */
const TRACE_FLOOR_Y = SCOPE_HEIGHT - 20;

export const TRACE_WIDTH = 1.45;
/** The soft halo under a live trace, in dark. */
export const GLOW = { color: '#B8DCFF', opacity: 0.22, width: 3.6 };
/** The dot at the sound's place now, on the 8D trace. */
export const ORBIT_DOT_R = 2.75;

/**
 * A FILL'S FADE, EASED: it lets go slowly all the way down to the divider. A
 * straight ramp has a visible end, however long it is.
 */
export const FADE = [
  ['0%', 1],
  ['30%', 0.66],
  ['60%', 0.28],
  ['82%', 0.08],
  ['100%', 0],
] as const;

/** How strong each fill is at its top, in dark and in light. */
export const FILL = {
  wave: { dark: 0.3, light: 0.18 },
  eq: { dark: 0.14, light: 0.08 },
  curve: { dark: 0.2, light: 0.12 },
} as const;

const NYQUIST = 24000;
const F_LO = 40;
const F_HI = 16000;

type Point = { x: number; y: number };
/** A scope's stroke, and the closed shape its fill takes. */
export type ScopePath = { line: string; area: string };

const polylinePath = (points: readonly Point[]): string => {
  if (!points.length) return '';
  let d = `M${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 1; i < points.length; i += 1) {
    d += `L${points[i].x.toFixed(2)} ${points[i].y.toFixed(2)}`;
  }
  return d;
};

const smoothPath = (points: readonly Point[]): string => {
  if (points.length < 2) return polylinePath(points);
  let d = `M${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += `C${cp1x.toFixed(2)} ${cp1y.toFixed(2)},${cp2x.toFixed(2)} ${cp2y.toFixed(2)},${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
};

/** `count + 1` points across the scope and its overscan. */
const across = (
  width: number,
  fewest: number,
  spacing: number,
  yAt: (x: number, p: number, count: number) => number,
  xEnd = width + OVERSCAN_X,
): Point[] => {
  const xStart = -OVERSCAN_X;
  const count = Math.max(fewest, Math.round((xEnd - xStart) / spacing));
  return Array.from({ length: count + 1 }, (_, p) => {
    const x = xStart + (p / count) * (xEnd - xStart);
    return { x, y: yAt(x, p, count) };
  });
};

/** Close a stroke down (or up) to `y`, for its fill. */
const closed = (line: string, width: number, y: number): string =>
  `${line}L${(width + OVERSCAN_X).toFixed(1)} ${y.toFixed(1)}L${(-OVERSCAN_X).toFixed(1)} ${y.toFixed(1)}Z`;

const hzAtX = (x: number, width: number): number =>
  F_LO * Math.pow(F_HI / F_LO, x / Math.max(1, width));

const responseDb = (
  coefficients: ReturnType<typeof coefficientsFor>[],
  hz: number,
): number => {
  let linear = 1;
  for (const c of coefficients) linear *= magnitudeAt(c, hz / NYQUIST);
  return 20 * Math.log10(Math.max(linear, 1e-6));
};

// ── What each scope says in its header ────────────────────────────────────

/**
 * A signed dB value, "+9 dB" / "−3 dB" / "0 dB". The sign is written here,
 * not by `signDisplay`: Hermes' `Intl` ignores that option, so a boost
 * rendered as a bare "9 dB" on device.
 */
export const formatSignedDb = (
  value: number,
  locale = 'en',
  digits = 1,
): string => {
  const shown = Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value;
  const magnitude = new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(shown));
  const sign = shown > 0 ? '+' : shown < 0 ? '−' : '';
  return `${sign}${magnitude} dB`;
};

const eqCoefficients = (gains: readonly number[]) =>
  EQ_BANDS.map((band, i) => coefficientsFor(band, gains[i] ?? 0, NYQUIST));

/** The furthest the whole curve gets from flat. */
export function eqExtremeDb(gains: readonly number[]): number {
  if (gains.every(g => g === 0)) return 0;
  const coefficients = eqCoefficients(gains);
  let extreme = 0;
  const steps = 80;
  for (let s = 0; s <= steps; s += 1) {
    const hz = F_LO * Math.pow(F_HI / F_LO, s / steps);
    const db = responseDb(coefficients, hz);
    if (Math.abs(db) > Math.abs(extreme)) extreme = db;
  }
  return extreme;
}

/**
 * The Equalizer in the steps the effects have, by its furthest band or curve.
 * The presets reach 3 to 5 dB and the sliders 12, so High is only by hand.
 */
export function eqLevel(gains: readonly number[]): EffectLevel {
  if (gains.every(g => g === 0)) return 'off';
  const db = Math.max(Math.abs(eqExtremeDb(gains)), ...gains.map(Math.abs));
  return db < 4 ? 'low' : db < 8 ? 'medium' : 'high';
}

const wallCoefficients = (depthDb: number) =>
  NEXT_ROOM_SHELF_HZ.map(hz =>
    coefficientsFor({ hz, type: 'highshelf' }, depthDb, NYQUIST),
  );

export function nextRoom1kDb(level: EffectLevel): number {
  if (level === 'off') return 0;
  return responseDb(wallCoefficients(NEXT_ROOM_LEVELS[level].depthDb), 1000);
}

export function echoTapDb(level: EffectLevel): number {
  if (level === 'off') return 0;
  return 20 * Math.log10(ECHO_LEVELS[level].feedback);
}

/** Reverb's meta: the room's decay time, e.g. "2.4 s". */
export function reverbDecayLabel(level: EffectLevel, locale = 'en'): string {
  if (level === 'off') return '';
  return `${new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(REVERB_LEVELS[level].rt60S)} s`;
}

/** Bass Boost's meta: the shelf's gain. */
export function bassBoostDb(level: EffectLevel): number {
  return level === 'off' ? 0 : BASS_BOOST_LEVELS[level].boostDb;
}

// ── How a scope stands and moves ──────────────────────────────────────────

export function scopeOpacities(active: boolean, playing: boolean) {
  const live = active && playing;
  return {
    area: live ? 1 : active ? 0.56 : playing ? 0.52 : 0.24,
    line: live ? 1 : playing ? 0.72 : active ? 0.68 : 0.36,
  };
}

const SPRING_OMEGA = 19;

/** Whether every value has come to rest on its goal. */
export const glideRests = (
  pos: readonly number[],
  vel: readonly number[],
  to: readonly number[],
  spans: readonly number[],
): boolean =>
  to.every((g, i) => {
    const span = spans[i] || 1;
    return (
      Math.abs((pos[i] ?? g) - g) <= span * 0.0008 &&
      Math.abs(vel[i] ?? 0) <= span * 0.01
    );
  });

/**
 * ONE STEP OF THE GLIDE every scope moves with: a critically damped spring, in
 * place on `pos` and `vel`.
 */
export function stepGlide(
  pos: number[],
  vel: number[],
  to: readonly number[],
  dt: number,
): void {
  const exp = Math.exp(-SPRING_OMEGA * dt);
  for (let i = 0; i < to.length; i += 1) {
    const g = to[i];
    const d = pos[i] - g;
    const v0 = vel[i];
    const c = v0 + SPRING_OMEGA * d;
    pos[i] = g + (d + c * dt) * exp;
    vel[i] = (v0 - c * SPRING_OMEGA * dt) * exp;
  }
}

// ── The live wave behind every tab ────────────────────────────────────────

export const WAVE = { bins: 42, loHz: 45, hiHz: 13500 } as const;
const WAVE_RISE = SCOPE_HEIGHT * 0.78;
/** Under this the wave is gone. */
const WAVE_QUIET = 0.003;

export type WaveState = { bins: Float32Array; gate: number };
export const restingWave = (): WaveState => ({
  bins: new Float32Array(WAVE.bins),
  gate: 0,
});

/**
 * One frame of it: `heard` is the spectrum now, or null with nothing sounding.
 * Returns the path, '' once it is too low to see.
 */
export function stepWave(
  wave: WaveState,
  heard: Float32Array | null,
  playing: boolean,
  dt: number,
  width: number,
): string {
  wave.gate = stepEnvelope(wave.gate, playing ? 1 : 0, dt, 0.15, 0.18);
  let peak = 0;
  const span = width + OVERSCAN_X * 2;
  const points: Point[] = [];
  for (let i = 0; i < WAVE.bins; i += 1) {
    const value = stepEnvelope(
      wave.bins[i],
      heard ? heard[i] * wave.gate : 0,
      dt,
      0.06,
      playing ? 0.2 : 0.13,
    );
    wave.bins[i] = value;
    // Read back: a Float32Array keeps fewer digits than it is given.
    if (wave.bins[i] > peak) peak = wave.bins[i];
    points.push({
      x: -OVERSCAN_X + (i / (WAVE.bins - 1)) * span,
      y: FILL_BOTTOM_Y - wave.bins[i] * WAVE_RISE,
    });
  }
  return peak > WAVE_QUIET
    ? closed(smoothPath(points), width, FILL_BOTTOM_Y)
    : '';
}

/** Whether there is nothing left of it to fade. */
export const waveRests = ({ bins, gate }: WaveState): boolean =>
  gate < WAVE_QUIET && bins.every(v => v < WAVE_QUIET);

// ── 1. Equalizer: the five bands' response ────────────────────────────────

const EQ_DB_SPAN = 13;
export const EQ_SPANS = EQ_BANDS.map(() => EQ_MAX_DB * 2);

export const eqPose = (gains: readonly number[], playing: boolean) =>
  gains.map(g => g * (playing ? 1 : 0.82));

export function eqPath(gains: readonly number[], width: number): ScopePath {
  const coefficients = eqCoefficients(gains);
  const mid = SCOPE_HEIGHT / 2;
  const y = (db: number) =>
    mid -
    (Math.max(-EQ_DB_SPAN, Math.min(EQ_DB_SPAN, db)) / EQ_DB_SPAN) *
      (mid - LINE_PAD_Y);
  const line = polylinePath(
    across(width, 56, 2.5, x => y(responseDb(coefficients, hzAtX(x, width)))),
  );
  return { line, area: closed(line, width, mid) };
}

// ── 2. Echo: the reflections and their decay ──────────────────────────────

const ECHO_WAVES = 5.5;
export const ECHO_SPANS = [0.5, 1, 1] as const;

export const echoPose = (level: EffectLevel, playing: boolean) => [
  level === 'off' ? 0.22 : ECHO_LEVELS[level].feedback,
  level === 'off' ? 0 : 1,
  playing ? 1 : 0.85,
];

export function echoPath(
  [feedback, ripple, posture]: readonly number[],
  width: number,
): ScopePath {
  const norm = Math.max(0, Math.min(1, (feedback - 0.22) / 0.26));
  const activeDecay = 3.2 - norm * 1.95;
  const decay = 5.4 * (1 - ripple) + activeDecay * ripple;
  const maxRise =
    (TRACE_FLOOR_Y - LINE_PAD_Y) * (0.78 + 0.22 * ripple) * posture;
  const span = width + OVERSCAN_X * 2;
  const line = polylinePath(
    across(width, 64, 2, x => {
      const u = Math.max(0, (x + OVERSCAN_X) / Math.max(1, span));
      const env = Math.exp(-decay * u);
      const mod =
        1 - ripple * 0.44 * (1 - Math.cos(2 * Math.PI * ECHO_WAVES * u));
      return TRACE_FLOOR_Y - maxRise * env * mod;
    }),
  );
  return { line, area: closed(line, width, FILL_BOTTOM_Y) };
}

// ── 3. Reverb: the room's decay — a swell, then the tail ──────────────────

export const REVERB_SPANS = [4, 1, 1] as const;
/** The scope's time axis: a little longer than the biggest room. */
const REVERB_WINDOW_S = 3.6;
/** The share of the scope before the sound arrives — the dry lead-in. */
const REVERB_LEAD = 0.07;
/**
 * Wide enough that the foot reads as a curve, not a heel: at 0.12 s the bend
 * sat inside ~10pt and still looked like a corner.
 */
const REVERB_SWELL_S = 0.3;

export const reverbPose = (level: EffectLevel, playing: boolean) => [
  level === 'off' ? 0.4 : REVERB_LEVELS[level].rt60S,
  level === 'off' ? 0 : REVERB_LEVELS[level].wet,
  playing ? 1 : 0.85,
];

/**
 * THE ROOM'S ENVELOPE, ON AN AMPLITUDE AXIS — a quick swell (the reflections
 * building up), then an exponential fall that takes the level's RT60 to lose
 * 60 dB. It was first drawn in dB, which makes a straight ramp ending in a
 * hard corner on the floor beside a 1px dry spike pinned to the edge: the one
 * scope that read as broken. Echo draws the same kind of curve, and this sits
 * under it.
 *
 * A FLAT LEAD-IN, THEN THE SWELL: the envelope starts REVERB_LEAD of the way
 * in, so the whole rise and its peak sit inside the card. Starting at x = 0
 * put both in the first ~20pt, at the card's rounded edge, and the bump read
 * as cut off (Juan, 2026-12-15).
 */
export function reverbPath(
  [decayS, wet, posture]: readonly number[],
  width: number,
): ScopePath {
  const maxRise = (TRACE_FLOOR_Y - LINE_PAD_Y) * (0.5 + 0.5 * wet) * posture;
  const leadX = width * REVERB_LEAD;
  let peak = 0;
  const raw = across(width, 64, 2, x => {
    const t =
      (Math.max(0, x - leadX) / Math.max(1, width - leadX)) * REVERB_WINDOW_S;
    // The swell is SQUARED in time so it leaves the lead-in at zero slope — a
    // plain exponential rise starts at full slope and drew a corner where the
    // flat line meets it.
    const env =
      (1 - Math.exp(-((t / REVERB_SWELL_S) ** 2))) *
      Math.exp((-6.9 * t) / Math.max(0.2, decayS));
    if (env > peak) peak = env;
    return env;
  });
  const line = smoothPath(
    raw.map(({ x, y }) => ({
      x,
      y: TRACE_FLOOR_Y - maxRise * (y / (peak || 1)),
    })),
  );
  return { line, area: closed(line, width, FILL_BOTTOM_Y) };
}

// ── 4. Bass Boost: the low shelf rising ───────────────────────────────────

export const BASS_SPANS = [12, 1] as const;
/** The scope's dB ceiling — the top boost, with a little air above it. */
const BASS_TOP_DB = 14;

export const bassPose = (level: EffectLevel, playing: boolean) => [
  bassBoostDb(level),
  playing ? 1 : 0,
];

export function bassPath(
  [boost, awake]: readonly number[],
  width: number,
): ScopePath {
  const coefficients = [
    coefficientsFor(
      { hz: BASS_BOOST_HZ, type: 'lowshelf' },
      boost * (0.82 + 0.18 * awake),
      NYQUIST,
    ),
  ];
  const y = (db: number) =>
    TRACE_FLOOR_Y -
    (Math.max(0, Math.min(BASS_TOP_DB, db)) / BASS_TOP_DB) *
      (TRACE_FLOOR_Y - LINE_PAD_Y);
  const line = polylinePath(
    across(width, 56, 2.5, x => y(responseDb(coefficients, hzAtX(x, width)))),
  );
  return { line, area: closed(line, width, FILL_BOTTOM_Y) };
}

// ── 5. 8D Audio: the sound's place between the ears over the last laps ────

/** Seconds of history across the scope — High shows ~2.4 laps, Low one. */
const ORBIT_WINDOW_S = 12;
export const ORBIT_SPANS = [1, 1, 0.2, 1] as const;
/** How fast the drawn phase is pulled onto the engine's, per second. */
const ORBIT_LOCK_RATE = 2.5;

/**
 * Off keeps `lastOn`'s lap, so turning it off only flattens the trace:
 * nothing about its rhythm changes on the way down.
 */
export const orbitPose = (
  level: EffectLevel,
  playing: boolean,
  lastOn: Exclude<EffectLevel, 'off'>,
) => [
  level === 'off' ? 0 : EIGHT_D_LEVELS[level].depth,
  playing ? 1 : 0.85,
  1 / EIGHT_D_LEVELS[lastOn].periodSeconds,
  // The ink, glided too, so Off fades rather than stepping.
  level === 'off' ? (playing ? 0.72 : 0.36) : playing ? 1 : 0.68,
];

/**
 * THE DRAWN PHASE IS ITS OWN CLOCK, LOCKED TO THE ENGINE'S (Juan,
 * 2026-12-15: off → Low "flickers and re-renders"). It used to BE the
 * engine's phase, and that jumps: the engine rebuilds the oscillator at 0
 * every time 8D turns on, and Off froze it mid-lap. Now the trace advances
 * at the glided rate every frame, and is pulled toward the engine's phase
 * by the wrapped difference — continuous through every level change, and
 * still on what is heard within a second. Held where it stopped otherwise.
 */
export function stepOrbit(
  phase: number,
  hz: number,
  dt: number,
  engine: { phase: number } | null,
): number {
  const next = phase + 2 * Math.PI * hz * dt;
  if (!engine) return next;
  const off = engine.phase - next;
  const wrapped = off - 2 * Math.PI * Math.round(off / (2 * Math.PI));
  return next + wrapped * Math.min(1, ORBIT_LOCK_RATE * dt);
}

/**
 * x is time: the right edge is now, the left edge ORBIT_WINDOW_S ago. Up is
 * left, down is right — the pan, drawn as a trace.
 */
export function orbitPath(
  [depth, posture, hz]: readonly number[],
  phase: number,
  width: number,
): { line: string; headY: number } {
  const mid = SCOPE_HEIGHT / 2;
  const swing = (mid - LINE_PAD_Y) * depth * posture;
  const yAt = (x: number) => {
    const ago = ORBIT_WINDOW_S * (1 - x / Math.max(1, width));
    return mid - swing * Math.sin(phase - 2 * Math.PI * hz * ago);
  };
  return {
    line: polylinePath(across(width, 64, 2, yAt, width)),
    headY: yAt(width),
  };
}

// ── 6. Next Room: the wall's roll-off ─────────────────────────────────────

const ROOM_TOP_LIVE = LINE_PAD_Y + 0.5;
const ROOM_TOP_STANDBY = LINE_PAD_Y + 2;
/**
 * BELOW THE DEEPEST WALL, so the curve never reaches it. High is three
 * -14 dB shelves (-42 dB at the top); a -38 floor clipped it flat there and
 * left a hard corner where the clip began (Juan, 2026-12-15).
 */
const ROOM_FLOOR_DB = -48;
export const ROOM_SPANS = [14, 1] as const;

export const roomPose = (level: EffectLevel, playing: boolean) => [
  level === 'off' ? 0 : NEXT_ROOM_LEVELS[level].depthDb,
  playing ? 1 : 0,
];

export function roomPath(
  [depth, awake]: readonly number[],
  width: number,
): ScopePath {
  const coefficients = wallCoefficients(depth * (0.82 + 0.18 * awake));
  const topY = ROOM_TOP_STANDBY + (ROOM_TOP_LIVE - ROOM_TOP_STANDBY) * awake;
  const y = (db: number) =>
    topY +
    (Math.min(0, Math.max(ROOM_FLOOR_DB, db)) / ROOM_FLOOR_DB) *
      (TRACE_FLOOR_Y - topY);
  const line = smoothPath(
    across(width, 56, 2.5, x => y(responseDb(coefficients, hzAtX(x, width)))),
  );
  return { line, area: closed(line, width, FILL_BOTTOM_Y) };
}
