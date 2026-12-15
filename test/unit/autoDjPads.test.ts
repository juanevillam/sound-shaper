import { describe, expect, it } from 'vitest';

import { LENS, padAt, padFill, touchOn } from '../../src/lib/autoDj/pads';
import { DJ_SETS } from '../../src/lib/autoDj/setLibrary';

const box = { width: 374, height: 494 };
const at = (id: number) => ({
  x: (((id - 1) % 7) + 0.5) * (box.width / 7),
  y: (Math.floor((id - 1) / 7) + 0.5) * (box.height / 10),
});
const touch = (i: number, x: number, y: number, open = 1) =>
  touchOn(i, x, y, open, box.width, box.height);

describe('the lens', () => {
  it('names the pad under the finger, and none off the grid', () => {
    for (const { id } of DJ_SETS) {
      const { x, y } = at(id);
      expect(padAt(x, y, box.width, box.height)).toBe(id);
    }
    expect(padAt(-1, 10, box.width, box.height)).toBe(0);
    expect(padAt(10, box.height + 1, box.width, box.height)).toBe(0);
  });

  it('is strongest under the finger, pushes the rest out, and ends', () => {
    const { x, y } = at(32);
    expect(touch(31, x, y)).toEqual({ near: 1, right: 0, down: 0, lit: 1 });
    const right = touch(32, x, y)!;
    expect(right.near).toBeLessThan(1);
    expect(right.right).toBeGreaterThan(0);
    expect(touch(24, x, y)!.down).toBeLessThan(0);
    const reached = DJ_SETS.filter((_, i) => touch(i, x, y));
    expect(reached.length).toBeLessThan(Math.PI * (LENS.reach + 1) ** 2);
    expect(touch(31, x, y, 0)).toBeNull();
  });

  it('makes one pad solid and no other, even near an edge', () => {
    const cell = box.width / 7;
    for (const off of [-0.49, 0, 0.49]) {
      const { x, y } = at(32);
      for (let i = 0; i < 70; i += 1) {
        const lit = touch(i, x + off * cell, y)?.lit ?? 0;
        if (i === 31) expect(lit).toBe(1);
        else expect(lit).toBeLessThan(0.3);
      }
    }
  });

  it('fills denser on the way down', () => {
    const fills = Array.from({ length: 10 }, (_, i) => padFill(i + 1));
    expect(fills).toEqual([...fills].sort((a, b) => a - b));
  });
});
