import { describe, expect, it } from 'vitest';

import { rng } from '../../src/lib/autoDj/plan';
import { LEVEL, moveHeight, reliefsOf } from '../../src/lib/autoDj/relief';

const stand = (heights: number[], active = -1) =>
  reliefsOf(heights, active) ?? heights.map(() => LEVEL);
const reliefOf = (heights: number[], i: number) => stand(heights)[i];
const COLUMNS = 7;
const ROWS = 10;
const grid = (lit: (column: number, row: number) => number) =>
  Array.from({ length: COLUMNS * ROWS }, (_, i) =>
    lit(i % COLUMNS, Math.floor(i / COLUMNS)),
  );
/** A pad of a 374 × 490 grid, its gap taken off. */
const CELL = { wide: 374 / COLUMNS, tall: 49 };

/** The least ground left between any pad and the next one along. */
const tightest = (heights: number[]): number => {
  let least = Infinity;
  const all = stand(heights);
  for (let i = 0; i < heights.length; i += 1) {
    const a = all[i];
    if (i % COLUMNS < COLUMNS - 1) {
      const b = all[i + 1];
      least = Math.min(
        least,
        CELL.wide * (1 + b.right - a.right) -
          ((CELL.wide - 4) * (a.wide + b.wide)) / 2,
      );
    }
    if (i + COLUMNS < heights.length) {
      const b = all[i + COLUMNS];
      least = Math.min(
        least,
        CELL.tall * (1 + b.down - a.down) -
          ((CELL.tall - 4) * (a.tall + b.tall)) / 2,
      );
    }
  }
  return least;
};

/** The furthest two pads' corners cross, in points. */
const crossed = (heights: number[]): number => {
  const all = stand(heights);
  let most = 0;
  for (let i = 0; i + COLUMNS < heights.length; i += 1) {
    for (const side of [-1, 1]) {
      const column = (i % COLUMNS) + side;
      if (column < 0 || column >= COLUMNS) continue;
      const a = all[i];
      const b = all[i + COLUMNS + side];
      const x =
        ((CELL.wide - 4) * (a.wide + b.wide)) / 2 -
        CELL.wide * (1 + side * (b.right - a.right));
      const y =
        ((CELL.tall - 4) * (a.tall + b.tall)) / 2 -
        CELL.tall * (1 + b.down - a.down);
      most = Math.max(most, Math.min(x, y));
    }
  }
  return most;
};

describe('the relief', () => {
  it('is flat with no light', () => {
    expect(
      reliefOf(
        grid(() => 0),
        31,
      ),
    ).toBe(LEVEL);
  });

  it('gives a lit column room, and squeezes what is beside it', () => {
    const heights = grid(c => (c === 3 ? 1 : 0));
    const crest = reliefOf(heights, 31);
    const beside = reliefOf(heights, 32);
    expect(crest.wide).toBeGreaterThan(1.4);
    // Its own pads keep to their height, so they do not run together.
    expect(crest.tall).toBeLessThan(1.05);
    expect(beside.wide).toBeLessThan(0.95);
    expect(beside.right).toBeGreaterThan(0);
    // Its near side is up: towards the crest, which is on its left.
    expect(beside.tiltY).toBeGreaterThan(0);
    expect(crest.tiltY).toBeCloseTo(0);
  });

  it('swells the middle of a lit block, and pads lit one in two', () => {
    const block = grid((c, r) =>
      c >= 2 && c <= 4 && r >= 3 && r <= 5 ? 1 : 0,
    );
    expect(reliefOf(block, 31).wide).toBeGreaterThan(1.2);
    const checker = grid((c, r) => (c + r) % 2);
    expect(reliefOf(checker, 32).tall).toBeLessThan(0.8);
    expect(reliefOf(checker, 31).tall).toBeGreaterThan(1.2);
  });

  it('never runs one pad into the next, whatever is lit', () => {
    const random = rng(3);
    const shows = [
      grid((c, r) => (c + r) % 2),
      grid(c => c % 2),
      grid((_, r) => r % 2),
      grid(c => (c < 3 ? 1 : 0)),
      grid((c, r) => Math.exp(-((Math.hypot(c - 3, r - 4) - 2) ** 2))),
      ...Array.from({ length: 200 }, () => grid(() => random())),
    ];
    for (const heights of shows) {
      expect(tightest(heights)).toBeGreaterThan(0);
      // Corners of 8 points clear each other up to 4.7.
      expect(crossed(heights)).toBeLessThan(4.7);
    }
  });

  it('never makes the playing pad the hole', () => {
    const around = grid((c, r) => (c + r) % 2);
    const playing = stand(around, 32)[32];
    expect(playing.wide).toBeGreaterThan(0.95);
    expect(playing.tall).toBeGreaterThan(0.95);
  });

  it('leaves every number its room', () => {
    const random = rng(9);
    let least = 1;
    for (let k = 0; k < 200; k += 1) {
      const heights = grid(() => (random() < 0.5 ? 0 : 1));
      for (let i = 0; i < 70; i += 1)
        least = Math.min(least, reliefOf(heights, i).wide);
    }
    // 26 points of digits in a pad of 49.
    expect(least).toBeGreaterThan(0.56);
  });

  it('is up within three frames of a hit, and settles after it', () => {
    let height = 0;
    for (let f = 0; f < 3; f += 1) height = moveHeight(height, 1, 1 / 60);
    expect(height).toBeGreaterThan(0.85);
    for (let f = 0; f < 60; f += 1) height = moveHeight(height, 0, 1 / 60);
    expect(height).toBe(0);
  });
});
