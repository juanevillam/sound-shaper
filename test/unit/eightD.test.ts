import { describe, expect, it } from 'vitest';

import { EIGHT_D_LEVELS } from '@/lib/shapeDsp';

/**
 * 8D's stage exactly as the graph wires it: a 1-channel 'explicit' gain
 * (the library's speaker downmix, 0.5 L + 0.5 R) into the panner's MONO path
 * (`StereoPannerNode::processNode`, 0.13.2: equal-power cos/sin of the angle).
 */
const orbitStage = (l: number, r: number, pan: number) => {
  const mono = 0.5 * l + 0.5 * r;
  const angle = ((Math.max(-1, Math.min(1, pan)) + 1) / 2) * (Math.PI / 2);
  return [mono * Math.cos(angle), mono * Math.sin(angle)] as const;
};

/** The panner's STEREO path, the one the downmix exists to avoid. */
const stereoPath = (l: number, r: number, pan: number) => {
  const x = pan <= 0 ? pan + 1 : pan;
  const gainL = Math.cos((x * Math.PI) / 2);
  const gainR = Math.sin((x * Math.PI) / 2);
  return pan <= 0 ? [l + r * gainL, r * gainR] : [l * gainL, r + l * gainR];
};

describe('8D audio', () => {
  it('never raises a sample over its input, at any pan', () => {
    for (let pan = -1; pan <= 1; pan += 0.01)
      for (const [l, r] of [
        [1, 1],
        [1, -1],
        [1, 0],
        [-1, -1],
        [0.7, 0.9],
      ]) {
        const [outL, outR] = orbitStage(l, r, pan);
        expect(Math.abs(outL)).toBeLessThanOrEqual(1 + 1e-9);
        expect(Math.abs(outR)).toBeLessThanOrEqual(1 + 1e-9);
      }
  });

  it('the stereo path it avoids would clip a near-mono master by 6 dB', () => {
    const [left] = stereoPath(1, 1, -1);
    expect(20 * Math.log10(left)).toBeCloseTo(6.02, 1);
  });

  it('keeps the power constant around the lap (equal-power panning)', () => {
    for (let pan = -1; pan <= 1; pan += 0.05) {
      const [outL, outR] = orbitStage(1, 1, pan);
      expect(outL * outL + outR * outR).toBeCloseTo(1, 9);
    }
  });

  it('a higher level laps faster and reaches further', () => {
    const { low, medium, high } = EIGHT_D_LEVELS;
    expect(low.periodSeconds).toBeGreaterThan(medium.periodSeconds);
    expect(medium.periodSeconds).toBeGreaterThan(high.periodSeconds);
    expect(low.depth).toBeLessThan(medium.depth);
    expect(medium.depth).toBeLessThan(high.depth);
    expect(high.depth).toBeLessThanOrEqual(1);
  });
});
