import { describe, expect, it } from 'vitest';

import { type DjStage } from '../../src/lib/autoDj/director';
import { restState, rng } from '../../src/lib/autoDj/plan';
import {
  nextPulse,
  pulseGait,
  sweepPath,
  sweepTimes,
} from '../../src/lib/autoDj/stage';

const stage: DjStage = {
  setId: 1,
  soundId: 'a',
  startS: 0,
  endS: 32,
  firstBarS: 0,
  beatS: 0.5,
  sure: Array<number>(80).fill(1),
  sections: [
    { kind: 'verse', startS: 0, endS: 16 },
    { kind: 'peak', startS: 16, endS: 32 },
    { kind: 'break', startS: 32, endS: 48 },
  ],
  next: null,
};

describe('nextPulse', () => {
  it('falls on the beat, and means most where a drop arrives', () => {
    expect(nextPulse(stage, 15.6, 1)).toEqual({
      atS: 16,
      arrival: true,
      peak: true,
      beat: 32,
      rise: 0,
      sure: true,
      strength: 1,
    });
    const strengths = [16.1, 17.6].map(at => nextPulse(stage, at, 1)!);
    // Beat two of the drop, then its second bar.
    expect(strengths.map(p => p.atS)).toEqual([16.5, 18]);
    expect(strengths[0].strength).toBeLessThan(strengths[1].strength);
    expect(strengths[1].strength).toBeLessThan(1);
  });

  it('is softer outside a drop', () => {
    expect(nextPulse(stage, 4.1, 1)!.strength).toBeLessThan(
      nextPulse(stage, 20.1, 1)!.strength,
    );
  });

  it('steps every other beat when asked, and never misses a bar', () => {
    let bars = 0;
    for (let at = 0.01; ; ) {
      const next = nextPulse(stage, at, 2);
      if (!next) break;
      expect(next.atS % 1).toBeCloseTo(0);
      if (next.atS % 2 === 0) bars += 1;
      at = next.atS + 0.01;
    }
    expect(bars).toBe(15);
  });

  it('still moves for a sound with no pulse, and stops at the cut', () => {
    expect(nextPulse({ ...stage, beatS: 0 }, 1, 1)!.atS).toBeCloseTo(1.2);
    expect(nextPulse(stage, 31.9, 1)).toBeNull();
  });
});

describe('pulseGait', () => {
  const look = restState();

  it('moves at the pace of the edit', () => {
    const pace = (['ultraSlowed', 'slowed', 'original', 'spedUp'] as const).map(
      speed => pulseGait({ ...look, speed }).speed,
    );
    expect(pace).toEqual([...pace].sort((a, b) => a - b));
    expect(new Set(pace).size).toBe(4);
  });

  it('gives every effect a step of its own', () => {
    const plain = pulseGait(look);
    expect(pulseGait({ ...look, reverb: 'low' }).tail).toBeGreaterThan(
      plain.tail,
    );
    expect(pulseGait({ ...look, bass: 'low' }).weight).toBeGreaterThan(
      plain.weight,
    );
    expect(pulseGait({ ...look, echo: 'low' }).echoes).toBeGreaterThan(0);
    expect(pulseGait({ ...look, eightD: 'low' }).circles).toBe(true);
    expect(plain.echoes).toBe(0);
    expect(plain.circles).toBe(false);
  });
});

describe('the pads', () => {
  it('sweeps over other pads and lands on the one asked for, slowing down', () => {
    const path = sweepPath(42, 70, 14, rng(1));
    expect(path).toHaveLength(14);
    expect(path[13]).toBe(42);
    expect(path.slice(0, 13)).not.toContain(42);
    const times = sweepTimes(14, 900);
    expect(times[13]).toBe(900);
    expect(times[13] - times[12]).toBeGreaterThan(times[1] - times[0]);
  });
});
