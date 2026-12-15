/**
 * WHERE IN A SONG A STRETCH OF LISTENING IS — the arithmetic of `heard.ts`,
 * with no browser in it. What is heard and what the file holds are both
 * reduced to how loud they are over time, and the one is slid along the other
 * until they agree.
 */

const CUT_HZ = 1500;
/** Frames of the decoded file to a step of its running total. */
const STEP = 16;
const FLOOR = 1e-7;

/** A song's loudness as a running total, so any stretch of it is one sum. */
export type SongSound = { total: Float64Array; stepS: number };

export const songSound = (
  channels: readonly Float32Array[],
  sampleRate: number,
): SongSound => {
  const [samples] = channels;
  const keep = Math.exp((-2 * Math.PI * CUT_HZ) / sampleRate);
  const total = new Float64Array(Math.floor(samples.length / STEP) + 1);
  let one = 0;
  let two = 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    let x = 0;
    for (const channel of channels) x += channel[i];
    x /= channels.length;
    one = x + (one - x) * keep;
    two = one + (two - one) * keep;
    sum += two * two;
    if ((i + 1) % STEP === 0) total[(i + 1) / STEP] = sum / sampleRate;
  }
  return { total, stepS: STEP / sampleRate };
};

const totalAt = ({ total, stepS }: SongSound, s: number): number => {
  const at = Math.max(0, Math.min(total.length - 1.001, s / stepS));
  const i = Math.floor(at);
  return total[i] + (total[i + 1] - total[i]) * (at - i);
};

/** Level against the last few blocks', which is what a beat moves. */
const shape = (levels: Float32Array, span: number): Float32Array => {
  const out = new Float32Array(levels.length);
  let mean = levels[0];
  for (let i = 0; i < levels.length; i += 1) {
    out[i] = levels[i] - mean;
    mean += (levels[i] - mean) / span;
  }
  return out;
};

const SPAN = 24;
/** The place is tried every this many seconds, then between. */
const TRY_S = 0.002;
/** Nearer than this, it is the same place. */
const APART_S = 0.04;

/**
 * `heard` is the mean power of blocks `blockS` apart, played at `rate`. Where
 * in the song did the first block start? Tried within `reachS` of `guessS`;
 * `fit` is how well the best place agrees, 1 for exactly, and `next` how well
 * the best of the OTHERS does: a loop fits itself in several.
 */
export const placeIn = (
  song: SongSound,
  heard: readonly number[],
  blockS: number,
  rate: number,
  guessS: number,
  reachS: number,
): { atS: number; fit: number; next: number } => {
  const n = heard.length;
  const mine = shape(
    Float32Array.from(heard, p => Math.log(p + FLOOR)),
    SPAN,
  );
  let mineSq = 0;
  // The first blocks have no past to be measured against.
  for (let i = SPAN; i < n; i += 1) mineSq += mine[i] * mine[i];

  const lengthS = blockS * rate;
  const tries = Math.ceil((2 * reachS) / TRY_S) + 1;
  const score = new Float32Array(tries);
  const levels = new Float32Array(n);
  let best = 0;
  for (let t = 0; t < tries; t += 1) {
    const from = guessS - reachS + t * TRY_S;
    let before = totalAt(song, from);
    for (let i = 0; i < n; i += 1) {
      const after = totalAt(song, from + (i + 1) * lengthS);
      levels[i] = Math.log((after - before) / lengthS + FLOOR);
      before = after;
    }
    const its = shape(levels, SPAN);
    let both = 0;
    let itsSq = 0;
    for (let i = SPAN; i < n; i += 1) {
      both += mine[i] * its[i];
      itsSq += its[i] * its[i];
    }
    score[t] = both / Math.sqrt(mineSq * itsSq + 1e-9);
    if (score[t] > score[best]) best = t;
  }
  let next = 0;
  for (let t = 0; t < tries; t += 1)
    if (Math.abs(t - best) * TRY_S > APART_S) next = Math.max(next, score[t]);
  // Between two tries, where the top of the curve through them is.
  const left = score[best - 1] ?? score[best];
  const right = score[best + 1] ?? score[best];
  const bend = left - 2 * score[best] + right;
  const between = bend < 0 ? (0.5 * (left - right)) / bend : 0;
  return {
    atS: guessS - reachS + (best + between) * TRY_S,
    fit: score[best],
    next,
  };
};
