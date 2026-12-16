// ---------------------------------------------------------------------------
// The NUMBERS that define this app's sound, with no native import behind them.
//
// They lived in `audioEngine.ts` until 2026-09-17, which meant reaching for any
// of them dragged in `react-native-audio-api` and, through it, React Native —
// so `test/unit/shapeHeadroom.test.ts` could not import a single one and had to
// restate them. A test that restates the values it is checking is a test that
// passes while the app drifts away from it.
//
// Nothing here touches a node or a context: it is arithmetic the graph applies,
// which is exactly what makes it testable. `audioEngine.ts` owns the wiring.
// ---------------------------------------------------------------------------

export type EqBand = {
  hz: number;
  label: string;
  type: 'lowshelf' | 'peaking' | 'highshelf';
  q?: number;
};

// A musical 5-band graphic EQ: shelves at the extremes, peaks in between.
// The shelves declare no `q` ON PURPOSE — the native filter's shelf
// coefficients take no Q at all (slope is hardcoded S = 1), so one would be
// silently ignored. See `eqResponse.ts`.
export const EQ_BANDS: EqBand[] = [
  { hz: 80, label: '80', type: 'lowshelf' },
  { hz: 250, label: '250', type: 'peaking', q: 1 },
  { hz: 1000, label: '1k', type: 'peaking', q: 1 },
  { hz: 4000, label: '4k', type: 'peaking', q: 1 },
  { hz: 12000, label: '12k', type: 'highshelf' },
];

export const EQ_MIN_DB = -12;
export const EQ_MAX_DB = 12;

// ---------------------------------------------------------------------------
// Curated starting points. Gains are per-band dB in `EQ_BANDS` order
// (80 · 250 · 1k · 4k · 12k). `i18nKey` names the preset in the UI.
//
// THESE ARE LOUDNESS-MATCHED, AND THAT IS WHY THEY CUT AS WELL AS BOOST.
// The old set was boost-only — `bass` was [9, 5, 0, 0, 1] — which did two bad
// things at once. It clipped every modern master (measured: +7.56 dBFS on a
// limited master, and `treble` hit +8.24), and because a louder preset simply
// reads as a better one, comparing presets compared their volume rather than
// their tone: 3.38 LU apart, K-weighted over pink noise.
//
// Every curve here is a TILT around unity instead — the characteristic end goes
// up, the far end comes down — so it says the same thing tonally while asking
// for far less headroom. Measured with the same K-weighting, the five shaped
// presets now sit within 0.86 LU of each other, under the ~1 LU nobody can
// hear, and none of them clips.
//
// Two things NOT to re-derive when editing these:
//
//   · GAINS MUST BE WHOLE dB. The sliders step by 1 and `matchPreset` compares
//     for exact equality, so a fractional gain would be a preset the chip can
//     never show as selected.
//   · A LOW SHELF IS THE EXPENSIVE ONE. It costs its full boost in headroom and
//     buys almost no loudness back, because K-weighting discounts everything
//     under ~100 Hz. That is the whole reason `bass` is +3 and not +9 — the
//     tilt does the work, not the number.
// ---------------------------------------------------------------------------
export const EQ_PRESETS: { i18nKey: string; gains: number[] }[] = [
  { i18nKey: 'flat', gains: [0, 0, 0, 0, 0] },
  { i18nKey: 'bass', gains: [3, 2, 0, -1, -2] },
  { i18nKey: 'vocal', gains: [-4, -2, 2, 3, -2] },
  { i18nKey: 'treble', gains: [-2, -2, 0, 1, 4] },
  { i18nKey: 'warm', gains: [2, 2, -1, -3, -5] },
  { i18nKey: 'bright', gains: [-3, -2, 2, 4, 2] },
];

// ---------------------------------------------------------------------------
// EFFECT LEVELS — Next Room and Echo grade by intensity (Juan, 2026-09-25).
//
// Both were on/off switches; each is now OFF plus three named steps. The steps
// are DISCRETE ON PURPOSE, not a continuous slider: every step is a measured
// PAIR — the effect's amount and the headroom trim that amount needs — and the
// trim cannot be interpolated. It comes from sample-peak modelling of real
// signals (phase rotation changes crest factor, see the trim notes below), so
// a continuous amount would need a continuous trim law nobody has measured.
// The EQ sliders have `headroomTrimDb` computing that law from the curve;
// these effects have three verified points instead, and the honest control is
// the one that only offers verified points.
// ---------------------------------------------------------------------------
export type EffectLevel = 'off' | 'low' | 'medium' | 'high';
export type ActiveEffectLevel = Exclude<EffectLevel, 'off'>;
export const EFFECT_LEVELS: readonly EffectLevel[] = [
  'off',
  'low',
  'medium',
  'high',
];

// ---------------------------------------------------------------------------
// NEXT ROOM — the sound arriving through a wall.
//
// It is one effect standing for two things people actually describe: the party
// you are hearing from the hallway, and the music playing while you are in the
// bath. Both are the SAME physics, which is why the control names the space
// rather than the occasion.
//
// A WALL IS A TILT, NOT A CUTOFF — and reading it as a cutoff cost three
// releases. Partitions obey the mass law, so transmission loss climbs with
// frequency at roughly 6 dB PER OCTAVE and then flattens out: a real partition
// leaks around door gaps, through the floor and along the studs, so the top end
// arrives QUIETLY rather than not at all. A cascade of low-passes says the
// opposite — it has no floor, and it falls at 12 dB/oct, twice the slope the
// physics asks for.
//
// THE CUTOFF WAS WALKED UP THREE TIMES AND GOT WORSE AT THE END, which is the
// evidence that the model was wrong rather than the number. Measured through
// two cascaded Q 0.707 stages at 48 kHz:
//
//        cutoff    1 kHz    2 kHz    3 kHz    4 kHz   12 kHz   verdict
//         800      -10.7    -32.2    -46.4    -56.7   -102.4   "TOO FAR FROM
//                                                               WHERE I AM"
//        1400       -2.0    -14.3    -27.2    -37.3    -82.9   "a little too
//                                                               far still"
//        2200       -0.4     -4.5    -13.1    -22.1    -67.1   "sounds worse"
//
// Every step bought consonants by giving up the illusion, because a single
// cutoff has to carry BOTH and they pull opposite ways. 2200 is where that
// finally shows: it leaves everything under 1.5 kHz untouched and removes
// everything over 4 kHz, which is a TELEPHONE — full presence band, no air —
// and a telephone does not read as distance, it reads as damage. Juan heard it
// as the effect getting worse after being made louder, and it was.
//
// SO THE WALL IS THREE HIGH-SHELF CUTS, stacked an octave and a half apart. Each
// shelf is 6 dB/oct through its transition and flat after it, so three of them
// give a long, even 6 dB/oct tilt that ENDS on a floor instead of a cliff:
//
//        60      125      250      500       1k       2k       3k       4k
//       -0.0     -0.1     -0.8     -5.7    -12.3    -19.8    -24.0    -27.2
//        6k       8k      12k      16k
//      -31.1    -32.4    -32.9    -33.0
//
// Read it against 1400 Hz, the version Juan called a heavy wall: the tilt is
// SIX dB darker at 1 kHz (-12.3 against -2.0) and FIFTY dB brighter at 12 kHz
// (-32.9 against -82.9). Both at once is the thing a cutoff cannot do — the
// midrange goes away, which is what says "not in this room", while a quiet
// residue of the top end survives, which is what says "and the door is open".
// It is also the first version where the bass genuinely passes at unity while
// the vocal is gone; under the low-passes the two moved together.
//
// THE THREE GAINS ARE ONE NUMBER. The depth (`NEXT_ROOM_LEVELS`) is the
// distance control and the shelf frequencies are the wall's character — change
// the depth to move the listener, not the frequencies. Two shelves leave the
// floor too high to read as a wall; four is a 24 dB/oct tilt, which is a
// cutoff again wearing a different shape.
//
// THERE IS NO REVERB, AND THAT IS A CONSTRAINT AS MUCH AS A TASTE. A convolved
// room was built first and is gone for two reasons that happen to agree. The
// taste one: on device it read as "a heavy concert" — reverb is the cue that
// says LARGE, and a flat is not large. The hard one is in `patches/`' own
// territory — see the fan-out note on `buildGraph` — react-native-audio-api
// 0.13.2 cannot fan a node out to two consumers, and a wet/dry reverb mix is
// nothing but a fan-out. Baking the dry path into the impulse response would
// dodge that, and is the door left open if room-ness is ever wanted back. It is
// a SMALLER door now than it was: reverb was the missing distance cue the cutoff
// kept being pushed to compensate for, and the tilt supplies distance directly.
export const NEXT_ROOM_SHELF_HZ = [500, 1500, 4000];

/**
 * How far away the room is, as the cut EACH shelf applies — the only knob, now
 * with three positions. -11 was the single shipped depth and stays the middle
 * one: a door ajar down the hall. Deeper reads as a heavier partition (-14
 * puts 1 kHz at -15.6 and the floor at -42); shallower reads as the same room
 * with something in the way (-8 puts 1 kHz at -9.0 and the floor at -24).
 *
 * EACH DEPTH CARRIES ITS OWN TRIM, measured, not scaled — see the trim note
 * below for why a cut-only filter still needs one. Re-measured 2026-09-25
 * through the same offline DF1 model the headroom test uses, worst case on the
 * flat curve (where the wall's overshoot is unmasked): at trim 0 the three
 * depths overshoot +0.57 / +0.64 / +0.69 dB, and the trims land them at
 * -0.18 / -0.36 / -0.56. A deeper wall rotates more phase, so the trim grows
 * with the depth — which is exactly why it is a table and not one constant.
 */
export const NEXT_ROOM_LEVELS: Record<
  ActiveEffectLevel,
  { depthDb: number; trimDb: number }
> = {
  low: { depthDb: -8, trimDb: -0.75 },
  medium: { depthDb: -11, trimDb: -1.0 },
  high: { depthDb: -14, trimDb: -1.25 },
};

// OFF IS AN EXACT BYPASS, AND WITH SHELVES THAT IS FREE.
//
// The wall stands in the chain whether or not Next Room is on, because the graph
// must stay serial (see `buildGraph`). So "off" has to be a filter that does
// NOTHING — and an RBJ shelf at 0 dB gain is precisely that: at A = 1 its
// numerator equals its denominator, so H(z) = 1. Verified rather than assumed,
// in `test/unit/shapeHeadroom.test.ts`: b0 is exactly 1, b1 === a1 and
// b2 === a2. Bit-identical, which is the promise the flat EQ curve makes and the
// one the wall has to keep too.
//
// THE WHOLE SWEEP APPARATUS IS GONE WITH IT, and that is the largest thing this
// change bought. A low-pass has no identity setting, so "off" used to be a
// DIFFERENT FILTER TYPE, reached by sweeping the cutoff to a parking spot near
// Nyquist and flipping the type there on a deferred, generation-guarded timer.
// Three defects came out of that arrangement, each invisible to a magnitude
// plot:
//
//  · Parked at `sampleRate / 2` the low-pass measured -0.00 dB everywhere and
//    had a DOUBLE POLE ON THE UNIT CIRCLE (radius 1.000000) — marginally
//    stable, so it rang on any discontinuity instead of settling. Juan heard
//    exactly that whenever another app made a sound: "interference… rocky for
//    half a second".
//  · Parked lower it is stable but still ROTATES PHASE, which raises the sample
//    peak of already-limited material: 0.87 dB at 0.48 × sample rate, measured
//    on hard-clipped pink noise, in the DEFAULT state where the app is supposed
//    to be bit-transparent. The two wants pull against each other — 0.499 gets
//    the overshoot to 0.175 dB but the pole radius back to 0.9956 — so there
//    was no parking spot that was both.
//  · The type flip itself had to be deferred to the end of the sweep and
//    guarded by a generation token, because flipping early jumps the sound from
//    muffled to open in one sample.
//
// A shelf needs none of it: ON and OFF are the same filter at two gains, so the
// transition is a GAIN RAMP with nothing to schedule, nothing to flip and no
// state to keep. **MEASURE THE POLES, NOT ONLY THE RESPONSE** is what the old
// arrangement taught, and the test still asserts them — the three shelves sit at
// 0.9668 / 0.9037 / 0.7615, and the 0 dB identity at 0.9548.

// THE WALL NEEDS ITS OWN TRIM, AND "A FILTER THAT ONLY CUTS CANNOT CLIP" IS THE
// REASON IT ONCE SHIPPED WITHOUT ONE (Juan, on device, 2026-09-17: "sounds rocky
// or like the sound is low quality… more noticeable when device sound is high
// enough").
//
// That reasoning confuses two different quantities, and this file already had
// the correction written down one section up: a cut never exceeds 0 dB in
// MAGNITUDE, but filtering rotates phase, which changes the crest factor, so the
// SAMPLE PEAK can land above the input's. `headroomTrimDb`'s own notes say it
// outright — a curve that only CUT still raised sample peak by 0.32 dB.
//
// Re-measured for the tilt through the same offline DF1 model the test uses,
// across every preset curve × echo level, signals normalised to a modern
// master's 0 dBFS. Worst case at each trim, on `flat` (the curve that takes no
// trim of its own, so the wall's overshoot is unmasked), at the middle depth:
//
//   trim     pink     bass    square
//    0.0    -0.75    +0.63     +0.64   CLIPS
//   -0.5    -1.25    +0.13     +0.14   CLIPS
//   -1.0    -1.75    -0.37     -0.36   clear
//
// -1.0 dB at -11, which is 0.5 dB LESS than the low-passes needed. A gentler
// slope rotates less phase, so the tilt is half a dB louder than the thing it
// replaced as well as being brighter — worth stating plainly, because "too low
// volume" is what pushed the cutoff up in the first place and neither move was
// the answer to it. The trims for the other two depths live in
// `NEXT_ROOM_LEVELS` with their own measurements.
//
// Nothing is ever ADDED here: the effect is quieter than the dry sound by the
// energy the wall removed, which is the honest amount — make-up would put the
// bass, which passes at UNITY, straight over full scale.

// The transition. A door swinging rather than a switch being thrown — and with
// the shelves it is a straight ramp of the DEPTH, which is already the
// logarithmic domain, so an even-sounding move needs no curve of its own. (The
// low-pass version had to ramp FREQUENCY exponentially for the same reason, and
// then flip a filter type at the end of it.)
export const NEXT_ROOM_SWEEP_SECONDS = 0.2;

// ---------------------------------------------------------------------------
// ECHO — repeats, as an impulse response rather than a delay line.
//
// AN ECHO IS A FAN-OUT, AND THIS LIBRARY CANNOT FAN OUT (see `buildGraph`): the
// textbook build is a dry path beside a `DelayNode` with its output fed back
// into its own input, which is two branches and a loop. So the repeats are
// baked into a CONVOLVER's impulse response instead — a spike at 0 for the dry
// signal, then decaying spikes at the repeat interval. Convolving with that is
// identical to summing delayed copies, and it is ONE node with one input and
// one output, which is the only shape that works here.
//
// THE SPACING IS ONE SETTING, NOT AN AMOUNT (Juan, on device, 2026-09-17). It
// shipped as a picker of three SPACINGS — 0.14 / 0.26 / 0.45 s — and the two
// longer ones were rejected on the only test that counts: "I can't hear the
// lyrics because of the repetition… kinda like the sound is bugged". So the
// spacing is fixed. The LEVELS that came later (2026-09-25, below) grade the
// DEPTH — how loud the repeats are — which is a different axis: every level
// keeps the one surviving spacing, so none of them can reintroduce the
// off-grid rhythm the spacing picker died of.
//
// AND THE SURVIVING SPACING WAS STILL TOO LONG, for a reason that only shows up
// on the right material: "when there are a lot of percussions the rhythm messes
// up… when it's pure voices this doesn't happen" (2026-09-20). A FIXED delay has
// no relationship to a song's tempo — 140 ms is 0.89 of a sixteenth note at
// 95 BPM — so on reggaeton every repeat landed just off the grid and argued with
// the groove. Voices have no grid to argue with, which is why they were fine.
//
// There are exactly two delays that do not do this: one locked to the tempo,
// which needs beat detection this app has no reason to carry, and one BELOW THE
// FUSION THRESHOLD. Under roughly 35 ms the ear stops hearing a repeat as a
// separate event and merges it with the source (the precedence effect), so it
// can never form a second rhythm no matter what the music is doing.
//
// 28 ms is inside that window, and the honest cost is in the name: it no longer
// reads as a distinct repeat but as THICKENING — the sound arriving twice too
// close together to count. That is the only echo that survives percussion
// without a tempo to hold on to.
export const ECHO_DELAY_SECONDS = 0.028;

/**
 * THE LEVEL IS THE FEEDBACK — how much quieter each repeat is than the one
 * before it — AND EVERY FEEDBACK CARRIES ITS OWN TRIM, because the repeats
 * genuinely ADD (see the trim note below): more feedback is more taps landing
 * on the dry signal, so the overshoot grows with the level and the trim has to
 * follow it. Modelled 2026-09-25 on signals normalised to a modern master's
 * 0 dBFS, worst case across pink / limited bass / square:
 *
 *   feedback   overshoot at trim 0   trim    residual
 *     0.30           +2.86           -3.0     -0.14
 *     0.40           +4.20           -4.5     -0.30
 *     0.45           +5.01           -5.5     -0.49
 *
 * 0.4 was the single shipped feedback (raised from 0.3 on Juan's ask for more
 * echo, 2026-09-24) and stays the middle level; 0.3 is the earlier shipped
 * value, back as Low; 0.45 is High — the value the 2026-09-24 note priced at
 * "where 'more' stops being worth the level", now a choice rather than a
 * ceiling. NOTE the -5.5: that note's model put 0.45 at -5.0, and the current
 * model measures +0.01 dB of clip there on limited bass, so High pays the
 * extra half dB. The trim IS the cost of the echo — a louder tail is a
 * quieter overall sound, and that is the honest trade.
 */
export const ECHO_LEVELS: Record<
  ActiveEffectLevel,
  { feedback: number; trimDb: number }
> = {
  low: { feedback: 0.3, trimDb: -3.0 },
  medium: { feedback: 0.4, trimDb: -4.5 },
  high: { feedback: 0.45, trimDb: -5.5 },
};

/** Stop emitting repeats once they fall below this — ~3 audible ones at 0.4. */
export const ECHO_TAIL_FLOOR = 0.03;

// THE TRIMS ABOVE EXIST BECAUSE OF THE SAME PHASE-AND-CREST TRAP THE WALL FELL
// INTO, and here it is much larger because the repeats genuinely ADD: on
// sustained bass a tap lands on top of the dry signal rather than beside it.
// An untrimmed echo overshot by up to +5 dB — which would clip exactly the way
// Next Room did before its own trim (Juan, 2026-09-17: "rocky… more noticeable
// when device sound is high enough"). Each trim is the TIGHTEST safe value for
// its feedback, not a round one — at 0.4, -4.0 dB still clips at +0.20 — and
// each holds alone AND stacked with Next Room at any depth, which the headroom
// test sweeps.

// Echo's own fade, and the gap before the convolver is connected or
// disconnected under it. The rewire is NOT instantaneous — `AudioNode::connect`
// queues the change for the graph manager to apply on its own schedule — so the
// gap is generous rather than tight: a rewire that lands after the gain has
// come back is the click this mute exists to prevent.
export const ECHO_FADE_SECONDS = 0.08;
export const ECHO_REWIRE_GAP_MS = 120;

// ---------------------------------------------------------------------------
// ECHO AND REVERB SHARE ONE IMPULSE RESPONSE — "the space".
//
// Both are a sound arriving again later, and both have to be a CONVOLVER
// whose impulse carries the dry path, because this library cannot fan a node
// out (see `buildGraph`). Two convolvers in series would block the render
// thread twice per quantum (`threadPool_->wait()` — see `applySpace`), so the
// two are folded into ONE response instead: the echo's taps, each one a copy
// of the reverb's response. Convolving with that is exactly echo-then-reverb
// in series, at the cost of one node. With reverb off it is bit-for-bit the
// echo impulse that shipped; with echo off it is the reverb's alone.
// ---------------------------------------------------------------------------

/** The echo's taps — a unit spike, then decaying repeats down to the floor. */
export const echoTaps = (
  sampleRate: number,
  feedback: number,
): { offset: number; gain: number }[] => {
  const taps: { offset: number; gain: number }[] = [{ offset: 0, gain: 1 }];
  let gain = feedback;
  let n = 1;
  while (gain > ECHO_TAIL_FLOOR) {
    taps.push({
      offset: Math.round(ECHO_DELAY_SECONDS * n * sampleRate),
      gain,
    });
    gain *= feedback;
    n += 1;
  }
  return taps;
};

// ---------------------------------------------------------------------------
// REVERB — the room the "slowed + reverb" edits are made in (Juan, 2026-12-14).
//
// Next Room's notes record that a convolved room was built once and read as
// "a heavy concert", because reverb is the cue that says LARGE. For Next Room
// that was the wrong answer; for a slowed edit it is the whole point — the
// genre IS a big, washed, late-night hall. So this is a deliberately large,
// soft space, and the levels grade how much of it you hear.
//
// It is SYNTHESISED, not recorded: decaying noise, one per channel so the
// tail is wide (a room's tail is many arrivals, not one — the opposite of the
// echo, which repeats the same sound in both ears). Three things shape it,
// each for a reason a plain exponential noise burst gets wrong:
//
//   · PRE-DELAY (20 ms) — the gap before the room answers. Without it the
//     tail smears straight into the attack and the words go soft.
//   · DAMPING — the high end dies faster than the body, as it does in any
//     real hall (air and surfaces absorb the top first). A one-pole low-pass
//     whose cutoff walks from 9 kHz down to 2 kHz across the tail. A bright
//     tail that rings as long as the body reads as metallic.
//   · LOW CUT (160 Hz) — the tail carries no sub bass. Reverberant bass is
//     mud, and it is also where the overshoot would come from: a sustained
//     kick summed with its own tail is the worst case for sample peak.
//
// THE NOISE IS SEEDED, so the room is the same room every time — and the same
// room the headroom test measures.
// ---------------------------------------------------------------------------

export const REVERB_PREDELAY_SECONDS = 0.02;
export const REVERB_DAMP_START_HZ = 9000;
export const REVERB_DAMP_END_HZ = 2000;
export const REVERB_LOW_CUT_HZ = 200;
/** The tail stops at -48 dB — 0.8 of the RT60 — where nobody hears it end. */
export const REVERB_TAIL_FRACTION = 0.8;
const REVERB_ATTACK_SECONDS = 0.008;

/**
 * Each level is a ROOM SIZE (`rt60S`, the time to fall 60 dB), how much of it
 * you hear (`wet`, the tail's energy relative to the dry sound's) and the
 * headroom trim that pair needs. The trims are MEASURED by
 * `test/unit/spaceHeadroom.test.ts` on broadband material normalised to
 * 0 dBFS — pink, and the dense bass-boosted versions of it — and stack with
 * Echo's (`spaceTrimDb`). Each is within half a dB of where it starts to clip.
 *
 * A HELD TONE IS THE LIMITER'S, NOT THE TRIM'S. A long random tail's spectrum
 * has narrow peaks several dB above its average, so a steady chord or bass
 * note that lands on one rings up far past what broadband material does
 * (+9 dB untrimmed on a held pad, measured). Trimming for that would make
 * every reverb ~5 dB quieter for a sound that holds one chord for seconds, so
 * whenever reverb is on the soft clipper below (`softClipCurve`) follows the
 * convolver and rounds that residual off under full scale. The test holds the
 * tones to a stated 5 dB residual going in.
 */
export const REVERB_LEVELS: Record<
  ActiveEffectLevel,
  { rt60S: number; wet: number; trimDb: number }
> = {
  low: { rt60S: 1.6, wet: 0.45, trimDb: -3.5 },
  medium: { rt60S: 2.4, wet: 0.65, trimDb: -4.5 },
  high: { rt60S: 3.2, wet: 0.85, trimDb: -5.5 },
};

/** A small seeded generator — deterministic noise, so the room never moves. */
const seededNoise = (seed: number) => {
  let state = seed >>> 0 || 1;
  return () => {
    // xorshift32
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return (state / 0xffffffff) * 2 - 1;
  };
};

/** How often the damping moves, in samples: under a millisecond. */
const REVERB_DAMP_STEP = 32;

/**
 * One channel of the reverb's tail, energy-normalised to `wet`².
 *
 * THE INNER LOOP CALLS NO MATH FUNCTION. It runs ~125,000 times a channel on
 * the JS thread, in the middle of the level change's own animation, and with
 * two `pow`s and an `exp` in it the scope dropped frames (Juan, 2026-12-15:
 * "laggy"). The envelope is a running product and the damping moves every 32
 * samples instead.
 */
const synthesiseTail = (
  sampleRate: number,
  level: ActiveEffectLevel,
  channel: number,
): Float32Array => {
  const { rt60S, wet } = REVERB_LEVELS[level];
  const length = Math.round(rt60S * REVERB_TAIL_FRACTION * sampleRate);
  const tail = new Float32Array(length);
  const noise = seededNoise(0x5eed + channel * 0x9e37);
  const attack = REVERB_ATTACK_SECONDS * sampleRate;
  const hpA = 1 / (1 + (2 * Math.PI * REVERB_LOW_CUT_HZ) / sampleRate);
  const dampRatio = REVERB_DAMP_END_HZ / REVERB_DAMP_START_HZ;
  const decay = Math.pow(10, -3 / rt60S / sampleRate);

  let lp = 0;
  let hp = 0;
  let prev = 0;
  let hp2 = 0;
  let prev2 = 0;
  let energy = 0;
  let lpA = 0;
  let fall = 1;
  for (let i = 0; i < length; i += 1) {
    if (i % REVERB_DAMP_STEP === 0) {
      const cutoff = REVERB_DAMP_START_HZ * Math.pow(dampRatio, i / length);
      lpA = 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate);
    }
    lp += lpA * (noise() - lp);
    // Two one-pole high-passes: 12 dB/oct under the cut, so a held bass
    // note does not build up in the tail.
    hp = hpA * (hp + lp - prev);
    prev = lp;
    hp2 = hpA * (hp2 + hp - prev2);
    prev2 = hp;
    const sample = hp2 * fall * (i < attack ? i / attack : 1);
    fall *= decay;
    tail[i] = sample;
    energy += sample * sample;
  }
  const scale = energy > 0 ? wet / Math.sqrt(energy) : 0;
  for (let i = 0; i < length; i += 1) tail[i] *= scale;
  return tail;
};

const tails = new Map<string, Float32Array>();

/** The tail, made once per level and channel: the noise is seeded. */
export const reverbTail = (
  sampleRate: number,
  level: ActiveEffectLevel,
  channel: number,
): Float32Array => {
  const key = `${sampleRate}:${level}:${channel}`;
  const made = tails.get(key);
  if (made) return made;
  const tail = synthesiseTail(sampleRate, level, channel);
  tails.set(key, tail);
  return tail;
};

/**
 * Make every room ahead of time, a channel at a time with the thread let go
 * between them, so the first Reverb somebody picks is already made. Returns
 * its own cancel.
 */
export const warmReverb = (sampleRate: number): (() => void) => {
  const jobs = (['medium', 'low', 'high'] as const).flatMap(level =>
    [0, 1].map(channel => ({ level, channel })),
  );
  let timer: ReturnType<typeof setTimeout>;
  const next = () => {
    const job = jobs.shift();
    if (!job) return;
    reverbTail(sampleRate, job.level, job.channel);
    timer = setTimeout(next, 60);
  };
  timer = setTimeout(next, 0);
  return () => clearTimeout(timer);
};

/**
 * The space's impulse response, one array per channel — or `null` when both
 * effects are off, which means NO convolver in the graph at all (see
 * `applySpace` for why off is absence, not a neutral node).
 *
 * `normalize` MUST be off on the convolver that takes it: the W3C scaling
 * divides the response by its own RMS, which would pull the dry spike off
 * unity and make the effect quieter the longer its tail.
 */
export const spaceImpulse = (
  sampleRate: number,
  echo: EffectLevel,
  reverb: EffectLevel,
): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] | null => {
  if (echo === 'off' && reverb === 'off') return null;
  const taps =
    echo === 'off'
      ? [{ offset: 0, gain: 1 }]
      : echoTaps(sampleRate, ECHO_LEVELS[echo].feedback);
  const predelay = Math.round(REVERB_PREDELAY_SECONDS * sampleRate);

  const channels = [0, 1].map(channel => {
    // The response one tap carries: the dry spike, plus the room behind it.
    const tail =
      reverb === 'off' ? null : reverbTail(sampleRate, reverb, channel);
    const baseLength = tail ? predelay + tail.length : 1;
    const out = new Float32Array(taps[taps.length - 1].offset + baseLength);
    if (!tail) {
      for (const tap of taps) out[tap.offset] += tap.gain;
      return out;
    }
    out[0] = 1;
    out.set(tail, predelay);
    if (taps.length > 1) {
      // Every repeat carries the whole room. Fed back on itself that is ONE
      // pass over the response, where a copy per repeat was one pass each.
      const { offset, gain } = taps[1];
      for (let i = offset; i < out.length; i += 1)
        out[i] += out[i - offset] * gain;
    }
    return out;
  });
  return [channels[0], channels[1]];
};

/** The space's headroom — each effect's measured trim, stacked. */
export const spaceTrimDb = (echo: EffectLevel, reverb: EffectLevel): number =>
  (echo === 'off' ? 0 : ECHO_LEVELS[echo].trimDb) +
  (reverb === 'off' ? 0 : REVERB_LEVELS[reverb].trimDb);

// ---------------------------------------------------------------------------
// BASS BOOST — the "bass boosted" edit, made LOUD without clipping (2026-12-14).
//
// The EQ's own bass is +3 dB on purpose: a low shelf costs its full boost in
// headroom, and the automatic trim takes that back off the whole sound, so a
// big boost through the EQ only makes everything QUIETER with a little more
// bass. A bass-boosted edit is the opposite — loud, heavy, pushed. That needs
// the thing `eqResponse`'s notes name as the missing piece: "There is no
// compressor, but there IS a `createWaveShaper` … Build the waveshaper before
// raising the margin."
//
// So the stage is a LOW SHELF and a SOFT CLIPPER:
//
//   bands → shelf(+boost @ 100 Hz) → drive(1/D) → shaper(softClip(D·x)) → wall
//
// The drive and the curve undo each other below the knee — 1/D in, ×D in the
// curve — so anything quieter than the knee passes at UNITY, and the boosted
// peaks above it are rounded off smoothly to a ceiling under full scale. That
// is a peak limiter with a soft knee: the sound gets heavier and louder, and
// the output can never exceed `SOFT_CLIP_CEILING`, whatever the boost.
//
// ONE CURVE FOR EVERY LEVEL, AND THAT IS A CONSTRAINT. The library's
// `WaveShaperNode` lets a curve be set ONCE per node (`InvalidStateError`
// after that), so a curve per level would mean a new node per level change.
// The curve is built for the largest boost instead (`LIMITER_DOMAIN_DB`, 12 dB of
// domain), and the levels move only the shelf — a gain ramp, no rewire. The
// shaper node itself exists only while the boost is on, exactly like the
// echo's convolver: off is ABSENCE, which is the bit-exact bypass.
// ---------------------------------------------------------------------------

export const BASS_BOOST_HZ = 100;
/**
 * How far above full scale the limiter's domain reaches — the top boost. The
 * same curve also follows the convolver whenever reverb is on (see
 * `REVERB_LEVELS`), which is why it is a limiter's name and not the bass's.
 */
export const LIMITER_DOMAIN_DB = 12;
/** Under the knee the curve is the identity; above it, a tanh to the ceiling. */
export const SOFT_CLIP_KNEE = 0.7;
/** Never full scale: the ceiling leaves room for the stages after it. */
export const SOFT_CLIP_CEILING = 0.98;
export const SOFT_CLIP_CURVE_SIZE = 4097;

/**
 * THE BOOST TAKES ITS OWN HEADROOM (2026-12-14). It used to hand the full
 * shelf to the limiter: +12 dB of bass on a master that already peaks near
 * full scale sits above the 0.7 knee most of the time, so High was a
 * saturator running constantly rather than a limiter catching peaks — part of
 * the "rocky" sound Juan heard under heavy shaping. `trimDb` lowers the whole
 * stage by 60 % of its boost, so the bottom still rises by the full amount
 * against everything else while the limiter only rounds what pokes through
 * (`test/unit/spaceHeadroom.test.ts` measures how much it touches).
 */
export const BASS_BOOST_LEVELS: Record<
  ActiveEffectLevel,
  { boostDb: number; trimDb: number }
> = {
  low: { boostDb: 6, trimDb: -3.6 },
  medium: { boostDb: 9, trimDb: -5.4 },
  high: { boostDb: 12, trimDb: -7.2 },
};

/** The bass stage's drive while on: the limiter's 1/D and the boost's trim. */
export const bassDriveGain = (level: ActiveEffectLevel): number =>
  limiterDriveGain() * Math.pow(10, BASS_BOOST_LEVELS[level].trimDb / 20);

/** The limiter's transfer function on a real level (1 = full scale). */
export const softClip = (u: number): number => {
  const magnitude = Math.abs(u);
  if (magnitude <= SOFT_CLIP_KNEE) return u;
  const room = SOFT_CLIP_CEILING - SOFT_CLIP_KNEE;
  const shaped =
    SOFT_CLIP_KNEE + room * Math.tanh((magnitude - SOFT_CLIP_KNEE) / room);
  return Math.sign(u) * shaped;
};

/** The drive in front of the limiter's curve, linear — 1/D. */
export const limiterDriveGain = (): number =>
  Math.pow(10, -LIMITER_DOMAIN_DB / 20);

/**
 * The shaper's curve: input x ∈ [-1, 1] stands for a real level of D·x, so
 * after the 1/D drive a signal below the knee comes out exactly as it went in.
 */
export const softClipCurve = (): Float32Array<ArrayBuffer> => {
  const drive = Math.pow(10, LIMITER_DOMAIN_DB / 20);
  const curve = new Float32Array(SOFT_CLIP_CURVE_SIZE);
  for (let i = 0; i < SOFT_CLIP_CURVE_SIZE; i += 1) {
    const x = (2 * i) / (SOFT_CLIP_CURVE_SIZE - 1) - 1;
    curve[i] = softClip(drive * x);
  }
  return curve;
};

/** The bass stage's mute-rewire-unmute, the same shape as the space's. */
export const BASS_FADE_SECONDS = 0.04;
export const BASS_REWIRE_GAP_MS = 120;

// ---------------------------------------------------------------------------
// 8D AUDIO — the sound circling the listener's head (2026-12-14). One of the
// edits people know by name, and the one popular edit this graph could not do
// before: it is panning, not filtering, so it needs the library's
// `StereoPannerNode` with a sine oscillator driving its `pan` parameter.
//
// THE PANNER TAKES A MONO DOWNMIX, ALWAYS. Its stereo path (0.13.2,
// `StereoPannerNode::processNode`) folds the far channel into the near one at
// full weight — at a hard pan the near ear gets L + R, which for a near-mono
// master is +6 dB over full scale. Its mono path is equal-power (cos/sin of
// the angle) and can never exceed its input. So a 1-channel 'explicit' gain
// downmixes first ((L + R) / 2, the speaker rule), and the panner spreads
// that. The cost is the stereo image — which 8D replaces with its own anyway
// — and about 3 dB of overall level (equal power: each ear at -3 dB in the
// centre, full at its side). No make-up is applied: at a hard pan one ear
// already carries the whole downmix, so any gain over unity clips there.
//
// THE LEVELS GRADE SPEED AND WIDTH TOGETHER: Low drifts slowly and stays near
// the middle, High circles faster and reaches each ear completely. Periods
// are what the genre uses — a lap every 5 to 12 seconds.
// ---------------------------------------------------------------------------

export const EIGHT_D_LEVELS: Record<
  ActiveEffectLevel,
  { periodSeconds: number; depth: number }
> = {
  low: { periodSeconds: 12, depth: 0.6 },
  medium: { periodSeconds: 8, depth: 0.85 },
  high: { periodSeconds: 5, depth: 1 },
};

/** The mute either side of 8D's rewire, and the gap the rewire lands in. */
export const EIGHT_D_FADE_SECONDS = 0.06;
export const EIGHT_D_REWIRE_GAP_MS = 120;
/** How long a change of width takes — a slide, never a jump of position. */
export const EIGHT_D_DEPTH_RAMP_SECONDS = 0.4;
