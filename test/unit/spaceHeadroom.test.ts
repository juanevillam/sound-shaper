import { describe, expect, it } from 'vitest';

import {
  BASS_BOOST_HZ,
  BASS_BOOST_LEVELS,
  bassDriveGain,
  limiterDriveGain,
  EFFECT_LEVELS,
  echoTaps,
  ECHO_LEVELS,
  REVERB_LEVELS,
  REVERB_PREDELAY_SECONDS,
  reverbTail,
  SOFT_CLIP_CEILING,
  SOFT_CLIP_KNEE,
  softClip,
  softClipCurve,
  spaceImpulse,
  spaceTrimDb,
  type ActiveEffectLevel,
} from '@/lib/shapeDsp';

/**
 * THE SPACE (echo + reverb, one convolver) AND THE BASS BOOST STAY UNDER FULL
 * SCALE — the second half of `shapeHeadroom.test.ts`, split out because a
 * reverb's response is ~100k taps and needs FFT convolution, where that file
 * models sparse taps sample by sample.
 *
 * The convolver is the LAST stage before the output, and every stage in front
 * of it is already proven to land under 0 dBFS (`shapeHeadroom`) or is
 * bounded by construction (the bass boost's soft clipper, below). So the
 * space's trims are proven here on full-scale input directly — including the
 * densest input any earlier stage can hand it, which is bass-boosted material
 * squashed up against the limiter's ceiling.
 *
 * Same caveat as its sibling: arithmetic, not timing. A long response costs
 * the convolver real time on the render thread, and only hardware shows that.
 */

const SR = 48000;

// --- FFT convolution --------------------------------------------------------

const fft = (re: Float64Array, im: Float64Array, inverse: boolean): void => {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(angle);
    const wi = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k += 1) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = next;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i += 1) {
      re[i] /= n;
      im[i] /= n;
    }
  }
};

const spectrum = (x: Float32Array, size: number) => {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  re.set(x);
  fft(re, im, false);
  return { re, im };
};

/** Peak of x ∗ h, given both spectra at the same size. */
const convolvedPeak = (
  a: { re: Float64Array; im: Float64Array },
  b: { re: Float64Array; im: Float64Array },
  length: number,
): number => {
  const n = a.re.length;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    re[i] = a.re[i] * b.re[i] - a.im[i] * b.im[i];
    im[i] = a.re[i] * b.im[i] + a.im[i] * b.re[i];
  }
  fft(re, im, true);
  let m = 0;
  for (let i = 0; i < length; i += 1) m = Math.max(m, Math.abs(re[i]));
  return m;
};

// --- signals -----------------------------------------------------------------

const db = (v: number): number => 20 * Math.log10(v);

/** One RBJ low shelf, the library's S = 1 form, run as Direct Form 1. */
const lowShelf = (x: Float32Array, hz: number, gainDb: number) => {
  const A = Math.pow(10, gainDb / 40);
  const w = (2 * Math.PI * hz) / SR;
  const cw = Math.cos(w);
  const alpha = (Math.sin(w) / 2) * Math.sqrt(2);
  const t = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 + (A - 1) * cw + t;
  const b0 = (A * (A + 1 - (A - 1) * cw + t)) / a0;
  const b1 = (2 * A * (A - 1 - (A + 1) * cw)) / a0;
  const b2 = (A * (A + 1 - (A - 1) * cw - t)) / a0;
  const a1 = (-2 * (A - 1 + (A + 1) * cw)) / a0;
  const a2 = (A + 1 + (A - 1) * cw - t) / a0;
  const y = new Float32Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i += 1) {
    const out = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    y[i] = out;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = out;
  }
  return { y, dcGain: (b0 + b1 + b2) / (1 + a1 + a2) };
};

/** The bass stage exactly as the graph wires it: shelf → drive → curve. */
const bassStage = (
  x: Float32Array,
  level: ActiveEffectLevel,
  drive = bassDriveGain(level),
) => {
  const { y } = lowShelf(x, BASS_BOOST_HZ, BASS_BOOST_LEVELS[level].boostDb);
  const curve = softClipCurve();
  const size = curve.length;
  // The library's `WaveShaper::processNone`, line for line.
  return y.map(sample => {
    const v = (size - 1) * 0.5 * (sample * drive + 1);
    if (v <= 0) return curve[0];
    if (v >= size - 1) return curve[size - 1];
    const k = Math.floor(v);
    const f = v - k;
    return (1 - f) * curve[k] + f * curve[k + 1];
  }) as Float32Array;
};

const signals = (): Record<string, Float32Array> => {
  const n = SR * 3;
  let seed = 12345;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return (seed / 0x7fffffff) * 2 - 1;
  };
  const pink = new Float32Array(n);
  let p0 = 0;
  let p1 = 0;
  let p2 = 0;
  for (let i = 0; i < n; i += 1) {
    const w = rand();
    p0 = 0.99765 * p0 + w * 0.099046;
    p1 = 0.963 * p1 + w * 0.2965164;
    p2 = 0.57 * p2 + w * 1.0526913;
    pink[i] = Math.max(-1, Math.min(1, (p0 + p1 + p2 + w * 0.1848) * 0.2));
  }
  const bass = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const t = i / SR;
    bass[i] =
      Math.tanh(
        6 *
          (Math.sin(2 * Math.PI * 90 * t) +
            0.7 * Math.sin(2 * Math.PI * 180 * t) +
            0.4 * Math.sin(2 * Math.PI * 55 * t)),
      ) * 0.999;
  }
  // A sustained mid-band chord — what a held synth pad or a sung vowel is,
  // and where a reverb's tail lands squarely on the sound it continues.
  const pad = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const t = i / SR;
    pad[i] =
      Math.tanh(
        3 *
          (Math.sin(2 * Math.PI * 220 * t) +
            Math.sin(2 * Math.PI * 277.2 * t) +
            Math.sin(2 * Math.PI * 329.6 * t)),
      ) * 0.999;
  }
  return {
    pink,
    bass,
    pad,
    boostedPink: bassStage(pink, 'high'),
    boostedBass: bassStage(bass, 'high'),
  };
};

const normalised = (x: Float32Array): Float32Array => {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  return x.map(v => v / m) as Float32Array;
};

// --- the tests ---------------------------------------------------------------

/**
 * PROGRAM MATERIAL GATES AT 0 dBFS; A HELD TONE IS THE LIMITER'S.
 *
 * Broadband material (pink, and the dense bass-boosted versions of it) is
 * what a modern master looks like, and none of it may overshoot after the
 * trims alone. A HELD TONE is different, and it is the reason a reverb gets a
 * limiter: a long random tail's spectrum has narrow peaks several dB over its
 * average, and a steady chord or bass note that lands on one rings up past
 * anything the average predicts (measured up to +9 dB untrimmed on the pad).
 * Trimming for that case would make every reverb ~5 dB quieter for a sound
 * that holds one chord for seconds. So the tones are held to a stated
 * residual instead, and the soft clipper after the convolver rounds that
 * residual off under full scale — which `softClip`'s own test proves it
 * always does.
 */
const PROGRAM = ['pink', 'boostedPink', 'boostedBass'];
const HELD_TONE_BUDGET_DB = 5;

describe('space headroom — echo × reverb never clips', () => {
  const sigs = Object.fromEntries(
    Object.entries(signals()).map(([k, v]) => [k, normalised(v)]),
  );
  const longest = spaceImpulse(SR, 'high', 'high')![0].length;
  let size = 1;
  while (size < SR * 3 + longest) size <<= 1;
  const spectra = Object.fromEntries(
    Object.entries(sigs).map(([k, v]) => [k, spectrum(v, size)]),
  );

  for (const echo of EFFECT_LEVELS) {
    for (const reverb of EFFECT_LEVELS) {
      if (echo === 'off' && reverb === 'off') continue;
      const label = `echo:${echo} · reverb:${reverb}`;
      it(`stays under 0 dBFS — ${label}`, () => {
        const ir = spaceImpulse(SR, echo, reverb)!;
        const trim = spaceTrimDb(echo, reverb);
        for (const channel of ir) {
          const h = spectrum(channel, size);
          for (const [name, x] of Object.entries(spectra)) {
            const out = db(convolvedPeak(x, h, SR * 3 + channel.length)) + trim;
            // Echo alone has no limiter, so it gates on everything, exactly
            // as `shapeHeadroom` always has.
            const gated = reverb === 'off' || PROGRAM.includes(name);
            const budget = gated ? 0 : HELD_TONE_BUDGET_DB;
            expect(
              out,
              `${label} on ${name}: ${out.toFixed(2)} dBFS`,
            ).toBeLessThanOrEqual(budget);
          }
        }
      }, 60_000);
    }
  }
});

describe('the space keeps its promises', () => {
  it('with reverb off it is exactly the echo that shipped', () => {
    for (const level of ['low', 'medium', 'high'] as const) {
      const [left, right] = spaceImpulse(SR, level, 'off')!;
      const taps = echoTaps(SR, ECHO_LEVELS[level].feedback);
      expect(left.length).toBe(taps[taps.length - 1].offset + 1);
      for (const tap of taps) expect(left[tap.offset]).toBeCloseTo(tap.gain, 6);
      expect(Array.from(right)).toEqual(Array.from(left));
    }
  });

  it('both off is NO convolver, not a neutral one', () => {
    expect(spaceImpulse(SR, 'off', 'off')).toBeNull();
  });

  it('the dry path passes at unity, and the room waits for its pre-delay', () => {
    const [left] = spaceImpulse(SR, 'off', 'medium')!;
    expect(left[0]).toBe(1);
    const predelay = Math.round(REVERB_PREDELAY_SECONDS * SR);
    for (let i = 1; i < predelay; i += 1) expect(left[i]).toBe(0);
  });

  it('each level is a bigger room heard more, and the two ears differ', () => {
    let lastLength = 0;
    for (const level of ['low', 'medium', 'high'] as const) {
      const left = reverbTail(SR, level, 0);
      const right = reverbTail(SR, level, 1);
      expect(left.length).toBeGreaterThan(lastLength);
      lastLength = left.length;
      const energy = left.reduce((sum, v) => sum + v * v, 0);
      expect(Math.sqrt(energy)).toBeCloseTo(REVERB_LEVELS[level].wet, 5);
      // Decorrelated: a room's tail is many arrivals, not one sound twice.
      let cross = 0;
      for (let i = 0; i < left.length; i += 1) cross += left[i] * right[i];
      expect(Math.abs(cross / energy)).toBeLessThan(0.1);
    }
  });

  it('is the same room every time', () => {
    expect(Array.from(reverbTail(SR, 'low', 0).slice(0, 64))).toEqual(
      Array.from(reverbTail(SR, 'low', 0).slice(0, 64)),
    );
  });
});

describe('bass boost — loud, never over', () => {
  it('passes everything under the knee at exactly unity', () => {
    // The drive (1/D) and the curve (×D) undo each other under the knee, so
    // quiet material is untouched — the stage only ever touches peaks.
    const curve = softClipCurve();
    const drive = limiterDriveGain();
    for (const level of [0.01, 0.1, 0.3, 0.5, SOFT_CLIP_KNEE - 0.01]) {
      for (const sign of [1, -1]) {
        const v = (curve.length - 1) * 0.5 * (sign * level * drive + 1);
        const k = Math.floor(v);
        const f = v - k;
        const out = (1 - f) * curve[k] + f * curve[k + 1];
        expect(out).toBeCloseTo(sign * level, 5);
      }
    }
  });

  it('never exceeds its ceiling, at any input, and never folds back', () => {
    let last = -Infinity;
    for (let u = -8; u <= 8; u += 0.001) {
      const out = softClip(u);
      expect(Math.abs(out)).toBeLessThanOrEqual(SOFT_CLIP_CEILING);
      expect(out).toBeGreaterThanOrEqual(last - 1e-12);
      last = out;
    }
  });

  it('the boost is real — the bottom comes up by the level', () => {
    const tone = new Float32Array(SR);
    for (let i = 0; i < SR; i += 1)
      tone[i] = 0.05 * Math.sin((2 * Math.PI * 40 * i) / SR);
    for (const level of ['low', 'medium', 'high'] as const) {
      const { dcGain } = lowShelf(
        tone,
        BASS_BOOST_HZ,
        BASS_BOOST_LEVELS[level].boostDb,
      );
      expect(db(dcGain)).toBeCloseTo(BASS_BOOST_LEVELS[level].boostDb, 1);
    }
  });

  it('the limiter catches peaks, not the music', () => {
    // Full-scale program through the stage: the share of samples the curve
    // bends (above the knee). Untrimmed it was 14.4 / 25.3 / 39.5 % at Low /
    // Medium / High — a saturator running constantly; trimmed, 2.9 / 3.8 /
    // 5.4 % — a limiter catching peaks.
    const bentShare = (out: Float32Array) => {
      let bent = 0;
      for (const v of out) if (Math.abs(v) > SOFT_CLIP_KNEE) bent += 1;
      return bent / out.length;
    };
    const { pink } = signals();
    const program = normalised(pink);
    for (const level of ['low', 'medium', 'high'] as const) {
      const trimmed = bentShare(bassStage(program, level));
      const untrimmed = bentShare(
        bassStage(program, level, limiterDriveGain()),
      );
      expect(trimmed).toBeLessThan(0.06);
      expect(trimmed).toBeLessThan(untrimmed / 2.5);
    }
  });

  it('every level of boosted full-scale material stays under the ceiling', () => {
    const { pink, bass } = signals();
    for (const level of ['low', 'medium', 'high'] as const) {
      for (const x of [pink, bass]) {
        const out = bassStage(normalised(x), level);
        let m = 0;
        for (const v of out) m = Math.max(m, Math.abs(v));
        expect(m).toBeLessThanOrEqual(SOFT_CLIP_CEILING + 1e-6);
      }
    }
  });
});
