// ---------------------------------------------------------------------------
// AUTO DJ — THE SONG MAP. What the DJ knows about a sound before it plays a
// note of it: the tempo, where the beats and bars fall, and how loud each bar
// is. Pure, so it is unit-tested against synthetic signals; the decode and the
// cache are `songMap.ts`.
//
// IT IS COMPUTED OFFLINE, ONCE PER SOUND, NOT LISTENED TO LIVE, and that is the
// whole design. A live `AnalyserNode` (the one the rejected reactive backdrop
// used) only ever knows the PAST, and the move a DJ is known for — closing the
// sound down through a build and throwing it open on the drop — has to start
// eight bars BEFORE the drop it answers. A decoded file knows the future, and
// its beat grid is exact rather than polled at a JS timer's resolution.
//
// No model and no server: an onset envelope, an autocorrelation for the tempo,
// a comb for the phase. The classic recipe. Beside loudness, each bar carries
// how much BASS it has (the kick and the bass line — what a breakdown takes
// away) and how BRIGHT it is (what a build adds), which is what lets the set
// tell a song's sections apart (`sections.ts`). A sound with no steady pulse
// is measured in time blocks instead, and the same three readings hold.
// ---------------------------------------------------------------------------

export type SongMap = {
  /** Bump when the shape changes, so a cached map is never misread. */
  version: 3;
  durationS: number;
  /** 0 when no steady pulse was found — the DJ then moves on time alone. */
  bpm: number;
  /** Seconds per beat (60 / bpm); 0 with no pulse. */
  beatS: number;
  /**
   * The first DOWNBEAT at or after 0 — bar `i` starts at
   * `firstBarS + i * 4 * beatS`. 0 with no pulse.
   */
  firstBarS: number;
  /** 0…1 — how clearly the pulse stood out of the onset envelope. */
  confidence: number;
  /**
   * Loudness per bar, normalised so the song's loud passages sit near 1.
   * With no pulse, per 2-second block instead (see `blockS`).
   */
  bars: number[];
  /**
   * Low-band (< 150 Hz) level per bar, normalised like `bars`: the kick and
   * the bass line. A breakdown is a stretch where this falls away.
   */
  bass: number[];
  /**
   * How much of each bar sits above ~2.5 kHz, normalised so the song's
   * brightest passages sit near 1: hats, risers, the top of a build.
   */
  bright: number[];
  /**
   * Per bar, whether the hits really land on the grid there: 1 or 0. What is
   * SHOWN on the beat keeps still where this is 0. Empty with no pulse.
   */
  sure: number[];
  /** With no pulse, the length of each `bars` block; otherwise 4 × beatS. */
  blockS: number;
};

/** Analysis rate. Enough for a kick and a snare; cheap to walk in JS. */
export const ANALYSIS_SAMPLE_RATE = 11025;
const HOP = 256; // ~23 ms frames at 11025 Hz
/** The finer frames the grid is settled on: ~6 ms. */
const FINE = 64;
const LOW_HZ = 150; // the kick's band
const HIGH_HZ = 2500; // where a build's hats and risers live
const BPM_MIN = 70;
const BPM_MAX = 180;
/**
 * The prior every tempo tracker carries: autocorrelation scores half and
 * double the true tempo almost as well as the tempo itself, so the tie goes
 * to the octave nearest a typical dance tempo. Wide on purpose — reggaeton's
 * 90–100 and techno's 125–140 both have to win when they are what is there.
 */
const BPM_PRIOR_CENTRE = 115;
const BPM_PRIOR_OCTAVES = 1.0;
/**
 * Below this the pulse is too weak to quantise anything to. MEASURED: white
 * noise reaches 0.17 (the comb tries many candidates and one always catches
 * something), while every track with a real kick in the test set read 0.8–1.
 */
export const MIN_CONFIDENCE = 0.3;
const NO_PULSE_BLOCK_S = 2;

const log = (x: number) => Math.log(x + 1e-9);

/** Frame-level energies: the kick band, the top band and the whole signal. */
function frameEnergies(samples: Float32Array, sampleRate: number) {
  const frames = Math.floor(samples.length / HOP);
  const low = new Float32Array(frames);
  const high = new Float32Array(frames);
  const full = new Float32Array(frames);
  const fineLow = new Float32Array(frames * (HOP / FINE));
  const fineFull = new Float32Array(frames * (HOP / FINE));
  const a = 1 - Math.exp((-2 * Math.PI * LOW_HZ) / sampleRate);
  const h = 1 - Math.exp((-2 * Math.PI * HIGH_HZ) / sampleRate);
  let y = 0;
  let below = 0;
  for (let f = 0; f < frames; f += 1) {
    let lowSum = 0;
    let highSum = 0;
    let fullSum = 0;
    const base = f * HOP;
    for (let i = 0; i < HOP; i += 1) {
      const x = samples[base + i];
      y += a * (x - y);
      below += h * (x - below);
      const top = x - below;
      lowSum += y * y;
      highSum += top * top;
      fullSum += x * x;
      const fine = Math.floor((base + i) / FINE);
      fineLow[fine] += y * y;
      fineFull[fine] += x * x;
    }
    low[f] = lowSum / HOP;
    high[f] = highSum / HOP;
    full[f] = fullSum / HOP;
  }
  return { low, high, full, frames, fineLow, fineFull };
}

/**
 * The onset envelope: how sharply energy ROSE, frame to frame, weighted toward
 * the kick. A moving mean is taken off so a loud passage does not read as one
 * long onset.
 */
function onsetEnvelope(low: Float32Array, full: Float32Array): Float32Array {
  const n = low.length;
  const raw = new Float32Array(n);
  for (let f = 1; f < n; f += 1) {
    const dLow = Math.max(0, log(low[f]) - log(low[f - 1]));
    const dFull = Math.max(0, log(full[f]) - log(full[f - 1]));
    raw[f] = 0.65 * dLow + 0.35 * dFull;
  }
  const window = 11; // ~0.25 s each side
  const out = new Float32Array(n);
  let sum = 0;
  for (let f = 0; f < Math.min(n, window); f += 1) sum += raw[f];
  for (let f = 0; f < n; f += 1) {
    const add = f + window;
    const drop = f - window - 1;
    if (add < n) sum += raw[add];
    if (drop >= 0) sum -= raw[drop];
    const count = Math.min(n - 1, f + window) - Math.max(0, f - window) + 1;
    out[f] = Math.max(0, raw[f] - sum / count);
  }
  return out;
}

/** Linear-interpolated read, 0 outside the array. */
const at = (env: Float32Array, x: number): number => {
  const i = Math.floor(x);
  if (i < 0 || i + 1 >= env.length) return 0;
  const t = x - i;
  return env[i] * (1 - t) + env[i + 1] * t;
};

/** How much onset lands on a grid of `period` frames starting at `phase`. */
const combScore = (env: Float32Array, period: number, phase: number) => {
  let sum = 0;
  let count = 0;
  for (let x = phase; x < env.length - 1; x += period) {
    sum += at(env, x);
    count += 1;
  }
  return count ? sum / count : 0;
};

const bestPhase = (env: Float32Array, period: number) => {
  let best = 0;
  let bestScore = -1;
  const steps = Math.max(8, Math.ceil(period * 2));
  for (let s = 0; s < steps; s += 1) {
    const phase = (s / steps) * period;
    const score = combScore(env, period, phase);
    if (score > bestScore) {
      bestScore = score;
      best = phase;
    }
  }
  return { phase: best, score: bestScore };
};

/**
 * A [1 2 1] blur, twice. An onset is one frame wide, and a tempo whose period
 * falls BETWEEN two integer lags (140 BPM is 18.46 frames) lands on neither, so
 * its slower octave — 36.9, almost whole — won. Measured on a synthetic 140.
 * Widening each spike lets both neighbours of a fractional lag see it.
 */
function blur(env: Float32Array): Float32Array {
  let cur = env;
  for (let pass = 0; pass < 2; pass += 1) {
    const next = new Float32Array(cur.length);
    for (let f = 0; f < cur.length; f += 1) {
      next[f] =
        0.25 * (cur[f - 1] ?? 0) + 0.5 * cur[f] + 0.25 * (cur[f + 1] ?? 0);
    }
    cur = next;
  }
  return cur;
}

const tempoPrior = (bpm: number): number => {
  const octaves = Math.log2(bpm / BPM_PRIOR_CENTRE) / BPM_PRIOR_OCTAVES;
  return Math.exp(-0.5 * octaves * octaves);
};

/**
 * CANDIDATE PERIODS, not a verdict. The autocorrelation's peaks say which lags
 * repeat; which of them is THE beat is decided against the whole track by the
 * comb (`analyzeSamples`). Taking the autocorrelation's top peak outright was
 * the first version, and on real music it read a reggaeton at double time
 * (178 for ~89) and missed another's pulse entirely.
 */
function candidatePeriods(raw: Float32Array, frameRate: number): number[] {
  const env = blur(raw);
  const minLag = Math.floor((frameRate * 60) / BPM_MAX);
  const maxLag = Math.ceil((frameRate * 60) / BPM_MIN);
  const n = env.length;
  const ac = new Float32Array(maxLag + 2);
  for (
    let lag = Math.max(1, minLag - 1);
    lag <= maxLag + 1 && lag < n;
    lag += 1
  ) {
    let sum = 0;
    for (let f = 0; f + lag < n; f += 1) sum += env[f] * env[f + lag];
    ac[lag] = sum / (n - lag);
  }

  const peaks: { lag: number; value: number }[] = [];
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    if (ac[lag] > ac[lag - 1] && ac[lag] >= ac[lag + 1]) {
      // Parabolic refinement to a fractional lag.
      const l = ac[lag - 1];
      const c = ac[lag];
      const r = ac[lag + 1];
      const denom = l - 2 * c + r;
      const shift = denom !== 0 ? (0.5 * (l - r)) / denom : 0;
      peaks.push({ lag: lag + Math.max(-0.5, Math.min(0.5, shift)), value: c });
    }
  }
  peaks.sort((a, b) => b.value - a.value);

  const minPeriod = (frameRate * 60) / BPM_MAX;
  const maxPeriod = (frameRate * 60) / BPM_MIN;
  const out: number[] = [];
  for (const { lag } of peaks.slice(0, 5)) {
    // Each peak and its octaves: the comb, not the peak height, decides.
    for (const p of [lag, lag * 2, lag / 2]) {
      if (p >= minPeriod && p <= maxPeriod) out.push(p);
    }
  }
  return out;
}

/**
 * Fine-tune the period against the WHOLE track: a lag that is off by a
 * hundredth of a frame drifts a full beat over three minutes, and the comb is
 * what notices.
 */
function refinePeriod(env: Float32Array, period: number) {
  let best = { period, ...bestPhase(env, period) };
  for (let k = -20; k <= 20; k += 1) {
    if (k === 0) continue;
    const p = period * (1 + k * 0.0005);
    const r = bestPhase(env, p);
    if (r.score > best.score) best = { period: p, ...r };
  }
  return best;
}

/** How sharply a hit starts, on the fine frames, as `onsetEnvelope` hears it. */
function fineOnsets(low: Float32Array, full: Float32Array): Float32Array {
  const n = low.length;
  let top = 0;
  for (let f = 0; f < n; f += 1) top = Math.max(top, low[f], full[f]);
  // Over a floor, so a tail dying into silence is not a run of tiny onsets.
  const level = (x: number) => Math.log(x + top * 1e-4 + 1e-12);
  const raw = new Float32Array(n);
  for (let f = 2; f < n; f += 1) {
    raw[f] =
      0.65 * Math.max(0, level(low[f]) - level(low[f - 2])) +
      0.35 * Math.max(0, level(full[f]) - level(full[f - 2]));
  }
  return blur(raw);
}

/** The shifts a window of beats is tried at, as shares of a beat. */
const SHIFTS = 48;
const WINDOW_BEATS = 16;
/** A window further than this from the grid is not on it, in seconds. */
const ON_GRID_S = 0.04;
/** How far the grid must stand over the other shifts to be called a beat. */
const CLEAR = 1.9;
/** The share of the clear windows that must agree for a song to be locked. */
const LOCKED = 0.8;

/**
 * THE GRID, SETTLED ON THE HITS THEMSELVES. The comb above finds the tempo on
 * 23 ms frames: right to a few hundredths of a BPM, which over a song walks
 * 40 ms away, and now and then locked to what plays BETWEEN the beats
 * (measured over the 33 songs in Juan's own library, 2026-12-15). So the song
 * is taken sixteen beats at a time on 6 ms frames: where the hits fall in all
 * of them together is the beat, a line through where they fall in each is the
 * tempo, and the windows they do not agree in are the ones not to be shown.
 */
function settleGrid(
  onsets: Float32Array,
  fineRate: number,
  beatS: number,
  phaseS: number,
  durationS: number,
): { beatS: number; phaseS: number; sureAt: (atS: number) => boolean } {
  const score = (startS: number, beat: number, shiftS: number) => {
    let sum = 0;
    for (let b = 0; b < WINDOW_BEATS; b += 1) {
      sum += at(onsets, (startS + b * beat + shiftS) * fineRate);
    }
    return sum / WINDOW_BEATS;
  };
  const windowsOf = (beat: number, phase: number) => {
    const out: { startS: number; scores: number[]; mean: number }[] = [];
    const lengthS = WINDOW_BEATS * beat;
    for (let s = phase; s + lengthS < durationS; s += lengthS / 2) {
      const scores = Array.from({ length: SHIFTS }, (_, i) =>
        score(s, beat, (i / SHIFTS) * beat),
      );
      const mean = scores.reduce((x, y) => x + y, 0) / SHIFTS;
      if (mean > 1e-6) out.push({ startS: s, scores, mean });
    }
    return out;
  };
  const bestOf = (scores: readonly number[]) =>
    scores.reduce((best, v, i) => (v > scores[best] ? i : best), 0);

  // 1. The shift the whole song agrees on.
  let windows = windowsOf(beatS, phaseS);
  if (windows.length < 2) return { beatS, phaseS, sureAt: () => true };
  const total = Array.from({ length: SHIFTS }, (_, i) =>
    windows.reduce((sum, w) => sum + Math.min(6, w.scores[i] / w.mean), 0),
  );
  let phase = phaseS + (bestOf(total) / SHIFTS) * beatS;
  let beat = beatS;

  // 2. The line through each window's own answer, twice, closer each time.
  for (const reachS of [0.08, 0.045]) {
    let n = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (const { startS, mean } of windowsOf(beat, phase)) {
      let shift = 0;
      let most = -1;
      for (let d = -reachS; d <= reachS; d += 0.004) {
        const v = score(startS, beat, d);
        if (v > most) {
          most = v;
          shift = d;
        }
      }
      if (most / mean < CLEAR) continue;
      const beats = (startS - phase) / beat + WINDOW_BEATS / 2;
      n += 1;
      sx += beats;
      sy += shift;
      sxx += beats * beats;
      sxy += beats * shift;
    }
    if (n < 3) break;
    const spread = n * sxx - sx * sx;
    const slope = spread > 0 ? (n * sxy - sx * sy) / spread : 0;
    phase += (sy - slope * sx) / n;
    beat += slope;
  }

  // 3. Where the hits are on it.
  windows = windowsOf(beat, phase);
  const marks = windows.map(({ scores, mean, startS }) => {
    const near = Math.max(1, Math.round((ON_GRID_S / beat) * SHIFTS));
    let on = 0;
    for (let i = -near; i <= near; i += 1) {
      on = Math.max(on, scores[(i + SHIFTS) % SHIFTS]);
    }
    const top = scores[bestOf(scores)];
    const clear = top / mean >= CLEAR;
    return { startS, clear, sure: clear && on >= top * 0.92 };
  });
  // A quiet stretch of a song whose beat holds everywhere else is on it too.
  // One whose hits are clear and fall somewhere else is not shown.
  const heard = marks.filter(m => m.clear);
  const holds =
    heard.length >= marks.length * 0.4 &&
    heard.filter(m => m.sure).length >= heard.length * LOCKED;
  if (holds) for (const m of marks) m.sure ||= !m.clear;
  const half = (WINDOW_BEATS / 2) * beat;
  return {
    beatS: beat,
    phaseS: phase,
    // Any window that holds it and is sure: they overlap by half.
    sureAt: atS =>
      marks.some(
        m => m.sure && atS >= m.startS - 0.1 && atS < m.startS + half * 2 - 0.1,
      ),
  };
}

const percentile = (values: number[], q: number): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
};

/** Mean RMS of `energy` over each block [start, start + lengthS). */
function blockRms(
  energy: Float32Array,
  frameRate: number,
  starts: number[],
  lengthS: number,
): number[] {
  return starts.map(start => {
    const a = Math.max(0, Math.floor(start * frameRate));
    const b = Math.min(
      energy.length,
      Math.floor((start + lengthS) * frameRate),
    );
    if (b <= a) return 0;
    let sum = 0;
    for (let f = a; f < b; f += 1) sum += energy[f];
    return Math.sqrt(sum / (b - a));
  });
}

/** Scaled so the 90th percentile sits at 1, to three decimals. */
const normalise = (raw: number[]): number[] => {
  const ref = percentile(raw, 0.9) || 1;
  return raw.map(v => Math.round((v / ref) * 1000) / 1000);
};

/** Loudness, bass and brightness per block. */
function blockReadings(
  energies: { low: Float32Array; high: Float32Array; full: Float32Array },
  frameRate: number,
  starts: number[],
  lengthS: number,
): Pick<SongMap, 'bars' | 'bass' | 'bright'> {
  const full = blockRms(energies.full, frameRate, starts, lengthS);
  const low = blockRms(energies.low, frameRate, starts, lengthS);
  const high = blockRms(energies.high, frameRate, starts, lengthS);
  return {
    bars: normalise(full),
    bass: normalise(low),
    // A RATIO, so a quiet bright passage still reads bright.
    bright: normalise(high.map((v, i) => (full[i] > 1e-6 ? v / full[i] : 0))),
  };
}

/**
 * The map for one decoded, mono signal. `samples` should be at
 * `ANALYSIS_SAMPLE_RATE`, but any rate works — the frame rate is derived.
 */
export function analyzeSamples(
  samples: Float32Array,
  sampleRate: number,
): SongMap {
  const durationS = samples.length / sampleRate;
  const frameRate = sampleRate / HOP;
  const energies = frameEnergies(samples, sampleRate);
  const { low, full, frames } = energies;

  const noPulse = (): SongMap => {
    const starts: number[] = [];
    for (let s = 0; s < durationS; s += NO_PULSE_BLOCK_S) starts.push(s);
    return {
      version: 3,
      durationS,
      bpm: 0,
      beatS: 0,
      firstBarS: 0,
      confidence: 0,
      ...blockReadings(energies, frameRate, starts, NO_PULSE_BLOCK_S),
      sure: [],
      blockS: NO_PULSE_BLOCK_S,
    };
  };

  if (frames < frameRate * 8) return noPulse();

  const env = onsetEnvelope(low, full);
  const candidates = candidatePeriods(env, frameRate);
  if (!candidates.length) return noPulse();

  // HOW FAR THE GRID STANDS OUT OF THE ENVELOPE AS A WHOLE. Best-phase
  // against mean-phase was tried first and white noise scored 0.42 on it —
  // the comb always finds SOME phase that catches noise peaks. Against the
  // envelope's own mean, noise sits near 1× and a beat several times over.
  let envSum = 0;
  for (let f = 0; f < env.length; f += 1) envSum += env[f];
  const envMean = envSum / env.length || 1e-9;

  let best: { period: number; phase: number; ratio: number } | null = null;
  let bestScore = -1;
  for (const candidate of candidates) {
    const fit = refinePeriod(env, candidate);
    const ratio = fit.score / envMean;
    const score = ratio * tempoPrior((frameRate * 60) / fit.period);
    if (score > bestScore) {
      bestScore = score;
      best = { period: fit.period, phase: fit.phase, ratio };
    }
  }
  if (!best) return noPulse();
  const { period, phase, ratio } = best;
  const confidence = Math.max(0, Math.min(1, (ratio - 1.5) / 4.5));
  if (confidence < MIN_CONFIDENCE) return { ...noPulse(), confidence };

  const settled = settleGrid(
    fineOnsets(energies.fineLow, energies.fineFull),
    sampleRate / FINE,
    period / frameRate,
    phase / frameRate,
    durationS,
  );
  const { beatS } = settled;
  const beatPhaseS =
    settled.phaseS - Math.floor(settled.phaseS / beatS) * beatS;

  // WHICH BEAT OF FOUR IS THE ONE: the beat where the kick band rises most is
  // the downbeat in nearly all dance music. Crude, and good enough to put
  // section changes on bar lines.
  const lowOnset = new Float32Array(frames);
  for (let f = 1; f < frames; f += 1) {
    // LINEAR, not log: every kick rises out of near-silence, so in log terms
    // they all rise alike and the accented one cannot win (measured: the bar
    // landed three beats late). The linear rise keeps the accent.
    lowOnset[f] = Math.max(0, low[f] - low[f - 1]);
  }
  let downbeat = 0;
  let downbeatScore = -1;
  for (let b = 0; b < 4; b += 1) {
    const s = combScore(
      lowOnset,
      beatS * 4 * frameRate,
      (beatPhaseS + b * beatS) * frameRate,
    );
    if (s > downbeatScore) {
      downbeatScore = s;
      downbeat = b;
    }
  }

  const barS = beatS * 4;
  let firstBarS = beatPhaseS + downbeat * beatS;
  firstBarS -= Math.floor(firstBarS / barS) * barS;

  const starts: number[] = [];
  for (let s = firstBarS; s < durationS; s += barS) starts.push(s);

  return {
    version: 3,
    durationS,
    bpm: Math.round((60 / beatS) * 100) / 100,
    beatS,
    firstBarS,
    confidence: Math.round(confidence * 1000) / 1000,
    ...blockReadings(energies, frameRate, starts, barS),
    sure: starts.map(start => (settled.sureAt(start + barS / 2) ? 1 : 0)),
    blockS: barS,
  };
}
