// ---------------------------------------------------------------------------
// AUTO DJ — THE SHOW IN RELIEF (Juan, 2026-12-15: "not only a coloured grid but
// a 3D one", with the sizes moving as they do under a finger). What lifts the
// grid is `liftBy` in `show.ts`: one small swell now and then, never every
// light. It is a hill under a sheet: the pads on it have more room and fill it,
// the ones at its foot are squeezed, and they tilt a little with the slope.
//
// THE GRID STRETCHES, AND THE PADS ONLY FILL IT. What moves are the lines
// between the pads, away from whatever is high, and a pad is as large as the
// room between its own. So however hard it is lifted, no pad runs into the next.
// Sizing each pad by the light on it was tried first: pads beside each other
// collided, and measured against their neighbours instead, a lit block had
// nothing to be larger than. Two pads that touch only at a CORNER share no
// line, so there the sideways push gives way: see `clearCorners`.
//
// Shared by the app and the web. The numbers never scale and never tilt.
// ---------------------------------------------------------------------------

import { DJ_COLUMNS } from './setLibrary';

/** How fast a pad rises and settles, in seconds: a hit, then a landing. */
const RISE_S = 0.022;
const FALL_S = 0.06;
/**
 * How hard a slope pushes the line on it, and the furthest it ever goes, in
 * pads: a gentle slope still shows, and the steepest leaves a number its room.
 */
const STRETCH = 0.7;
const FURTHEST = 0.18;
/**
 * How much of the lift is spread over the pads round it: enough to soften it,
 * and no more, or half the grid moves with one swell.
 */
const SPREAD = 0.2;
/** What any height adds, so a grid lit all at once still breathes. */
const BREATH = 0.04;
/** The furthest the grid's own edge goes out, in pads. */
const EDGE = 0.12;
/** How far two pads' corners may cross, in pads: their gap and their rounding. */
const CORNER = 0.12;
/** Degrees of tilt on the steepest slope. At twice this, pads looked crooked. */
const TILT = 11;
/** How near the eye is, in points: near enough for a pad this small to turn. */
export const PERSPECTIVE = 240;
/** Under this a pad is flat. */
const FLAT = 0.004;

/** How a pad stands: its size each way, its move in pads, its tilt in degrees. */
export type Relief = {
  wide: number;
  tall: number;
  right: number;
  down: number;
  tiltX: number;
  tiltY: number;
};
export const LEVEL: Relief = {
  wide: 1,
  tall: 1,
  right: 0,
  down: 0,
  tiltX: 0,
  tiltY: 0,
};

/** A pad's height `dt` seconds on, lifted this much: `liftBy` in `show.ts`. */
export function moveHeight(height: number, lift: number, dt: number): number {
  'worklet';
  const to = Math.min(1, lift);
  const next =
    height +
    (to - height) * (1 - Math.exp(-dt / (to > height ? RISE_S : FALL_S)));
  return next < FLAT && !to ? 0 : next;
}

/**
 * The hill these heights make, a height a pad; null with none. The playing pad
 * is never the hole in it: it stands as high as the pads round it.
 */
function hillOf(heights: readonly number[], active: number): number[] | null {
  'worklet';
  let any = false;
  for (const height of heights) if (height) any = true;
  if (!any) return null;
  // A quarter, a half, a quarter, one way and then the other.
  const across = heights.map((here, i) => {
    const column = i % DJ_COLUMNS;
    const left = column > 0 ? heights[i - 1] : 0;
    const right = column < DJ_COLUMNS - 1 ? heights[i + 1] : 0;
    return (left + 2 * here + right) / 4;
  });
  const hill = heights.map((here, i) => {
    const up = i >= DJ_COLUMNS ? across[i - DJ_COLUMNS] : 0;
    const down = across[i + DJ_COLUMNS] ?? 0;
    return SPREAD * ((up + 2 * across[i] + down) / 4) + (1 - SPREAD) * here;
  });
  if (active >= 0 && active < hill.length) {
    const column = active % DJ_COLUMNS;
    const round = [
      column > 0 ? hill[active - 1] : undefined,
      column < DJ_COLUMNS - 1 ? hill[active + 1] : undefined,
      hill[active - DJ_COLUMNS],
      hill[active + DJ_COLUMNS],
    ].filter(height => height !== undefined);
    hill[active] = Math.max(
      hill[active],
      round.reduce((sum, height) => sum + height, 0) / round.length,
    );
  }
  return hill;
}

/** Where a line goes between two heights: down the slope, so far at most. */
function pushed(before: number, after: number, furthest: number): number {
  'worklet';
  return furthest * Math.tanh((STRETCH * (before - after)) / furthest);
}

/**
 * Where four pads meet, two that are high and face each other corner to corner
 * would both grow into it. They keep their height and lose their width, which
 * leaves the squeezed pads beside them wide enough for a number. The limit
 * closes in gradually, so nothing jumps as the light moves.
 */
function clearCorners(rights: number[], bottoms: readonly number[]): void {
  'worklet';
  for (let pass = 0; pass < 6; pass += 1) {
    for (let i = 0; i + DJ_COLUMNS < rights.length; i += 1) {
      if (i % DJ_COLUMNS === DJ_COLUMNS - 1) continue;
      const below = i + DJ_COLUMNS;
      const apart = rights[i] - rights[below];
      const rise = bottoms[i] - bottoms[i + 1];
      if (apart * rise <= 0) continue;
      const most =
        2 * FURTHEST -
        (2 * FURTHEST - CORNER) * Math.min(1, Math.abs(rise) / CORNER);
      const over = Math.abs(apart) - most;
      if (over <= 0) continue;
      const back = (Math.sign(apart) * over) / 2;
      rights[i] -= back;
      rights[below] += back;
    }
  }
}

/** How every pad stands at these heights; null when the grid is flat. */
export function reliefsOf(
  heights: readonly number[],
  /** The playing pad, from 0; -1 for none. */
  active: number,
): Relief[] | null {
  'worklet';
  const hill = hillOf(heights, active);
  if (!hill) return null;
  // The line after each pad, along and down. Past the edge the ground is flat.
  const rights = hill.map((here, i) =>
    i % DJ_COLUMNS < DJ_COLUMNS - 1
      ? pushed(here, hill[i + 1], FURTHEST)
      : pushed(here, 0, EDGE),
  );
  const bottoms = hill.map((here, i) =>
    i + DJ_COLUMNS < hill.length
      ? pushed(here, hill[i + DJ_COLUMNS], FURTHEST)
      : pushed(here, 0, EDGE),
  );
  clearCorners(rights, bottoms);
  return hill.map((here, i) => {
    const left = i % DJ_COLUMNS > 0 ? rights[i - 1] : pushed(0, here, EDGE);
    const top =
      i >= DJ_COLUMNS ? bottoms[i - DJ_COLUMNS] : pushed(0, here, EDGE);
    const right = rights[i];
    const bottom = bottoms[i];
    if (!here && !left && !top && !right && !bottom) return LEVEL;
    const breath = 1 + BREATH * here;
    return {
      wide: (1 + right - left) * breath,
      tall: (1 + bottom - top) * breath,
      right: (left + right) / 2,
      down: (top + bottom) / 2,
      // Its high side is the near one.
      tiltX: (-TILT * (top + bottom)) / (2 * FURTHEST),
      tiltY: (TILT * (left + right)) / (2 * FURTHEST),
    };
  });
}
