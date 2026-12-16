import { audioEngine } from '@app/lib/audioEngine';
import {
  ANALYSIS_SAMPLE_RATE,
  analyzeSamples,
  type SongMap,
} from '@app/lib/autoDj/analysis';
import {
  runDirector,
  type Deck,
  type DjReport,
  type DjStage,
} from '@app/lib/autoDj/director';
import type { ActiveAutoDjMode, DjState } from '@app/lib/autoDj/plan';
import { pickSet } from '@app/lib/autoDj/setLibrary';

import { djFx, preloadDjFx } from './djFx';
import { openEar, playingPosition } from './heard';
import type { Sound } from './library';
import {
  applyGains,
  cueSound,
  leaveStyle,
  playerState,
  restoreStyle,
  seek,
  setBass,
  setEcho,
  setEightD,
  setKeepPitch,
  setNextRoom,
  setRate,
  setReverb,
  subscribePlayer,
  toggle,
  type PlayerState,
} from './player';

/**
 * AUTO DJ ON THE WEB — the app's `store/autoDj.ts`, `lib/autoDj/songMap.ts`
 * and `AutoDjDirector` in one module. The sets, the planner and the director
 * itself are the app's own (`lib/autoDj/*`, imported, never copied). Read
 * those for the why; this file only says where the web differs. No React in
 * it (`autoDj.ts` has the hooks): juanevillam.com's player runs it too.
 */

// ── The state ──────────────────────────────────────────────────────────────

type Snapshot = Omit<DjState, 'speed'> & Pick<PlayerState, 'style'>;

export type AutoDjState = {
  on: boolean;
  /** Kept while he is off, so the next start plays the way the last one did. */
  mode: ActiveAutoDjMode;
  status: 'idle' | 'preparing' | 'mixing';
  /** The set that is playing (or about to), null until the first one. */
  setId: number | null;
  stage: DjStage | null;
  /** What the set is doing, or is about to: what his screen prints. */
  look: DjState | null;
  /** Sounds read so far, out of `total` in the library. */
  ready: number;
  total: number;
  /** The person's own shape, from before he took over. */
  snapshot: Snapshot | null;
};

const IDLE = {
  on: false,
  status: 'idle' as const,
  stage: null,
  look: null,
  ready: 0,
  total: 0,
  snapshot: null,
};

let dj: AutoDjState = { ...IDLE, mode: 'sound', setId: null };
const listeners = new Set<() => void>();
/** The running director's own ear for a set picked while it plays. */
let onPick: ((id: number) => void) | null = null;

export const autoDjState = (): AutoDjState => dj;

const setDj = (patch: Partial<AutoDjState>) => {
  dj = { ...dj, ...patch };
  listeners.forEach(listener => listener());
};

export const subscribeAutoDj = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The sets that have played, newest last, so a shuffle finds another. */
let recent: number[] = [];
const remember = (id: number) => {
  if (recent[recent.length - 1] !== id) recent = [...recent.slice(-40), id];
};

/** Play this set: now, if he is mixing; from the top if he is off. */
export const playDjSet = (id: number) => {
  remember(id);
  if (dj.on) {
    setDj({ setId: id });
    onPick?.(id);
    return;
  }
  const {
    gains,
    nextRoom,
    echo,
    reverb,
    bass,
    eightD,
    rate,
    keepPitch,
    style,
  } = playerState();
  setDj({
    on: true,
    setId: id,
    status: 'preparing',
    snapshot: {
      gains: [...gains],
      nextRoom,
      echo,
      reverb,
      bass,
      eightD,
      rate,
      keepPitch,
      style,
    },
  });
  // He moves the speed and the pitch from here on, so the sound is no longer
  // the Style's recipe. Giving the shape back gives its name back too.
  leaveStyle();
};

/** Play one he has not played lately, and say which. */
export const shuffleDjSet = (): number => {
  const { id } = pickSet(Math.random, recent);
  playDjSet(id);
  return id;
};

export const setAutoDjMode = (mode: ActiveAutoDjMode) => setDj({ mode });

/** Move the controls; only what actually changes reaches the engine. */
const applyShape = (patch: Partial<DjState>) => {
  const now = playerState();
  const { gains, nextRoom, echo, reverb, bass, eightD, rate, keepPitch } =
    patch;
  if (gains?.some((g, i) => g !== now.gains[i])) applyGains(gains);
  if (nextRoom !== undefined && nextRoom !== now.nextRoom)
    setNextRoom(nextRoom);
  if (echo !== undefined && echo !== now.echo) setEcho(echo);
  if (reverb !== undefined && reverb !== now.reverb) setReverb(reverb);
  if (bass !== undefined && bass !== now.bass) setBass(bass);
  if (eightD !== undefined && eightD !== now.eightD) setEightD(eightD);
  if (keepPitch !== undefined && keepPitch !== now.keepPitch)
    setKeepPitch(keepPitch);
  // After the pitch: see `keepGoing` in player.ts.
  if (rate !== undefined && rate !== now.rate) setRate(rate);
};

/** Off, and the person's own shape given back. */
export const stopAutoDj = () => {
  const { snapshot } = dj;
  setDj(IDLE);
  if (!snapshot) return;
  applyShape(snapshot);
  restoreStyle(snapshot.style);
};

/**
 * HOW A SHAPE CONTROL IS MOVED BY HAND, as the app's `useShapeHand`.
 *
 * `byHand`: any control takes the shape back from the DJ. He stops, and the
 * person's own shape comes back with the move made on top of it: that shape is
 * what the sheet was showing all along.
 *
 * `ownedByStyle`: a control a Style owns, the speed and the pitch, takes the
 * Style away. The add-ons stack on a Style and never do.
 */
export const byHand =
  <A extends unknown[]>(action: (...args: A) => void) =>
  (...args: A) => {
    if (dj.on) stopAutoDj();
    action(...args);
  };
export const ownedByStyle =
  <A extends unknown[]>(action: (...args: A) => void) =>
  (...args: A) => {
    leaveStyle();
    action(...args);
  };

// ── The song map: decode once, keep the JSON ───────────────────────────────

/**
 * The app decodes the mirrored mp3 at the analysis rate; a browser does the
 * same by decoding through an OfflineAudioContext AT that rate — decodeAudioData
 * resamples to its context's rate. Each sound is fetched once, then its map
 * — small JSON — is kept in localStorage.
 */
const MAP_KEY = 'soundshaper.songmap.v4.';
const memory = new Map<string, Promise<SongMap | null>>();

/**
 * A versioned cache has to DELETE what it superseded, not only refuse to read
 * it — once per visit, as the app's `songMap.ts` does.
 */
let pruned = false;
const pruneOnce = () => {
  if (pruned) return;
  pruned = true;
  try {
    Object.keys(localStorage)
      .filter(
        key =>
          key.startsWith('soundshaper.songmap.') && !key.startsWith(MAP_KEY),
      )
      .forEach(key => localStorage.removeItem(key));
  } catch {
    // Nothing stored.
  }
};

const readCached = (soundId: string): SongMap | null => {
  pruneOnce();
  try {
    const raw = localStorage.getItem(MAP_KEY + soundId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SongMap;
    return parsed.version === 3 &&
      Array.isArray(parsed.sure) &&
      Array.isArray(parsed.bars) &&
      Array.isArray(parsed.bass) &&
      Array.isArray(parsed.bright)
      ? parsed
      : null;
  } catch {
    return null;
  }
};

/**
 * THE iPHONE'S LEAD-IN, in samples at the analysis rate. Its decoder keeps the
 * silence an mp3 begins with and a browser drops it, so the same song starts
 * 51 ms later there, and the analysis, which walks it in fixed steps, read
 * another tempo or another first bar for one song in four. Given this start,
 * 28 of the 29 songs compared agree with the app (2026-12-15), and so does the
 * mix made from them. Found by trying: one sample more and only 26 do.
 */
const LEAD_IN = 563;

const analyzeAsTheApp = (samples: Float32Array): SongMap | null => {
  const led = new Float32Array(LEAD_IN + samples.length);
  led.set(samples, LEAD_IN);
  const map = analyzeSamples(led, ANALYSIS_SAMPLE_RATE);
  const leadS = LEAD_IN / ANALYSIS_SAMPLE_RATE;
  return (
    map && {
      ...map,
      // Back to this browser's own time.
      firstBarS: map.bpm > 0 ? map.firstBarS - leadS : 0,
      durationS: map.durationS - leadS,
    }
  );
};

const compute = async (sound: Sound): Promise<SongMap | null> => {
  const cached = readCached(sound.id);
  if (cached) return cached;

  const bytes = await (
    await fetch(sound.audioUrl, { mode: 'cors', credentials: 'omit' })
  ).arrayBuffer();
  const buffer = await new OfflineAudioContext(
    1,
    1,
    ANALYSIS_SAMPLE_RATE,
  ).decodeAudioData(bytes);
  return analyzeAsTheApp(buffer.getChannelData(0));
};

export const getSongMap = (sound: Sound): Promise<SongMap | null> => {
  const inFlight = memory.get(sound.id);
  if (inFlight) return inFlight;
  const promise = compute(sound).catch(() => null);
  void promise.then(map => {
    if (memory.get(sound.id) !== promise) return;
    if (!map) {
      memory.delete(sound.id);
      return;
    }
    try {
      localStorage.setItem(MAP_KEY + sound.id, JSON.stringify(map));
    } catch {
      // Full or private: the map lives for this visit.
    }
  });
  memory.set(sound.id, promise);
  return promise;
};

/** Sign-out: off, and nothing of the last account's library kept. */
export const resetAutoDj = () => {
  recent = [];
  setDj({ ...IDLE, mode: 'sound', setId: null });
  memory.clear();
  try {
    Object.keys(localStorage)
      .filter(key => key.startsWith(MAP_KEY))
      .forEach(key => localStorage.removeItem(key));
  } catch {
    // Nothing stored.
  }
};

export const forgetSongMap = (soundId: string) => {
  memory.delete(soundId);
  try {
    localStorage.removeItem(MAP_KEY + soundId);
  } catch {
    // Nothing stored.
  }
};

// ── The decks ──────────────────────────────────────────────────────────────

/**
 * HIS HAND FOLLOWS THE MUSIC, NOT `currentTime`, which can be most of a second
 * from it (`heard.ts`): a drop's filter opened off the drop. `shift` is how far
 * apart the two were when last known. Learning it may put the place back a
 * little, and back is a scrub to the director, so it waits there instead.
 */
let place = { key: '', shift: 0, atS: 0 };
const onDeck = (s: PlayerState): PlayerState => {
  const key = `${s.loadNonce}:${s.seekNonce}`;
  if (place.key !== key) place = { key, shift: 0, atS: -Infinity };
  const really = playingPosition();
  if (really !== null) place.shift = s.position - really;
  const atS = s.position - place.shift;
  const back = place.atS - atS;
  place.atS = back > 0 && back < 1 ? place.atS : atS;
  return { ...s, position: place.atS };
};

// Every call into the player is made late: the two modules import each other,
// so whichever loads second does not have the other's functions yet.
const deck: Deck<Sound> = {
  state: () => onDeck(playerState()),
  subscribe: listener => {
    let previous = onDeck(playerState());
    const unsubscribe = subscribePlayer(() => {
      const now = onDeck(playerState());
      const before = previous;
      previous = now;
      listener(now, before);
    });
    return () => {
      unsubscribe();
    };
  },
  library: () => playerState().queue,
  readMap: getSongMap,
  // Parked, nothing is loaded yet: `toggle` loads it, and that is the top.
  playFromTop: () => {
    const { loaded, playing } = playerState();
    if (loaded) seek(0);
    if (!playing) void toggle();
  },
  seek: seconds => seek(seconds),
  cue: (sound, atS) => void cueSound(sound, atS),
  apply: applyShape,
  shape: () => playerState(),
  setLevelDb: (db, rampS) => audioEngine.setLevelDb(db, rampS),
  fadeInNextLoad: seconds => audioEngine.fadeInNextLoad(seconds),
  fx: { preload: preloadDjFx, play: djFx.play, stopAll: djFx.stopAll },
};

const report: DjReport = {
  status: status => setDj({ status }),
  progress: (ready, total) => setDj({ ready, total }),
  look: look => setDj({ look }),
  stage: stage => {
    if (stage) {
      remember(stage.setId);
      setDj({ stage, setId: stage.setId });
    } else setDj({ stage });
  },
};

/**
 * HE RUNS WHILE HE IS ON, whatever screen is open: call once, and the answer
 * stops it. A change is taken up a moment after it is made, so a call that says
 * several things (on, then the Style left) has said them all.
 */
export const directWhileOn = () => {
  let running: { mode: ActiveAutoDjMode; stop: () => void } | null = null;
  let due = false;
  let done = false;

  const halt = () => {
    running?.stop();
    running = null;
  };
  const follow = () => {
    due = false;
    const { mode, on, setId } = dj;
    if (done || (on && running?.mode === mode)) return;
    halt();
    if (!on || setId === null) return;
    const closeEar = openEar();
    const director = runDirector({ deck, mode, setId, report });
    onPick = director.playSet;
    running = {
      mode,
      stop: () => {
        onPick = null;
        director.stop(!dj.on);
        closeEar();
      },
    };
  };

  const unsubscribe = subscribeAutoDj(() => {
    if (due) return;
    due = true;
    queueMicrotask(follow);
  });
  follow();
  return () => {
    done = true;
    unsubscribe();
    halt();
  };
};
