import { useEffect, useSyncExternalStore } from 'react';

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
import type { ActiveAutoDjMode, DjSpeed, DjState } from '@app/lib/autoDj/plan';
import { pickSet } from '@app/lib/autoDj/setLibrary';

import { djFx, preloadDjFx } from './djFx';
import type { Sound } from './library';
import {
  applyGains,
  cueSound,
  playerState,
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
} from './player';

/**
 * AUTO DJ ON THE WEB — the app's `store/autoDj.ts`, `lib/autoDj/songMap.ts`
 * and `AutoDjDirector` in one module. The sets, the planner and the director
 * itself are the app's own (`lib/autoDj/*`, imported, never copied). Read
 * those for the why; this file only says where the web differs.
 */

// ── The state ──────────────────────────────────────────────────────────────

type Snapshot = Omit<DjState, 'speed'>;

export type AutoDjState = {
  on: boolean;
  /** Kept while he is off, so the next start plays the way the last one did. */
  mode: ActiveAutoDjMode;
  status: 'idle' | 'preparing' | 'mixing';
  /** The set that is playing (or about to), null until the first one. */
  setId: number | null;
  stage: DjStage | null;
  /** The edit the speed belongs to right now. */
  speed: DjSpeed;
  /** Sounds read so far, out of `total` in the library. */
  ready: number;
  total: number;
  snapshot: Snapshot | null;
};

const IDLE = {
  on: false,
  status: 'idle' as const,
  stage: null,
  speed: 'original' as const,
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

export const useAutoDj = <T>(select: (s: AutoDjState) => T): T =>
  useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => select(dj),
  );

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
  const { gains, nextRoom, echo, reverb, bass, eightD, rate, keepPitch } =
    playerState();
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
    },
  });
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
  if (rate !== undefined && rate !== now.rate) setRate(rate);
  if (keepPitch !== undefined && keepPitch !== now.keepPitch)
    setKeepPitch(keepPitch);
};

/**
 * Off. From his own Stop the shape goes back (`restore`); from any other
 * control the person has taken the controls back, and the sound stays where
 * it is — snapping it back under their hand would undo the move just made.
 */
export const stopAutoDj = ({ restore }: { restore: boolean }) => {
  const { snapshot } = dj;
  setDj(IDLE);
  if (restore && snapshot) applyShape(snapshot);
};

/** A control moved by hand: the DJ lets go, the move stands. */
export const byHand =
  <A extends unknown[]>(action: (...args: A) => void) =>
  (...args: A) => {
    if (dj.on) stopAutoDj({ restore: false });
    action(...args);
  };

// ── The song map: decode once, keep the JSON ───────────────────────────────

/**
 * The app decodes the mirrored mp3 at the analysis rate; a browser does the
 * same by decoding through an OfflineAudioContext AT that rate — decodeAudioData
 * resamples to its context's rate. Each sound is fetched once, then its map
 * — small JSON — is kept in localStorage.
 */
const MAP_KEY = 'soundshaper.songmap.v2.';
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
      Array.isArray(parsed.bars) &&
      Array.isArray(parsed.bass) &&
      Array.isArray(parsed.bright)
      ? parsed
      : null;
  } catch {
    return null;
  }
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
  return analyzeSamples(buffer.getChannelData(0), buffer.sampleRate);
};

const getSongMap = (sound: Sound): Promise<SongMap | null> => {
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

const deck: Deck<Sound> = {
  state: playerState,
  subscribe: listener => {
    let previous = playerState();
    const unsubscribe = subscribePlayer(() => {
      const now = playerState();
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
  seek,
  cue: (sound, atS) => void cueSound(sound, atS),
  apply: applyShape,
  shape: playerState,
  setLevelDb: (db, rampS) => audioEngine.setLevelDb(db, rampS),
  fadeInNextLoad: seconds => audioEngine.fadeInNextLoad(seconds),
  fx: { preload: preloadDjFx, play: djFx.play, stopAll: djFx.stopAll },
};

const report: DjReport = {
  status: status => setDj({ status }),
  progress: (ready, total) => setDj({ ready, total }),
  speed: speed => {
    if (dj.speed !== speed) setDj({ speed });
  },
  stage: stage => {
    if (stage) {
      remember(stage.setId);
      setDj({ stage, setId: stage.setId });
    } else setDj({ stage });
  },
};

/** Mount once in the signed-in app: the DJ runs whatever is open. */
export const useAutoDjDirector = () => {
  const on = useAutoDj(s => s.on);
  const mode = useAutoDj(s => s.mode);
  useEffect(() => {
    const { setId } = dj;
    if (!on || setId === null) return;
    const director = runDirector({ deck, mode, setId, report });
    onPick = director.playSet;
    return () => {
      onPick = null;
      director.stop(!dj.on);
    };
  }, [on, mode]);
  // Signing out (unmounting) leaves nothing on.
  useEffect(() => resetAutoDj, []);
};
