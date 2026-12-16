import {
  AudioContext,
  AudioManager,
  type AnalyserNode,
  type AudioNode,
  type AudioParam,
  type AudioTagHandle,
  type BiquadFilterNode,
  type ConvolverNode,
  GainNode,
  type OscillatorNode,
  type StereoPannerNode,
  type WaveShaperNode,
} from 'react-native-audio-api';

import { headroomTrimDb } from './eqResponse';
import {
  BASS_BOOST_HZ,
  BASS_BOOST_LEVELS,
  BASS_FADE_SECONDS,
  BASS_REWIRE_GAP_MS,
  EIGHT_D_DEPTH_RAMP_SECONDS,
  EIGHT_D_FADE_SECONDS,
  EIGHT_D_LEVELS,
  EIGHT_D_REWIRE_GAP_MS,
  bassDriveGain,
  ECHO_FADE_SECONDS,
  ECHO_REWIRE_GAP_MS,
  EQ_BANDS,
  limiterDriveGain,
  NEXT_ROOM_LEVELS,
  NEXT_ROOM_SHELF_HZ,
  NEXT_ROOM_SWEEP_SECONDS,
  softClipCurve,
  spaceImpulse,
  warmReverb,
  spaceTrimDb,
  type ActiveEffectLevel,
  type EffectLevel,
} from './shapeDsp';

// Re-exported so every existing caller keeps its import path — the constants
// themselves live in `shapeDsp.ts` now, which nothing native reaches into.
export {
  EFFECT_LEVELS,
  EQ_BANDS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  type EffectLevel,
  type EqBand,
} from './shapeDsp';

// ---------------------------------------------------------------------------
// The sound-shaping engine: the ONE Web-Audio graph every sound plays through.
// The <AudioEngine> component owns the streaming <Audio> element and calls
// `buildGraph` on load; this module holds the graph nodes and applies the
// shaper settings (which live in the shaper store) to them live.
//
//   mediaSource → gate → trim → band₀ … bandₙ → bassShelf → bassDrive
//     → [bassShaper] → wall₀ wall₁ wall₂ → wallTrim → [orbitMono → orbit]
//     → orbitTrim → [space (convolver)] → spaceTrim → [spaceLimiter] → fade
//     → analyser → destination
//
// The bracketed nodes exist only while their effect is on: the bass boost's
// soft clipper, 8D's mono downmix and panner, the space's convolver (echo and
// reverb folded into one response — see `spaceImpulse`) and the limiter that
// follows it while reverb is on. Off is ABSENCE for all of them — see
// `applySpace` for why.
//
// Band gains are in dB (Web Audio biquad `gain` is dB for peaking/shelf). The
// trim is a linear gain converted from dB, and it is DERIVED, never chosen —
// see below. The three walls are Next Room — high shelves whose stacked cuts
// make the mass-law tilt — and they are in the chain even when it is off,
// because a shelf at 0 dB is an EXACT identity; the graph never branches. See
// `buildGraph` for why it must not.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// THERE IS NO PREAMP CONTROL, AND THAT IS THE POINT.
//
// The trim in front of the filters is computed from the curve itself
// (`headroomTrimDb`) so a boost cannot clip. It was previously a manual dB
// setting that defaulted to 0 and had NO UI on either platform — no slider, no
// row, and its `player.eq.preamp` string was never rendered — so in practice
// the chain ran with no headroom protection at all. A second, hand-driven
// preamp beside the automatic one would only raise the question of which is
// which, so there is exactly one gain node and one meaning for it.
// ---------------------------------------------------------------------------

// How fast a parameter moves to a new value. An instantaneous AudioParam write
// is a step discontinuity in the signal — measured at 30.9x the natural
// sample-to-sample slew of a 100 Hz tone on a preset change, and 19.1x while
// dragging a band in 1 dB steps. That is the click, and the zipper noise.
// Scheduling the same moves with `setTargetAtTime` puts both back at ~1x, i.e.
// gone.
//
// 12 ms is a one-pole time constant, so a move is ~95% done in 36 ms: short
// enough that dragging still feels live, long enough that nothing steps. The
// SAME constant drives the trim, which was verified rather than assumed — on a
// limited master a flat→bass switch peaks at -0.40 dBFS mid-transition, so the
// trim never lags the boost it is compensating.
const RAMP_SECONDS = 0.012;

/**
 * A fresh convolver holding the space's response — never a reused one, see
 * `applySpace`.
 *
 * THE BUFFER IS SET HERE, BEFORE IT IS WIRED. A convolver with no response
 * has no partitions and no thread pool, and the native node does not check
 * before using them: it segfaults in `ThreadPool::wait()` on the audio IO
 * thread the moment anything plays (shipped 2026-09-17). `normalize` goes
 * off before the buffer — see `spaceImpulse`.
 */
const createSpace = (
  ctx: AudioContext,
  echo: EffectLevel,
  reverb: EffectLevel,
): ConvolverNode | null => {
  const channels = spaceImpulse(ctx.sampleRate, echo, reverb);
  if (!channels) return null;
  const impulse = ctx.createBuffer(2, channels[0].length, ctx.sampleRate);
  // The two channels can differ in length by nothing — `spaceImpulse` builds
  // both from the same taps and the same tail length.
  impulse.copyToChannel(channels[0], 0);
  impulse.copyToChannel(channels[1], 1);
  const node = ctx.createConvolver();
  node.normalize = false;
  node.buffer = impulse;
  return node;
};

/**
 * A fresh soft clipper — the library sets a curve ONCE per node, so a node is
 * built every time one is wired (see `softClipCurve`). 2× oversampled: the
 * curve adds harmonics, and above the knee those would fold back down into
 * the audible band at the base rate.
 */
const createLimiter = (ctx: AudioContext): WaveShaperNode => {
  const node = ctx.createWaveShaper();
  node.oversample = '2x';
  node.curve = softClipCurve();
  return node;
};

const flatGains = (): number[] => EQ_BANDS.map(() => 0);
const dbToLinear = (db: number): number => Math.pow(10, db / 20);

type Graph = {
  mediaSource: AudioNode;
  /**
   * THE SOFT TRANSPORT'S GATE — unity, except while a press of play or pause
   * fades the sound in or out (`softPlay` / `softPause`). FIRST in the chain,
   * before every effect, so a pause fades the SONG and lets Echo and Reverb
   * ring out after it rather than cutting their tails.
   */
  gate: GainNode;
  trim: GainNode;
  bands: BiquadFilterNode[];
  /** Bass Boost's shelf — 0 dB, an exact identity, while it is off. */
  bassShelf: BiquadFilterNode;
  /** The limiter's 1/D drive while the boost is on; unity while off. */
  bassDrive: GainNode;
  /** Null while the boost is off — the clipper exists only while wired. */
  bassShaper: WaveShaperNode | null;
  /** The level the clipper is WIRED for — see `applyBass`. */
  bassLevel: EffectLevel;
  /** The wall — three high shelves, all at 0 dB while Next Room is off. */
  walls: BiquadFilterNode[];
  /** The wall's own headroom, unity while it is off. */
  wallTrim: GainNode;
  /**
   * 8D's stage, null while it is off: a 1-channel 'explicit' gain that
   * downmixes to mono, and the panner whose `pan` the LFO drives. See
   * `EIGHT_D_LEVELS` for why the panner must only ever see mono.
   */
  orbitMono: GainNode | null;
  orbit: StereoPannerNode | null;
  /**
   * The LFO — a sine at one lap per period — and its width (the depth). Built
   * fresh with the panner: an oscillator only advances while something pulls
   * it, so one left standing while 8D is off would freeze mid-lap and the
   * phase bookkeeping below would drift from what the ears hear.
   */
  orbitLfo: OscillatorNode | null;
  orbitDepth: GainNode | null;
  /** After the 8D slot always; it carries the mute its rewire happens under. */
  orbitTrim: GainNode;
  /** The level 8D is WIRED for — see `applyEightD`. */
  eightDLevel: EffectLevel;
  /** Null while Echo and Reverb are both off — see `applySpace`. */
  space: ConvolverNode | null;
  /** The space's trim — and the limiter's 1/D drive while reverb is on. */
  spaceTrim: GainNode;
  /** Null unless reverb is on — the held-tone limiter (`REVERB_LEVELS`). */
  spaceLimiter: WaveShaperNode | null;
  /** Unity, except while a load fades in — see `fadeInNextLoad`. */
  fade: GainNode;
  /**
   * Read-only post-DSP inspection tap placed in series between `fade` and
   * `ctx.destination` (`AnalyserNode::processNode` returns `processingBuffer`
   * unmodified, so wiring it in series keeps the graph 100% single-consumer).
   */
  analyser: AnalyserNode;
  /**
   * The echo and reverb levels the space is WIRED FOR — connected and holding
   * that pair's response, or absent when both are 'off'. See `applySpace`.
   */
  spaceKey: string;
};

let context: AudioContext | null = null;
/** `AudioTagHandle`, with what the library keeps to itself. */
type InternalAudioTagHandle = AudioTagHandle & {
  getFileSourceNode?: () => { readonly currentTime: number } | null;
};
/** What holds the sound back, in seconds: see `heardPosition`. */
const STRETCH_IN_S = 0.06;
const STRETCH_OUT_S = 0.06;
const RENDER_S = 0.01;
const LIMITER_S = 0.064;

let handle: AudioTagHandle | null = null;
let graph: Graph | null = null;

/** Guards the deferred convolver rewire — see `applySpace`. */
let spaceRewireTimer: ReturnType<typeof setTimeout> | null = null;
let spaceGeneration = 0;

/** Guards the deferred clipper rewire — see `applyBass`. */
let bassRewireTimer: ReturnType<typeof setTimeout> | null = null;
let bassGeneration = 0;

/** Guards the deferred 8D rewire — see `applyEightD`. */
let eightDRewireTimer: ReturnType<typeof setTimeout> | null = null;
let eightDGeneration = 0;
/**
 * WHERE THE LFO IS IN ITS LAP, without asking the native node: the phase it
 * had at `at` (context time) and the rate it has turned at since. Updated on
 * every frequency change, which is a step (an oscillator integrates its
 * phase, so a frequency step is continuous in position). The 8D scope reads
 * it through `orbitPan()` to draw the sound where the ears hear it.
 */
let orbitPhase = { at: 0, phase: 0, hz: 0 };

/**
 * A PRESS OF PLAY OR PAUSE FADES (Juan, 2026-12-14). He heard it first at
 * Ultra Slowed — the reverb ringing on after a pause and swelling back on play
 * — and asked for that softness at every speed. A quarter second is long enough
 * to read as a touch rather than a cut, and short enough that pause still
 * answers the finger.
 */
const SOFT_TRANSPORT_SECONDS = 0.25;
/** Guards the deferred pause at the end of a fade-out — see `softPause`. */
let softPauseTimer: ReturnType<typeof setTimeout> | null = null;

const cancelSoftPause = () => {
  if (softPauseTimer !== null) {
    clearTimeout(softPauseTimer);
    softPauseTimer = null;
  }
};

/** Slide the gate to `target` from wherever it is now. */
const rampGate = (target: number, seconds: number) => {
  if (!graph || !context) return;
  const gain = graph.gate.gain;
  const now = context.currentTime;
  gain.cancelScheduledValues(now);
  gain.setValueAtTime(gain.value, now);
  gain.linearRampToValueAtTime(target, now + seconds);
};

/**
 * THE CONTEXT SLEEPS WHILE NOTHING PLAYS (2026-12-14). Pausing the element
 * used to leave the AVAudioEngine running, rendering silence — so to iOS this
 * app was PLAYING the whole time it sat paused: other apps' "is anything
 * playing" checks said yes, and nothing ever told them our audio had ended.
 * A second after a pause the context is suspended, which detaches the render
 * node and stops the engine (`NativeAudioPlayer suspend` → `stopIfPossible`).
 *
 * IT IS ALSO THE ONLY WAY BACK FROM AN INTERRUPTION. When the system stops
 * the engine for a call or another app, the native `AudioContext` still
 * reports `running`, so `resume()` returns early and a play just advances a
 * playhead over a stopped engine — the Lock Screen play that did nothing.
 * A suspend followed by a resume goes through `startEngine`, which rebuilds
 * an interrupted engine.
 *
 * Suspend and resume run in ONE queue: both are async on the native side,
 * and a resume overtaking the suspend it follows would leave us asleep.
 */
const SLEEP_AFTER_PAUSE_MS = 1000;
let contextAsleep = false;
/** A setting changed while it slept: see `pushSettings`. */
let pushOnWake = false;
let sleepTimer: ReturnType<typeof setTimeout> | null = null;
let contextQueue: Promise<unknown> = Promise.resolve();
/** Bumped by every transport call, so a late wake cannot replay a stale play. */
let transportGeneration = 0;
let onWakeFailed: (() => void) | null = null;

const cancelSleep = () => {
  if (sleepTimer !== null) {
    clearTimeout(sleepTimer);
    sleepTimer = null;
  }
};

const sleepContext = () => {
  cancelSleep();
  if (!context || contextAsleep) return;
  contextAsleep = true;
  const ctx = context;
  contextQueue = contextQueue.then(() => ctx.suspend()).catch(() => {});
};

const scheduleSleep = () => {
  cancelSleep();
  sleepTimer = setTimeout(() => {
    sleepTimer = null;
    sleepContext();
  }, SLEEP_AFTER_PAUSE_MS);
};

const wakeContext = (): Promise<boolean> => {
  if (!context || !contextAsleep) return Promise.resolve(true);
  const ctx = context;
  const woke = contextQueue.then(
    () =>
      ctx.resume().then(
        () => {
          contextAsleep = false;
          if (pushOnWake) {
            pushOnWake = false;
            pushSettings(false);
          }
          return true;
        },
        () => false,
      ),
    () => false,
  );
  contextQueue = woke;
  return woke;
};

/** How long the NEXT graph fades in over — see `fadeInNextLoad`. */
let pendingFadeS = 0;

/** The output level, linear — unity except under Auto DJ (`setLevelDb`). */
let outputLevel = 1;
/** Context time a load's fade-in lands, so a level change waits for it. */
let fadeUntil = 0;

// The last-applied settings, so a freshly-built graph (new sound) inherits the
// current shaping instead of resetting to flat.
const settings: {
  gains: number[];
  nextRoom: EffectLevel;
  echo: EffectLevel;
  reverb: EffectLevel;
  bass: EffectLevel;
  eightD: EffectLevel;
} = {
  gains: flatGains(),
  nextRoom: 'off',
  echo: 'off',
  reverb: 'off',
  bass: 'off',
  eightD: 'off',
};

const spaceKeyOf = (echo: EffectLevel, reverb: EffectLevel): string =>
  `${echo}|${reverb}`;

/** The space's trim gain, with the limiter's 1/D folded in while it is wired. */
const spaceGainFor = (echo: EffectLevel, reverb: EffectLevel): number =>
  dbToLinear(spaceTrimDb(echo, reverb)) *
  (reverb === 'off' ? 1 : limiterDriveGain());

/**
 * A fresh graph starts at its target outright; a live change slides there.
 * Fading the EQ in over the first 36 ms of a sound would be its own artefact.
 */
const writeParam = (
  param: AudioParam,
  value: number,
  at: number,
  immediate: boolean,
): void => {
  // A queue holds 64 moves, and a slider dragged while the context sleeps
  // filled it: its clock stands still, so none of them was ever spent, and the
  // next one was thrown away.
  param.cancelScheduledValues(at);
  if (immediate) param.setValueAtTime(value, at);
  else param.setTargetAtTime(value, at, RAMP_SECONDS);
};

/** Push `settings` onto the live graph, recomputing the headroom trim. */
const pushSettings = (immediate: boolean): void => {
  if (!graph || !context) return;
  // ASLEEP, NOTHING IS HEARD AND NOTHING IS RELEASED: every rewire left its
  // old nodes waiting on a clock that stands still. The settings are kept, and
  // go on once, as it wakes.
  if (contextAsleep && !immediate) {
    pushOnWake = true;
    return;
  }

  const at = context.currentTime;
  settings.gains.forEach((db, index) => {
    const band = graph?.bands[index];
    if (band) writeParam(band.gain, db, at, immediate);
  });

  const trim = headroomTrimDb(EQ_BANDS, settings.gains, context.sampleRate);
  writeParam(graph.trim.gain, dbToLinear(trim), at, immediate);

  const wallGain =
    settings.nextRoom === 'off'
      ? 1
      : dbToLinear(NEXT_ROOM_LEVELS[settings.nextRoom].trimDb);
  if (immediate) {
    graph.wallTrim.gain.setValueAtTime(wallGain, at);
  } else {
    graph.wallTrim.gain.cancelScheduledValues(at);
    graph.wallTrim.gain.setValueAtTime(graph.wallTrim.gain.value, at);
    graph.wallTrim.gain.linearRampToValueAtTime(
      wallGain,
      at + NEXT_ROOM_SWEEP_SECONDS,
    );
  }

  applySpace(immediate, at);
  applyBass(immediate, at);
  applyWall(immediate, at);
  applyEightD(immediate, at);
};

/** A stage that sits between two fixed nodes: one node, or a head…tail run. */
type Span = AudioNode | { head: AudioNode; tail: AudioNode } | null;

/**
 * Swap what sits between `from` and `to` — `oldSpan` out, `newSpan` in, null
 * meaning a direct wire — MAKE BEFORE BREAK: the new path is connected first
 * and the old one removed after, so `to` never loses its last input.
 *
 * WHY THE ORDER IS THE FIX. In 0.13.2 a node whose last enabled input goes
 * away DISABLES itself, and that cascades down the chain to the destination.
 * Break-before-make did exactly that for a quantum on every Bass Boost, 8D or
 * space rewire, and a convolver further down took the cascade as its cue to
 * ring out and stop — a flag the replug never cleared — so a few seconds
 * later it disabled the rest of the chain for good: the destination stopped
 * pulling the source and playback froze with the transport still playing
 * (Juan, 2026-12-15: "it stays on play, but it doesn't advance"). The overlay
 * now clears that flag too (`ConvolverNode.cpp`); this keeps the chain from
 * ever going dark. Both paths overlap only under the rewire's own mute.
 */
const rewireSpan = (
  from: AudioNode,
  to: AudioNode,
  oldSpan: Span,
  newSpan: Span,
): void => {
  const ends = (span: Span) =>
    span === null ? null : 'head' in span ? span : { head: span, tail: span };
  const before = ends(oldSpan);
  const after = ends(newSpan);
  // Direct to direct: nothing to swap — and connect-then-disconnect would
  // CUT the wire, since connecting an existing edge is a no-op.
  if (!before && !after) return;
  if (after) {
    after.tail.connect(to);
    from.connect(after.head);
  } else {
    from.connect(to);
  }
  if (before) {
    from.disconnect(before.head);
    before.tail.disconnect(to);
  } else {
    from.disconnect(to);
  }
};

type Orbit = {
  mono: GainNode;
  orbit: StereoPannerNode;
  lfo: OscillatorNode;
  depth: GainNode;
};

/**
 * A new 8D stage — mono downmix, panner, and an LFO starting at phase 0 (the
 * centre) — see `EIGHT_D_LEVELS`. The phase bookkeeping restarts with it.
 */
const createOrbit = (ctx: AudioContext, level: ActiveEffectLevel): Orbit => {
  const { periodSeconds, depth: width } = EIGHT_D_LEVELS[level];
  const mono = new GainNode(ctx, {
    channelCount: 1,
    channelCountMode: 'explicit',
    channelInterpretation: 'speakers',
  });
  const orbit = ctx.createStereoPanner();
  orbit.pan.value = 0;
  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.value = 1 / periodSeconds;
  const depth = ctx.createGain();
  depth.gain.value = width;
  lfo.connect(depth);
  depth.connect(orbit.pan);
  mono.connect(orbit);
  const now = ctx.currentTime;
  lfo.start(now);
  orbitPhase = { at: now, phase: 0, hz: 1 / periodSeconds };
  return { mono, orbit, lfo, depth };
};

/** Tear an 8D stage down; every part is single-use. */
const dropOrbit = (parts: {
  mono: GainNode | null;
  orbit: StereoPannerNode | null;
  lfo: OscillatorNode | null;
  depth: GainNode | null;
}) => {
  try {
    parts.lfo?.stop();
  } catch {
    // Already stopped.
  }
  parts.lfo?.disconnect();
  parts.depth?.disconnect();
  parts.mono?.disconnect();
  parts.orbit?.disconnect();
};

/** Step the LFO to a level's lap, keeping the phase bookkeeping exact. */
const setOrbitRate = (lfo: OscillatorNode, hz: number, at: number) => {
  const elapsed = Math.max(0, at - orbitPhase.at);
  orbitPhase = {
    at,
    phase: orbitPhase.phase + 2 * Math.PI * orbitPhase.hz * elapsed,
    hz,
  };
  lfo.frequency.setValueAtTime(hz, at);
};

/**
 * 8D's transition. The LFO runs from the moment the graph is built; what is
 * wired in or out is the downmix and the panner, between `wallTrim` and
 * `orbitTrim`. Off ↔ on is a REWIRE under a mute on `orbitTrim`, the same
 * guarded-token shape as `applyBass`: a stereo track jumping to a mono one in
 * the middle would be heard as a click. A change of level while on is only
 * the LFO's rate (a step, continuous in position) and its width (a ramp).
 */
const applyEightD = (immediate: boolean, at: number): void => {
  if (!graph || !context) return;
  const level = settings.eightD;

  eightDGeneration += 1;
  const generation = eightDGeneration;
  if (eightDRewireTimer !== null) {
    clearTimeout(eightDRewireTimer);
    eightDRewireTimer = null;
  }

  const wiredOn = graph.eightDLevel !== 'off';
  const wantOn = level !== 'off';
  if (wiredOn === wantOn) {
    graph.eightDLevel = level;
    // A rewire cancelled mid-mute (off → on → off inside the gap) left the
    // trim on its way to zero: bring it back, or the sound stays silent.
    const trimGain = graph.orbitTrim.gain;
    trimGain.cancelScheduledValues(at);
    trimGain.setValueAtTime(trimGain.value, at);
    trimGain.linearRampToValueAtTime(1, at + EIGHT_D_FADE_SECONDS);
    if (level === 'off' || !graph.orbitLfo || !graph.orbitDepth) return;
    const spec = EIGHT_D_LEVELS[level];
    setOrbitRate(graph.orbitLfo, 1 / spec.periodSeconds, at);
    const depth = graph.orbitDepth.gain;
    depth.cancelScheduledValues(at);
    if (immediate) depth.setValueAtTime(spec.depth, at);
    else {
      depth.setValueAtTime(depth.value, at);
      depth.linearRampToValueAtTime(
        spec.depth,
        at + EIGHT_D_DEPTH_RAMP_SECONDS,
      );
    }
    return;
  }

  const trimGain = graph.orbitTrim.gain;
  trimGain.cancelScheduledValues(at);
  trimGain.setValueAtTime(trimGain.value, at);
  trimGain.linearRampToValueAtTime(0, at + EIGHT_D_FADE_SECONDS);

  eightDRewireTimer = setTimeout(
    () => {
      eightDRewireTimer = null;
      if (generation !== eightDGeneration || !graph || !context) return;
      const { wallTrim, orbitTrim } = graph;
      let next: Orbit | null = null;
      const old = {
        mono: graph.orbitMono,
        orbit: graph.orbit,
        lfo: graph.orbitLfo,
        depth: graph.orbitDepth,
      };
      try {
        next = level !== 'off' ? createOrbit(context, level) : null;
        rewireSpan(
          wallTrim,
          orbitTrim,
          old.mono && old.orbit ? { head: old.mono, tail: old.orbit } : null,
          next ? { head: next.mono, tail: next.orbit } : null,
        );
        dropOrbit(old);
      } catch {
        return;
      }
      graph.orbitMono = next?.mono ?? null;
      graph.orbit = next?.orbit ?? null;
      graph.orbitLfo = next?.lfo ?? null;
      graph.orbitDepth = next?.depth ?? null;
      graph.eightDLevel = level;

      const now = context.currentTime;
      orbitTrim.gain.cancelScheduledValues(now);
      orbitTrim.gain.setValueAtTime(0, now);
      orbitTrim.gain.linearRampToValueAtTime(1, now + EIGHT_D_FADE_SECONDS);
    },
    EIGHT_D_FADE_SECONDS * 1000 + EIGHT_D_REWIRE_GAP_MS,
  );
};

/**
 * The SPACE's transition (echo + reverb), which CONNECTS AND DISCONNECTS the
 * convolver — and, while reverb is on, the limiter after it.
 *
 * IT USED TO STAY IN THE CHAIN AT ALL TIMES, holding a unit spike so it
 * convolved to a passthrough. That was tidy and it was the wrong trade:
 * `ConvolverNode::performConvolution` schedules onto a thread pool and then
 * calls `threadPool_->wait()` ON THE AUDIO RENDER THREAD. Blocking the render
 * callback on another thread is a real-time violation whatever the impulse
 * holds — when the system gets busy starting its own audio, the workers are
 * descheduled and the callback misses its deadline. So the DEFAULT state was
 * paying a dropout risk for an effect nobody had switched on, which is what
 * Juan heard as the app being "disrupted" by a notification or the power-off
 * sound (2026-09-20).
 *
 * Off now means ABSENT, not neutral: `wallTrim → spaceTrim` with no convolver
 * anywhere in the graph. Reverb shares the node rather than adding a second
 * one, so turning it on never puts a second `wait()` on the render thread.
 *
 * THE REWIRE HAPPENS UNDER A MUTE, because a connect/disconnect is not
 * click-free and the graph manager applies it on its own schedule rather than
 * when the call is made. The gain is taken to zero, the rewire is made well
 * after the ramp has landed, and the gain comes back — the same guarded-token
 * pattern `applyWall` uses, so a change reversed mid-transition is safe.
 *
 * A LEVEL-TO-LEVEL MOVE IS A REWIRE TOO, not a gain ramp: the levels are the
 * impulse response itself, so changing either means a new buffer. It
 * takes the same mute, and swaps in a NEW convolver.
 *
 * A CONVOLVER IS NEVER RECONNECTED ONCE IT HAS BEEN DISCONNECTED. Losing its
 * last input sets `ConvolverNode::signalledToStop_` (0.13.2) so its tail can
 * ring out, and only `processNode` clears it — which an orphaned node never
 * runs. Reconnect that node and the stale flag counts down a few quanta and
 * calls `disable()`, which disables the trim after it, and the whole output
 * goes SILENT until a later rewire happens to re-enable it. That is
 * the "echo kills the sound until I turn it off and on" bug (2026-10-02):
 * every second Off → On, and every level change while on, landed in it.
 * So each "on" and each level change builds a fresh convolver — `setBuffer`
 * rebuilt the partitions and thread pool every time anyway.
 */
const applySpace = (immediate: boolean, at: number): void => {
  if (!graph || !context) return;
  const { echo, reverb } = settings;
  const key = spaceKeyOf(echo, reverb);
  const target = spaceGainFor(echo, reverb);

  spaceGeneration += 1;
  const generation = spaceGeneration;
  if (spaceRewireTimer !== null) {
    clearTimeout(spaceRewireTimer);
    spaceRewireTimer = null;
  }

  const trimGain = graph.spaceTrim.gain;
  if (immediate) {
    trimGain.setValueAtTime(target, at);
    return;
  }
  if (graph.spaceKey === key) {
    // Nothing to rewire — this push was about some other setting.
    trimGain.cancelScheduledValues(at);
    trimGain.setValueAtTime(trimGain.value, at);
    trimGain.linearRampToValueAtTime(target, at + ECHO_FADE_SECONDS);
    return;
  }

  trimGain.cancelScheduledValues(at);
  trimGain.setValueAtTime(trimGain.value, at);
  trimGain.linearRampToValueAtTime(0, at + ECHO_FADE_SECONDS);

  spaceRewireTimer = setTimeout(
    () => {
      spaceRewireTimer = null;
      if (generation !== spaceGeneration || !graph || !context) return;

      const {
        orbitTrim,
        space: oldSpace,
        spaceTrim,
        spaceLimiter: oldLimiter,
        fade,
      } = graph;
      let space: ConvolverNode | null = null;
      let limiter: WaveShaperNode | null = null;
      // MAKE BEFORE BREAK — see `rewireSpan`.
      try {
        space = createSpace(context, echo, reverb);
        rewireSpan(orbitTrim, spaceTrim, oldSpace, space);
        limiter = reverb !== 'off' ? createLimiter(context) : null;
        rewireSpan(spaceTrim, fade, oldLimiter, limiter);
      } catch {
        // The graph was torn down under us; the next build wires it correctly.
        return;
      }
      graph.space = space;
      graph.spaceLimiter = limiter;
      graph.spaceKey = key;

      const now = context.currentTime;
      spaceTrim.gain.cancelScheduledValues(now);
      spaceTrim.gain.setValueAtTime(0, now);
      spaceTrim.gain.linearRampToValueAtTime(target, now + ECHO_FADE_SECONDS);
    },
    ECHO_FADE_SECONDS * 1000 + ECHO_REWIRE_GAP_MS,
  );
};

/**
 * BASS BOOST's transition. The shelf and the drive stand in the chain always
 * (0 dB and unity are exact identities); the CLIPPER exists only while the
 * boost is on, because a WaveShaper with no curve is the only bit-exact
 * bypass the library offers and a curve can be set once per node.
 *
 * Off ↔ on is therefore a REWIRE under a mute — the drive taken to zero, the
 * clipper added or removed and the shelf set while nothing is heard, the
 * drive brought back — the same guarded-token shape as `applySpace`. The
 * shelf moves UNDER the mute on purpose: a boost that arrived before its
 * limiter would clip for the length of the fade.
 *
 * A LEVEL-TO-LEVEL MOVE IS ONLY THE SHELF, a 200 ms ramp, because the clipper's
 * curve is the same at every level (`LIMITER_DOMAIN_DB`) and is already there
 * to catch the new peaks.
 */
const applyBass = (immediate: boolean, at: number): void => {
  if (!graph || !context) return;
  const level = settings.bass;
  const boost = level === 'off' ? 0 : BASS_BOOST_LEVELS[level].boostDb;
  const drive = level === 'off' ? 1 : bassDriveGain(level);

  bassGeneration += 1;
  const generation = bassGeneration;
  if (bassRewireTimer !== null) {
    clearTimeout(bassRewireTimer);
    bassRewireTimer = null;
  }

  const shelf = graph.bassShelf.gain;
  const driveGain = graph.bassDrive.gain;
  if (immediate) {
    shelf.setValueAtTime(boost, at);
    driveGain.setValueAtTime(drive, at);
    return;
  }
  const wiredOn = graph.bassLevel !== 'off';
  const wantOn = level !== 'off';
  if (wiredOn === wantOn) {
    graph.bassLevel = level;
    shelf.cancelScheduledValues(at);
    shelf.setValueAtTime(shelf.value, at);
    shelf.linearRampToValueAtTime(boost, at + NEXT_ROOM_SWEEP_SECONDS);
    driveGain.cancelScheduledValues(at);
    driveGain.setValueAtTime(driveGain.value, at);
    driveGain.linearRampToValueAtTime(drive, at + BASS_FADE_SECONDS);
    return;
  }

  driveGain.cancelScheduledValues(at);
  driveGain.setValueAtTime(driveGain.value, at);
  driveGain.linearRampToValueAtTime(0, at + BASS_FADE_SECONDS);

  bassRewireTimer = setTimeout(
    () => {
      bassRewireTimer = null;
      if (generation !== bassGeneration || !graph || !context) return;

      const { bassDrive, bassShaper: oldShaper, walls } = graph;
      const next = walls[0];
      let shaper: WaveShaperNode | null = null;
      try {
        shaper = wantOn ? createLimiter(context) : null;
        rewireSpan(bassDrive, next, oldShaper, shaper);
      } catch {
        return;
      }
      graph.bassShaper = shaper;
      graph.bassLevel = level;

      const now = context.currentTime;
      graph.bassShelf.gain.cancelScheduledValues(now);
      graph.bassShelf.gain.setValueAtTime(boost, now);
      bassDrive.gain.cancelScheduledValues(now);
      bassDrive.gain.setValueAtTime(0, now);
      bassDrive.gain.linearRampToValueAtTime(drive, now + BASS_FADE_SECONDS);
    },
    BASS_FADE_SECONDS * 1000 + BASS_REWIRE_GAP_MS,
  );
};

/**
 * The wall's transition, which is now nothing but a gain ramp.
 *
 * Off is every shelf at 0 dB — an exact identity (see `shapeDsp.ts`) — and on is
 * every shelf at the level's depth (`NEXT_ROOM_LEVELS`). Same filter, same
 * type, same frequency at every level, so there is no coefficient jump to hide
 * and nothing to defer.
 *
 * LINEAR IN dB, WHICH IS ALREADY THE LOGARITHMIC DOMAIN, so an even-sounding
 * move needs no curve of its own. Anchored at the live value, so a toggle
 * reversed mid-ramp continues from where the sound actually is rather than
 * jumping back to the end it was heading for.
 *
 * THIS REPLACED A GENERATION-GUARDED TIMER, and the deletion is the point. The
 * low-pass wall had no identity setting, so "off" was a different filter TYPE
 * reached by sweeping the cutoff to a parking spot near Nyquist and flipping
 * there on a deferred token — an arrangement that shipped a marginally stable
 * filter, 0.87 dB of phase overshoot in the default state, and the only timer in
 * this file. `shapeDsp.ts` carries the full account.
 */
const applyWall = (immediate: boolean, at: number): void => {
  if (!graph) return;
  const depth =
    settings.nextRoom === 'off'
      ? 0
      : NEXT_ROOM_LEVELS[settings.nextRoom].depthDb;

  for (const wall of graph.walls) {
    if (immediate) {
      wall.gain.setValueAtTime(depth, at);
      continue;
    }
    wall.gain.cancelScheduledValues(at);
    wall.gain.setValueAtTime(wall.gain.value, at);
    wall.gain.linearRampToValueAtTime(depth, at + NEXT_ROOM_SWEEP_SECONDS);
  }
};

export const audioEngine = {
  /** The shared context — created lazily, reused for every sound's graph. */
  getContext(): AudioContext {
    if (!context) context = new AudioContext();
    return context;
  },

  /** Make Reverb's rooms before they are asked for. See `warmReverb`. */
  warmReverb: (): (() => void) =>
    warmReverb(audioEngine.getContext().sampleRate),

  /**
   * WHERE IN THE SOUND THE SPEAKER IS, in seconds, or null with nothing
   * loaded. Not the playhead: that is told ten times a second by way of React,
   * 125 ms late at the median, and it counts what the engine has TAKEN IN, not
   * what has come out. The stretcher keeps 60 ms either side of what it plays,
   * and each soft limiter about 64 ms more (its 2× resampling), so the same
   * beat is heard 100 ms after its place on one set and 300 on another. That
   * is nothing to a scrubber and everything to a light.
   *
   * MEASURED (2026-12-15) by matching the analyser's low end to the file's own
   * at each speed and with the limiters in and out.
   */
  heardPosition(rate: number, outputLatencyS = 0): number | null {
    const source = (
      handle as InternalAudioTagHandle | null
    )?.getFileSourceNode?.();
    if (!source || !context) return null;
    const limiters =
      (graph?.bassShaper ? 1 : 0) + (graph?.spaceLimiter ? 1 : 0);
    const lateS =
      STRETCH_IN_S / rate +
      STRETCH_OUT_S +
      RENDER_S +
      limiters * LIMITER_S +
      outputLatencyS;
    return source.currentTime - lateS * rate;
  },

  registerHandle(next: AudioTagHandle | null): void {
    handle = next;
  },

  /**
   * Wire the just-loaded media element through a fresh EQ chain. Call from the
   * <Audio> `onLoad` (createMediaElementSource throws before the source is
   * ready). The previous graph's nodes are dropped with their <Audio>.
   */
  buildGraph(tag: AudioTagHandle): void {
    this.teardownGraph();

    const ctx = this.getContext();
    const mediaSource = ctx.createMediaElementSource(tag);

    const trim = ctx.createGain();
    const bands = EQ_BANDS.map(band => {
      const filter = ctx.createBiquadFilter();
      filter.type = band.type;
      filter.frequency.value = band.hz;
      if (band.q) filter.Q.value = band.q;
      filter.gain.value = 0;
      return filter;
    });

    // Bass Boost: a low shelf (0 dB while off — an exact identity, like the
    // wall's) and the limiter's 1/D drive (unity while off). The clipper
    // after them is wired only while the boost is on — see `applyBass`.
    const bassShelf = ctx.createBiquadFilter();
    bassShelf.type = 'lowshelf';
    bassShelf.frequency.value = BASS_BOOST_HZ;
    bassShelf.gain.value = 0;
    const bassDrive = ctx.createGain();
    let bassShaper: WaveShaperNode | null = null;

    // Next Room's wall, standing in the chain whether or not it is switched on:
    // three high shelves whose stacked cuts make the mass-law tilt, and whose
    // 0 dB state is an EXACT identity, so a graph with Next Room off is
    // bit-identical to one with no wall in it at all.
    //
    // No Q — the library's shelf coefficients take none (slope is hardcoded
    // S = 1), exactly as the EQ's own two shelves declare none. See `EQ_BANDS`.
    const walls = NEXT_ROOM_SHELF_HZ.map(hz => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'highshelf';
      filter.frequency.value = hz;
      filter.gain.value =
        settings.nextRoom === 'off'
          ? 0
          : NEXT_ROOM_LEVELS[settings.nextRoom].depthDb;
      return filter;
    });

    // The wall's headroom, unity while it is off — see `NEXT_ROOM_LEVELS`.
    const wallTrim = ctx.createGain();

    // The space — echo and reverb in one convolver. It sits AFTER the wall on
    // purpose: the repeats and the room are then of what you actually hear, so
    // switching Next Room on does not leave bright echoes of a muffled sound
    // ringing over the top of it.
    //
    // Only built while either is on — see `createSpace` and `applySpace`.
    let space: ConvolverNode | null = null;
    let spaceLimiter: WaveShaperNode | null = null;
    const spaceTrim = ctx.createGain();

    // 8D's stage — wired only while it is on, see `applyEightD`.
    const orbitTrim = ctx.createGain();
    let orbitParts: Orbit | null = null;

    // THIS CHAIN IS STRICTLY SERIAL, AND IT HAS TO BE:
    // react-native-audio-api 0.13.2 CANNOT FAN A NODE OUT TO TWO CONSUMERS.
    //
    // `AudioNode::processInputs` sets `processingBuffer = inputBuffer` — it
    // ALIASES the upstream node's own `audioBuffer_` rather than copying it —
    // and every `processNode` in the library writes through that alias IN
    // PLACE (`GainNode` multiplies the channel, `BiquadFilterNode` filters the
    // span). A second consumer of the same node then hits the
    // `isAlreadyProcessed()` guard, which hands back that same buffer, so it
    // receives whatever the FIRST consumer already did to it.
    //
    // Next Room shipped as a parallel direct/room split on 2026-09-16 and this
    // is what it cost: switching the effect OFF produced SILENCE rather than
    // the dry sound, because the room bus multiplied the shared buffer by its
    // own zero before the direct bus read it. No amount of gain scheduling
    // fixes that — two crossfade rewrites were tried first and neither could,
    // because the defect is in the buffers and not in the automation.
    //
    // So: one input, one output, all the way to the destination. Anything that
    // wants a parallel path here (a reverb's wet/dry, a sidechain) must fold it
    // into a single node instead — a convolver whose impulse response carries
    // the dry path is the worked example.
    const gate = ctx.createGain();
    gate.gain.setValueAtTime(1, ctx.currentTime);
    let node: AudioNode = mediaSource;
    node.connect(gate);
    gate.connect(trim);
    node = trim;
    for (const band of bands) {
      node.connect(band);
      node = band;
    }
    node.connect(bassShelf);
    bassShelf.connect(bassDrive);
    node = bassDrive;
    // THE CLIPPER IS ONLY IN THE CHAIN WHEN THE BOOST IS ON — see `applyBass`.
    if (settings.bass !== 'off') {
      bassShaper = createLimiter(ctx);
      node.connect(bassShaper);
      node = bassShaper;
    }
    for (const wall of walls) {
      node.connect(wall);
      node = wall;
    }
    node.connect(wallTrim);
    // 8D's DOWNMIX AND PANNER ARE ONLY IN THE CHAIN WHILE IT IS ON — see
    // `applyEightD`.
    if (settings.eightD !== 'off') {
      orbitParts = createOrbit(ctx, settings.eightD);
      wallTrim.connect(orbitParts.mono);
      orbitParts.orbit.connect(orbitTrim);
    } else {
      wallTrim.connect(orbitTrim);
    }
    // THE CONVOLVER IS ONLY IN THE CHAIN WHILE ECHO OR REVERB IS ON — see
    // `applySpace`.
    space = createSpace(ctx, settings.echo, settings.reverb);
    if (space) {
      orbitTrim.connect(space);
      space.connect(spaceTrim);
    } else {
      orbitTrim.connect(spaceTrim);
    }
    // The last gain node: unity, or a short fade-in when Auto DJ asked for one,
    // followed in series by the read-only post-DSP analyser tap.
    const fade = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.minDecibels = -84;
    analyser.maxDecibels = -10;
    analyser.smoothingTimeConstant = 0.72;
    if (settings.reverb !== 'off') {
      spaceLimiter = createLimiter(ctx);
      spaceTrim.connect(spaceLimiter);
      spaceLimiter.connect(fade);
    } else {
      spaceTrim.connect(fade);
    }
    fade.connect(analyser);
    analyser.connect(ctx.destination);
    if (pendingFadeS > 0) {
      const now = ctx.currentTime;
      fade.gain.setValueAtTime(0, now);
      fade.gain.linearRampToValueAtTime(outputLevel, now + pendingFadeS);
      fadeUntil = now + pendingFadeS;
      pendingFadeS = 0;
    } else {
      fade.gain.setValueAtTime(outputLevel, ctx.currentTime);
    }

    graph = {
      mediaSource,
      gate,
      trim,
      bands,
      bassShelf,
      bassDrive,
      bassShaper,
      bassLevel: settings.bass,
      walls,
      wallTrim,
      orbitMono: orbitParts?.mono ?? null,
      orbit: orbitParts?.orbit ?? null,
      orbitLfo: orbitParts?.lfo ?? null,
      orbitDepth: orbitParts?.depth ?? null,
      orbitTrim,
      eightDLevel: settings.eightD,
      space,
      spaceTrim,
      spaceLimiter,
      fade,
      analyser,
      // Seeded from the live settings, so a graph rebuilt mid-session (a new
      // sound) keeps the echo and reverb the person already chose.
      spaceKey: spaceKeyOf(settings.echo, settings.reverb),
    };
    pushSettings(true);
  },

  /**
   * Read-only post-DSP analyser tap on the active graph, or `null` when no
   * sound is loaded.
   */
  getAudioTap(): { analyser: AnalyserNode; context: AudioContext } | null {
    if (!graph || !context) return null;
    return { analyser: graph.analyser, context };
  },

  /**
   * The sound as the element hands it over, before any shaping, or null. Only
   * the web may listen here: a browser can send one node to two places.
   */
  getSource(): AudioNode | null {
    return graph?.mediaSource ?? null;
  },

  /** Drop the previous sound's nodes so reloads don't accumulate orphans. */
  teardownGraph(): void {
    if (!graph) return;
    // A pending rewire belongs to the graph that scheduled it.
    if (spaceRewireTimer !== null) {
      clearTimeout(spaceRewireTimer);
      spaceRewireTimer = null;
    }
    spaceGeneration += 1;
    if (bassRewireTimer !== null) {
      clearTimeout(bassRewireTimer);
      bassRewireTimer = null;
    }
    bassGeneration += 1;
    if (eightDRewireTimer !== null) {
      clearTimeout(eightDRewireTimer);
      eightDRewireTimer = null;
    }
    eightDGeneration += 1;
    cancelSoftPause();
    try {
      graph.mediaSource.disconnect();
      graph.gate.disconnect();
      graph.trim.disconnect();
      graph.bands.forEach(band => band.disconnect());
      graph.bassShelf.disconnect();
      graph.bassDrive.disconnect();
      graph.bassShaper?.disconnect();
      graph.walls.forEach(wall => wall.disconnect());
      graph.wallTrim.disconnect();
      dropOrbit({
        mono: graph.orbitMono,
        orbit: graph.orbit,
        lfo: graph.orbitLfo,
        depth: graph.orbitDepth,
      });
      graph.orbitTrim.disconnect();
      graph.space?.disconnect();
      graph.spaceTrim.disconnect();
      graph.spaceLimiter?.disconnect();
      graph.fade.disconnect();
      graph.analyser.disconnect();
    } catch {
      // The old media source rides a disposed <Audio>; ignore if already gone.
    }
    graph = null;
  },

  /**
   * Push a full shape onto the live graph (preset / reset).
   *
   * Every effect is OPTIONAL and left alone when omitted, because they are
   * independent of the curve: picking an EQ preset must not walk you back out
   * of the room. The reset path passes them explicitly, which is the case
   * that matters — see the user-scoping note in `store/shaper.ts`.
   */
  apply(
    gains: number[],
    nextRoom?: EffectLevel,
    echo?: EffectLevel,
    reverb?: EffectLevel,
    bass?: EffectLevel,
  ): void {
    settings.gains = [...gains];
    if (nextRoom !== undefined) settings.nextRoom = nextRoom;
    if (echo !== undefined) settings.echo = echo;
    if (reverb !== undefined) settings.reverb = reverb;
    if (bass !== undefined) settings.bass = bass;
    pushSettings(false);
  },

  setBandGain(index: number, db: number): void {
    settings.gains[index] = db;
    pushSettings(false);
  },

  /** 8D's level — the lap and the width, 'off' being absence. */
  setEightD(level: EffectLevel): void {
    settings.eightD = level;
    pushSettings(false);
  },

  /**
   * Where 8D's lap is right now — the LFO's phase (radians; pan is
   * `depth × sin(phase)`, -1 left to 1 right), its rate and its width — or
   * null while it is off or nothing is loaded. Read by the 8D scope each
   * frame, so the drawing follows what the ears hear.
   */
  orbitState(): { phase: number; hz: number; depth: number } | null {
    if (!graph?.orbitDepth || !context) return null;
    const now = context.currentTime;
    return {
      phase:
        orbitPhase.phase + 2 * Math.PI * orbitPhase.hz * (now - orbitPhase.at),
      hz: orbitPhase.hz,
      depth: graph.orbitDepth.gain.value,
    };
  },

  /** Next Room's level — the wall's depth, 'off' being the exact bypass. */
  setNextRoom(level: EffectLevel): void {
    settings.nextRoom = level;
    pushSettings(false);
  },

  /** Echo's level — how loud the repeats are, 'off' removing the convolver. */
  setEcho(level: EffectLevel): void {
    settings.echo = level;
    pushSettings(false);
  },

  /** Reverb's level — the room's size, sharing the echo's convolver. */
  setReverb(level: EffectLevel): void {
    settings.reverb = level;
    pushSettings(false);
  },

  /** Bass Boost's level — the shelf, with the limiter wired while it is on. */
  setBass(level: EffectLevel): void {
    settings.bass = level;
    pushSettings(false);
  },

  /**
   * AUTO DJ'S SOFT LANDING: the next sound to load comes in over `seconds`
   * rather than at full level on its first sample, so a cut lands as a
   * mix-in instead of a jolt. One-shot — the load after it is unaffected.
   */
  fadeInNextLoad(seconds: number): void {
    pendingFadeS = Math.max(0, seconds);
  },

  /**
   * AUTO DJ'S LEVELLER: the whole output set to `db` (never above 0 — it
   * only ever takes level away, so it can never clip), sliding there over
   * `seconds`. Rides the last node, after every trim. Survives a graph
   * rebuild, so a cut lands at the level the set is at. 0 dB off Auto DJ.
   */
  /** The level `setLevelDb` last asked for, linear. */
  levelLinear(): number {
    return outputLevel;
  },

  setLevelDb(db: number, seconds: number): void {
    outputLevel = dbToLinear(Math.min(0, db));
    if (!graph || !context) return;
    const gain = graph.fade.gain;
    const now = context.currentTime;
    // A load still fading in keeps its ramp; the new level follows it.
    if (now < fadeUntil) {
      gain.linearRampToValueAtTime(
        outputLevel,
        fadeUntil + Math.max(0.01, seconds),
      );
      return;
    }
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(outputLevel, now + Math.max(0.01, seconds));
  },

  // --- Transport (delegates to the streaming <Audio> handle) ---------------
  // A plain play or pause is INSTANT and puts the gate back to unity: every
  // other caller (a load, a seek, a clip's end) wants the sound exactly there.
  //
  // EVERY PLAY GOES THROUGH `wakeContext` FIRST — see `sleepContext`. While
  // the context is awake that is synchronous, so a seek-then-play keeps its
  // order; asleep, the play lands once the engine has restarted.
  play(): void {
    cancelSoftPause();
    cancelSleep();
    transportGeneration += 1;
    const generation = transportGeneration;
    const start = () => {
      if (generation !== transportGeneration) return;
      if (graph && context) {
        graph.gate.gain.cancelScheduledValues(context.currentTime);
        graph.gate.gain.setValueAtTime(1, context.currentTime);
      }
      handle?.play();
    };
    if (!contextAsleep) {
      start();
      return;
    }
    void wakeContext().then(awake => {
      if (awake) start();
      else onWakeFailed?.();
    });
  },
  pause(): void {
    cancelSoftPause();
    transportGeneration += 1;
    handle?.pause();
    scheduleSleep();
  },
  /**
   * The person's own pause: the sound fades out, THEN the element pauses —
   * so the playhead stops where the fade ended, and whatever room the sound
   * is in rings out after it. A play inside the fade turns it back around.
   */
  softPause(): void {
    transportGeneration += 1;
    if (!graph || !context) {
      handle?.pause();
      scheduleSleep();
      return;
    }
    cancelSoftPause();
    rampGate(0, SOFT_TRANSPORT_SECONDS);
    softPauseTimer = setTimeout(() => {
      softPauseTimer = null;
      handle?.pause();
      scheduleSleep();
    }, SOFT_TRANSPORT_SECONDS * 1000);
  },
  /** The person's own play: the element starts and the sound fades in. */
  softPlay(): void {
    cancelSleep();
    transportGeneration += 1;
    const generation = transportGeneration;
    if (!graph || !context) {
      void wakeContext().then(awake => {
        if (generation !== transportGeneration) return;
        if (awake) handle?.play();
        else onWakeFailed?.();
      });
      return;
    }
    // Still inside a fade-out: the element never paused and the context never
    // slept, so the fade simply turns around.
    if (softPauseTimer !== null) {
      cancelSoftPause();
      rampGate(1, SOFT_TRANSPORT_SECONDS);
      return;
    }
    const start = () => {
      if (generation !== transportGeneration || !graph || !context) return;
      graph.gate.gain.cancelScheduledValues(context.currentTime);
      graph.gate.gain.setValueAtTime(0, context.currentTime);
      handle?.play();
      rampGate(1, SOFT_TRANSPORT_SECONDS);
    };
    if (!contextAsleep) {
      start();
      return;
    }
    void wakeContext().then(awake => {
      if (awake) start();
      else if (generation === transportGeneration) onWakeFailed?.();
    });
  },

  /**
   * ANOTHER APP TOOK THE AUDIO (a call, Siri, YouTube): the system has
   * already stopped the engine underneath us. Pause the element so its state
   * says what is heard, and put the context to sleep NOW — the native context
   * still reports itself running, and only a real suspend makes the next
   * resume restart the engine (see `sleepContext`).
   */
  interrupted(): void {
    cancelSoftPause();
    cancelSleep();
    transportGeneration += 1;
    handle?.pause();
    if (graph && context) {
      graph.gate.gain.cancelScheduledValues(context.currentTime);
      graph.gate.gain.setValueAtTime(1, context.currentTime);
    }
    sleepContext();
  },

  /**
   * For a sound that is not a song's (the trophy chime): awake while it plays,
   * and asleep again after it unless a song is playing by then.
   */
  wake(): Promise<boolean> {
    cancelSleep();
    return wakeContext();
  },
  rest(): void {
    scheduleSleep();
  },

  /** What to do when a play could not wake the engine (the store's reset). */
  onWakeFailed(callback: (() => void) | null): void {
    onWakeFailed = callback;
  },
  seek(seconds: number): void {
    handle?.seekToTime(seconds);
  },

  /** Activate the audio session (playback category, keeps the FG service). */
  activateSession(): Promise<void> {
    return AudioManager.setAudioSessionActivity(true);
  },
};
