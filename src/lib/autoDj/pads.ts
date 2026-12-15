// ---------------------------------------------------------------------------
// AUTO DJ — THE 70 PADS, AS NUMBERS: how lit a pad is at rest, how the lens
// opens under whatever points at the grid, and which touch is whose. The app's
// `DjPadGrid` and the web's draw from here, so the two grids cannot drift.
// ---------------------------------------------------------------------------

import { DJ_COLUMNS, DJ_ROWS } from './setLibrary';

/** Between two pads: a fixed hairline of ground. */
export const PAD_GAP = 4;
/**
 * The least a row of pads takes, gap included. Where the screen has more they
 * share it; where it has less they keep this and the sheet scrolls.
 */
export const ROW_MIN = 38;
/** Shorter than this, the pads scroll. */
export const GRID_MIN_HEIGHT = ROW_MIN * DJ_ROWS;

/** A pad's own fill, calmest row to wildest. */
const FILL = { from: 0.05, to: 0.17 };
export const padFill = (heat: number): number =>
  FILL.from + (FILL.to - FILL.from) * ((heat - 1) / (DJ_ROWS - 1));
/** The ink of the numbers and the column heads. */
export const NUMBER_ALPHA = 0.95;
export const HEAD_REST_ALPHA = 0.6;
/** A lit pad's light, at most: past this its number stops reading. */
export const BRIGHTEST = { dark: 0.47, light: 0.38 };

/**
 * ONE PAD IS CHOSEN, AND ONLY ONE LOOKS IT (Juan, 2026-12-15). The lens used to
 * follow the finger, like the Mac's Dock, so its neighbours swelled and lit
 * with it, and between two pads both looked chosen. Now it stands on the pad
 * under the finger and glides to the next: that one grows and is all but the
 * ink, and the ones around it draw in and step aside, dark. In pads' own sizes.
 */
export const LENS = { grow: 0.5, shrink: 0.13, push: 0.2, reach: 2.2 };
/** From one pad to the next. */
export const LENS_GLIDE_MS = 110;
export const LENS_SPRING = { damping: 20, mass: 0.4, stiffness: 320 };
export const LENS_CLOSE_MS = 240;
/** Under this the lens is closed. */
const LENS_SHUT = 0.002;

/** How long a finger rests before the lens opens; longer where pads scroll. */
export const REST_MS = { still: 110, scrolling: 180 };
/** How far it sets off before the move says whose touch it is. */
export const SET_OFF = 8;

/** How lit by the finger a pad is when it is the one under it. */
export const UNDER = 0.4;

/**
 * What one pad is told about a finger: how near it is, 1 under it to 0 at
 * `LENS.reach`, and how far to move out of its way, in points.
 */
export type Touch = { near: number; right: number; down: number };
export const AWAY: Touch = { near: 0, right: 0, down: 0 };

/** How lit the finger makes a pad: the one it is on, and no other. */
export const touched = (near: number): number => {
  'worklet';
  const fourth = near * near * near * near;
  return fourth * fourth;
};

/** How large a pad is: the one under the finger grows, those by it draw in. */
export const swollen = (near: number): number => {
  'worklet';
  return 1 + LENS.grow * touched(near) - LENS.shrink * 4 * near * (1 - near);
};

/**
 * What pad `i` (from 0) is told about a finger at `px`, `py`, with the lens
 * `open` so far, or null when it is out of reach. The reach ENDS, smoothly: a
 * curve that never quite gets to zero concerns all 70 pads on every frame.
 */
export function touchOn(
  i: number,
  px: number,
  py: number,
  open: number,
  width: number,
  height: number,
): Touch | null {
  'worklet';
  const w = width / DJ_COLUMNS;
  const h = height / DJ_ROWS;
  const right = ((i % DJ_COLUMNS) + 0.5) * w - px;
  const down = (Math.floor(i / DJ_COLUMNS) + 0.5) * h - py;
  const far = ((right / w) ** 2 + (down / h) ** 2) / (LENS.reach * LENS.reach);
  if (open < LENS_SHUT || far >= 1) return null;
  const near = open * (1 - far) * (1 - far);
  return {
    near,
    right: right * LENS.push * near,
    down: down * LENS.push * near,
  };
}

/** The pad at a place on the grid, 0 for none. */
export function padAt(
  px: number,
  py: number,
  width: number,
  height: number,
): number {
  'worklet';
  const column = Math.floor((px / width) * DJ_COLUMNS);
  const row = Math.floor((py / height) * DJ_ROWS);
  return column < 0 || column >= DJ_COLUMNS || row < 0 || row >= DJ_ROWS
    ? 0
    : row * DJ_COLUMNS + column + 1;
}

/** The middle of a pad: where the lens stands while it is the one chosen. */
export function padCentre(
  id: number,
  width: number,
  height: number,
): { x: number; y: number } {
  'worklet';
  return {
    x: ((((id - 1) % DJ_COLUMNS) + 0.5) * width) / DJ_COLUMNS,
    y: ((Math.floor((id - 1) / DJ_COLUMNS) + 0.5) * height) / DJ_ROWS,
  };
}
