import { describe, expect, it } from 'vitest';

import { rng } from '../../src/lib/autoDj/plan';
import { placeIn, songSound } from '../../web/src/songMatch';

const RATE = 11025;
const BLOCK_S = 256 / 48000;

/** Twenty seconds of hits at uneven times, over a little noise. */
const song = (() => {
  const random = rng(7);
  const samples = new Float32Array(RATE * 20);
  for (let i = 0; i < samples.length; i += 1)
    samples[i] = (random() - 0.5) * 0.02;
  for (let s = 0.3; s < 19; s += 0.18 + random() * 0.3) {
    const loud = 0.3 + random() * 0.6;
    for (let i = 0; i < RATE * 0.1; i += 1)
      samples[Math.floor(s * RATE) + i] +=
        loud *
        Math.exp(-i / (RATE * 0.03)) *
        Math.sin((2 * Math.PI * 180 * i) / RATE);
  }
  return songSound([samples], RATE);
})();

/** What the tap would report from `atS`, played at `rate`. */
const heard = (atS: number, rate: number, seconds: number) =>
  Array.from({ length: Math.floor(seconds / BLOCK_S) }, (_, i) => {
    const from = Math.round((atS + i * BLOCK_S * rate) / song.stepS);
    const to = Math.round((atS + (i + 1) * BLOCK_S * rate) / song.stepS);
    return (
      (song.total[to] - song.total[from]) /
      (Math.max(1, to - from) * song.stepS)
    );
  });

describe('placeIn', () => {
  it('finds the place to 3 ms, at any speed, from a guess well off', () => {
    for (const rate of [0.65, 1, 1.35])
      for (const atS of [2.1, 7.77, 12.4]) {
        const {
          atS: found,
          fit,
          next,
        } = placeIn(
          song,
          heard(atS, rate, 1.2),
          BLOCK_S,
          rate,
          atS + 0.45,
          0.7,
        );
        expect(Math.abs(found - atS)).toBeLessThan(0.003);
        expect(fit).toBeGreaterThan(0.8);
        expect(fit - next).toBeGreaterThan(0.08);
      }
  });

  it('is not sure of a place in something else', () => {
    const { fit } = placeIn(song, heard(15, 1, 1.2), BLOCK_S, 1, 4, 0.7);
    expect(fit).toBeLessThan(0.8);
  });
});
