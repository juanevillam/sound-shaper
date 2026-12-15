import { useSyncExternalStore } from 'react';

import { audioEngine } from '@app/lib/audioEngine';
import {
  isRepeatMode,
  nextClip,
  type ClipRange,
  type RepeatMode,
} from '@app/lib/clipQueue';
import { snapRate } from '@app/lib/player';
import { EQ_PRESETS, type EffectLevel } from '@app/lib/shapeDsp';
import {
  DEFAULT_STYLE_INTENSITY,
  isStyleId,
  styleSettings,
  type StyleId,
  type StyleIntensity,
} from '@app/lib/styles';

import { forgetMemberSince } from './account';
import { autoDjState } from './autoDj';
import { forgetClips, getClipsOfSounds, knownClips } from './clips';
import { thumbUrl } from './lib/thumbUrl';
import type { Sound } from './library';
import { asHandle, type AudioTagHandle } from './shims/audio-api';
import { bankSoundDuration } from './sounds';
import { forgetWaveforms } from './waveform';

/**
 * THE WEB'S PLAYER STORE — the app's `store/player.ts` and `store/shaper.ts`
 * in one small module, driving the app's own `audioEngine`. One media element
 * per sound, as the app has one <Audio> per load: `createMediaElementSource`
 * takes an element once, and the engine builds a fresh graph for each.
 */
export type PlayerState = {
  /** The library, in grid order — what next and previous walk. */
  queue: Sound[];
  current: Sound | null;
  /** True once `current` has been loaded into an element. */
  loaded: boolean;
  playing: boolean;
  position: number;
  duration: number;
  rate: number;
  keepPitch: boolean;
  gains: number[];
  echo: EffectLevel;
  nextRoom: EffectLevel;
  reverb: EffectLevel;
  bass: EffectLevel;
  eightD: EffectLevel;
  /**
   * The Style the speed and the pitch are in; `'custom'` once either of them
   * was then moved by hand, null for none. See the app's `store/shaper.ts`.
   */
  style: StyleId | 'custom' | null;
  /** Kept across picks. */
  styleIntensity: StyleIntensity;
  /** The tempo the Style was last fitted to. */
  styleBpm: number | null;
  /** The clip that is sounding, or parked on: its end stops or repeats. */
  activeClip: (ClipRange & { soundId: string; once?: boolean }) | null;
  repeat: RepeatMode;
  /** Bumps on every load — how Auto DJ tells its own cuts from a person's. */
  loadNonce: number;
  /** Bumps on every discontinuous playhead move so Media Session re-syncs. */
  seekNonce: number;
};

const REPEAT_KEY = 'soundshaper.clipRepeat';

const storedRepeat = (): RepeatMode => {
  try {
    const value = localStorage.getItem(REPEAT_KEY);
    return isRepeatMode(value) ? value : 'off';
  } catch {
    return 'off';
  }
};

const FLAT = EQ_PRESETS[0].gains;

const initial: PlayerState = {
  queue: [],
  current: null,
  loaded: false,
  playing: false,
  position: 0,
  duration: 0,
  rate: 1,
  keepPitch: true,
  gains: [...FLAT],
  echo: 'off',
  nextRoom: 'off',
  reverb: 'off',
  bass: 'off',
  eightD: 'off',
  style: null,
  styleIntensity: DEFAULT_STYLE_INTENSITY,
  styleBpm: null,
  activeClip: null,
  repeat: 'off',
  loadNonce: 0,
  seekNonce: 0,
};

let state: PlayerState = { ...initial, repeat: storedRepeat() };
const listeners = new Set<() => void>();
let element: AudioTagHandle | null = null;
let frame = 0;

// ── Media Session API (Lock Screen / Control Center / Dynamic Island / media keys) ──

const NOW_PLAYING_ART_WIDTH = 600;
let mediaControlsWired = false;
let lastMetadataKey = '';

const wireMediaSessionControls = () => {
  if (
    mediaControlsWired ||
    typeof navigator === 'undefined' ||
    !('mediaSession' in navigator)
  ) {
    return;
  }
  mediaControlsWired = true;
  const ms = navigator.mediaSession;
  const safeSet = (
    action: MediaSessionAction,
    handler: MediaSessionActionHandler | null,
  ) => {
    try {
      ms.setActionHandler(action, handler);
    } catch {
      // Unsupported action in this browser.
    }
  };

  safeSet('play', () => {
    if (!state.playing) void toggle();
  });
  safeSet('pause', () => pause());
  safeSet('previoustrack', () => previous());
  safeSet('nexttrack', () => next());
  safeSet('seekto', details => {
    if (
      typeof details.seekTime === 'number' &&
      Number.isFinite(details.seekTime)
    )
      seek(details.seekTime);
  });
  // Disable ±15s skip slots so iOS Lock Screen / Dynamic Island draws prev/next
  // tracks, matching `NowPlayingBridge.tsx` (`REMOTE_CONTROLS`).
  safeSet('seekbackward', null);
  safeSet('seekforward', null);
};

const syncMediaSessionPosition = () => {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator))
    return;
  const ms = navigator.mediaSession;
  if (typeof ms.setPositionState !== 'function') return;
  if (!state.current || !state.loaded) {
    try {
      ms.setPositionState();
    } catch {
      // Ignore clear error.
    }
    return;
  }
  const duration =
    state.duration > 0
      ? state.duration
      : (state.current.durationMs ?? 0) / 1000;
  if (!(duration > 0) || !Number.isFinite(duration)) return;
  const position = Math.max(0, Math.min(duration, state.position));
  try {
    ms.setPositionState({
      duration,
      playbackRate: state.playing ? state.rate : 1,
      position,
    });
  } catch {
    // Ignore transient range mismatches while loading.
  }
};

const syncMediaSession = () => {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator))
    return;
  wireMediaSessionControls();
  const ms = navigator.mediaSession;
  const cur = state.current;

  if (!cur) {
    ms.metadata = null;
    ms.playbackState = 'none';
    lastMetadataKey = '';
    syncMediaSessionPosition();
    return;
  }

  const metaKey = `${cur.id}|${cur.name}|${cur.artist}|${cur.artUrl}`;
  if (metaKey !== lastMetadataKey && typeof MediaMetadata !== 'undefined') {
    lastMetadataKey = metaKey;
    ms.metadata = new MediaMetadata({
      title: cur.name,
      ...(cur.artist ? { artist: cur.artist } : {}),
      artwork: cur.artUrl
        ? [
            {
              src: thumbUrl(cur.artUrl, NOW_PLAYING_ART_WIDTH),
              sizes: '600x600',
              type: 'image/jpeg',
            },
          ]
        : [
            {
              src: '/icons/icon-512.png',
              sizes: '512x512',
              type: 'image/png',
            },
          ],
    });
  }

  ms.playbackState = state.playing ? 'playing' : 'paused';
  syncMediaSessionPosition();
};

const set = (patch: Partial<PlayerState>) => {
  const prev = state;
  state = { ...state, ...patch };
  listeners.forEach(listener => listener());
  if (
    prev.current !== state.current ||
    prev.loaded !== state.loaded ||
    prev.playing !== state.playing ||
    prev.rate !== state.rate ||
    prev.duration !== state.duration ||
    prev.seekNonce !== state.seekNonce
  ) {
    syncMediaSession();
  }
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const usePlayer = <T>(select: (s: PlayerState) => T): T =>
  useSyncExternalStore(subscribe, () => select(state));

/** For watchers outside React — the trophies' listening clock. */
export const subscribePlayer = subscribe;
export const playerState = () => state;

/** Where the element is this instant, in seconds, or null with none. */
export const playheadS = (): number | null => element?.currentTime ?? null;

const syncTick = () => {
  if (element) set({ position: element.currentTime });
  const clip = state.activeClip;
  if (
    clip &&
    element &&
    !clipEnding &&
    element.currentTime * 1000 >= clip.endMs
  )
    void clipEnded(clip);
};

// The playhead follows the element every frame while it plays, so the
// scrubber moves smoothly rather than in timeupdate's four steps a second.
const follow = () => {
  cancelAnimationFrame(frame);
  const tick = () => {
    frame = 0;
    syncTick();
    if (
      state.playing &&
      (typeof document === 'undefined' || !document.hidden)
    ) {
      frame = requestAnimationFrame(tick);
    }
  };
  if (typeof document === 'undefined' || !document.hidden) {
    frame = requestAnimationFrame(tick);
  }
};

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
    } else if (state.playing && !frame) {
      if (element) set({ position: element.currentTime });
      follow();
    }
  });
}

const release = () => {
  cancelAnimationFrame(frame);
  if (!element) return;
  element.pause();
  element.removeAttribute('src');
  element.load();
  element = null;
  audioEngine.registerHandle(null);
  audioEngine.teardownGraph();
};

const load = (sound: Sound) => {
  release();

  const el = asHandle(new Audio());

  // Cloudinary answers CORS, and Web Audio may only read a cross-origin
  // stream the page asked for anonymously.
  el.crossOrigin = 'anonymous';
  el.preload = 'auto';
  el.src = sound.audioUrl;
  el.playbackRate = state.rate;
  el.preservesPitch = state.keepPitch;
  el.addEventListener('play', () => {
    set({ playing: true });
    follow();
  });
  el.addEventListener('pause', () => set({ playing: false }));
  // When the tab is hidden, rAF is paused; timeupdate keeps clip loops,
  // Auto DJ cues, and listening-time trophies advancing in the background.
  el.addEventListener('timeupdate', () => {
    if (typeof document !== 'undefined' && document.hidden && state.playing) {
      syncTick();
    }
  });
  el.addEventListener('loadedmetadata', () => {
    const duration = Number.isFinite(el.duration) ? el.duration : 0;
    set({ duration });
    const reportedMs = Math.round(duration * 1000);
    const currentSound = state.current?.id === sound.id ? state.current : sound;
    const storedMs = currentSound.durationMs;
    if (
      reportedMs > 0 &&
      (storedMs === null || Math.abs(storedMs - reportedMs) > 1000)
    ) {
      void bankSoundDuration(sound.id, reportedMs);
    }
  });
  el.addEventListener('ended', () => {
    const { on, mode } = autoDjState();
    if (on && mode === 'sound') {
      void cueSound(sound, 0);
      return;
    }
    step(1);
  });

  audioEngine.registerHandle(el);
  audioEngine.buildGraph(el);
  audioEngine.apply(
    state.gains,
    state.nextRoom,
    state.echo,
    state.reverb,
    state.bass,
  );
  audioEngine.setEightD(state.eightD);
  element = el;
  set({
    current: sound,
    loaded: true,
    position: 0,
    duration: (sound.durationMs ?? 0) / 1000,
    loadNonce: state.loadNonce + 1,
  });
};

/**
 * Load `sound` and start it at `startS` — how Auto DJ cuts to the next
 * stretch of its set. Leaves the queue alone, as the app's `cueSound` does.
 */
export const cueSound = async (sound: Sound, startS: number) => {
  set({ activeClip: null });
  load(sound);
  if (element) element.currentTime = startS;
  set({ position: startS, seekNonce: state.seekNonce + 1 });
  await start();
};

/** Keep the queue in step with the library, as the app's `syncLibrary` does. */
export const syncLibrary = (sounds: Sound[]) => {
  const current = state.current
    ? (sounds.find(s => s.id === state.current?.id) ?? null)
    : null;

  // The playing sound was deleted elsewhere: stop rather than play a ghost.
  if (state.current && !current) {
    release();
    set({
      queue: sounds,
      current: sounds[0] ?? null,
      loaded: false,
      playing: false,
      position: 0,
    });
    return;
  }

  // Nothing chosen yet: the banner parks on the first sound, as the app's
  // idle banner does.
  set({ queue: sounds, current: current ?? sounds[0] ?? null });
};

const start = async () => {
  // A browser starts its audio context only from a gesture — the tap that
  // got here.
  await audioEngine.getContext().resume();
  await element?.play().catch(() => set({ playing: false }));
};

export const playSound = async (sound: Sound): Promise<void> => {
  if (state.loaded && state.current?.id === sound.id) return toggle();
  set({ activeClip: null });
  load(sound);
  await start();
};

export const pause = () => element?.pause();

/** Load a sound without playing it — the editor needs its element to scrub. */
export const cue = (sound: Sound) => {
  if (!state.loaded || state.current?.id !== sound.id) {
    set({ activeClip: null });
    load(sound);
  }
};

export const toggle = async (): Promise<void> => {
  if (!state.current) return;
  if (!state.loaded) return playSound(state.current);
  if (state.playing) element?.pause();
  else {
    // A clip parked on its start plays again from there, as the app's does.
    const clip = state.activeClip;
    if (clip && element && element.currentTime * 1000 >= clip.endMs - 50)
      element.currentTime = clip.startMs / 1000;
    await start();
  }
};

const step = (by: 1 | -1) => {
  const { queue, current } = state;

  if (!queue.length) return;

  const index = queue.findIndex(s => s.id === current?.id);
  const next = queue[(index + by + queue.length) % queue.length];

  set({ activeClip: null });
  load(next);
  void start();
};

export const next = () => step(1);

/** Previous restarts the sound past its first three seconds, as Music does. */
export const previous = () => {
  if (element && element.currentTime > 3) return seek(0);
  step(-1);
};

export const seek = (seconds: number) => {
  if (!element) return;
  // A scrub is a manual move, and a manual move ends a clip run.
  set({ activeClip: null });
  element.currentTime = seconds;
  set({ position: seconds, seekNonce: state.seekNonce + 1 });
};

// ── The Shape ───────────────────────────────────────────────────────────

export const presetOf = (gains: number[]): string =>
  EQ_PRESETS.find(p => p.gains.every((g, i) => g === gains[i]))?.i18nKey ??
  'custom';

export const setPreset = (key: string) => {
  const preset = EQ_PRESETS.find(p => p.i18nKey === key);

  if (!preset) return;
  audioEngine.apply(preset.gains);
  set({ gains: [...preset.gains] });
};

/** A whole curve at once — Auto DJ's lever, one push for five bands. */
export const applyGains = (gains: number[]) => {
  audioEngine.apply(gains);
  set({ gains: [...gains] });
};

export const setBand = (index: number, db: number) => {
  audioEngine.setBandGain(index, db);
  set({ gains: state.gains.map((g, i) => (i === index ? db : g)) });
};

/**
 * SAFARI CAN FREEZE ON A SPEED CHANGE. Within about a second of a seek, which
 * is how DJ Juan starts, a new `playbackRate` stops the sound where it is, with
 * the element still saying it plays (measured: 4 times in 4). `play()` starts
 * it again, but only once it has stopped, so it is looked at after each change.
 */
const CHECK_MS = 250;
let checks: ReturnType<typeof setTimeout> | undefined;
const keepGoing = (left = 4) => {
  clearTimeout(checks);
  const el = element;
  if (!el || el.paused || !left) return;
  const was = el.currentTime;
  checks = setTimeout(() => {
    if (el !== element || el.paused) return;
    if (el.currentTime === was && !el.seeking) void el.play().catch(() => {});
    keepGoing(left - 1);
  }, CHECK_MS);
};

export const setRate = (rate: number) => {
  const snapped = snapRate(rate);

  if (element) element.playbackRate = snapped;
  set({ rate: snapped });
  keepGoing();
};

export const setKeepPitch = (keepPitch: boolean) => {
  if (element) element.preservesPitch = keepPitch;
  set({ keepPitch });
};

export const setEcho = (level: EffectLevel) => {
  audioEngine.setEcho(level);
  set({ echo: level });
};

export const setNextRoom = (level: EffectLevel) => {
  audioEngine.setNextRoom(level);
  set({ nextRoom: level });
};

export const setReverb = (level: EffectLevel) => {
  audioEngine.setReverb(level);
  set({ reverb: level });
};

export const setBass = (level: EffectLevel) => {
  audioEngine.setBass(level);
  set({ bass: level });
};

export const setEightD = (level: EffectLevel) => {
  audioEngine.setEightD(level);
  set({ eightD: level });
};

/**
 * The Equalizer and the five effects off, all at once. The speed, the pitch and
 * the Style stay: Original is what puts those back.
 */
export const clearEffects = () => {
  // Every level passed: `apply` leaves alone what it is not given.
  audioEngine.apply(FLAT, 'off', 'off', 'off', 'off');
  audioEngine.setEightD('off');
  set({
    gains: [...FLAT],
    echo: 'off',
    nextRoom: 'off',
    reverb: 'off',
    bass: 'off',
    eightD: 'off',
  });
};

// ── Styles: the app's `store/shaper.ts`, on this store ─────────────────

const applyRecipe = ({
  rate,
  keepPitch,
}: {
  rate: number;
  keepPitch: boolean;
}) => {
  // The pitch first: Safari takes the pair better that way (`keepGoing`).
  if (state.keepPitch !== keepPitch) setKeepPitch(keepPitch);
  if (state.rate !== rate) setRate(rate);
};

/**
 * Put the sound in a Style, or back to Original with null: the speed and the
 * pitch go to their defaults and every add-on stays. `bpm` is the playing
 * sound's tempo when it is known; `useStyleDirector` refits it when it lands.
 */
export const applyStyle = (style: StyleId | null, bpm: number | null) => {
  set({ style, styleBpm: style && bpm });
  applyRecipe(
    style
      ? styleSettings(style, state.styleIntensity, bpm)
      : { rate: 1, keepPitch: true },
  );
};

export const setStyleIntensity = (styleIntensity: StyleIntensity) => {
  set({ styleIntensity });
  if (isStyleId(state.style)) applyStyle(state.style, state.styleBpm);
};

/** The playing sound's tempo is known, or changed with the sound. */
export const refitStyle = (bpm: number | null) => {
  if (!isStyleId(state.style)) return;
  set({ styleBpm: bpm });
  // Only the rate: the rest of the recipe is already standing.
  const { rate } = styleSettings(state.style, state.styleIntensity, bpm);
  if (state.rate !== rate) setRate(rate);
};

/** The speed or the pitch was moved by hand: the row reads Custom. */
export const leaveStyle = () => {
  if (isStyleId(state.style)) set({ style: 'custom' });
};

/** The Style's name back, with the shape it was taken away with. */
export const restoreStyle = (style: PlayerState['style']) => {
  if (state.style !== style) set({ style });
};

// ── Clips ───────────────────────────────────────────────────────────────

let clipEnding = false;

/** Move the playhead without ending a run — the editor's scrub and skips. */
export const scrubTo = (seconds: number) => {
  if (!element) return;
  element.currentTime = seconds;
  set({ position: seconds, seekNonce: state.seekNonce + 1 });
};

/** Play a clip: from its start, to its end, then whatever Repeat says. */
export const playClip = async (
  soundId: string,
  clip: ClipRange,
  /**
   * The editor's preview: `from` starts inside the range (the playhead, when
   * it sits there), and `once` ignores Repeat — a range being framed plays
   * once and parks on its start, whatever the Clips sheet is set to.
   */
  { from, once }: { from?: number; once?: boolean } = {},
) => {
  const sound = state.queue.find(s => s.id === soundId);

  if (!sound) return;
  if (!state.loaded || state.current?.id !== soundId) load(sound);
  const at = from ?? clip.startMs / 1000;
  if (element) element.currentTime = at;
  set({
    activeClip: {
      soundId,
      id: clip.id,
      startMs: clip.startMs,
      endMs: clip.endMs,
      once,
    },
    position: at,
    seekNonce: state.seekNonce + 1,
  });
  await start();
};

const clipEnded = async (
  clip: ClipRange & { soundId: string; once?: boolean },
) => {
  clipEnding = true;
  try {
    const libraryOrder = state.queue.map(s => s.id);
    const clipsBySound =
      state.repeat === 'all' && !clip.once
        ? await getClipsOfSounds(libraryOrder)
        : knownClips();
    const upcoming = nextClip({
      clipsBySound,
      current: clip,
      libraryOrder,
      mode: clip.once ? 'off' : state.repeat,
      soundId: clip.soundId,
    });

    // The run may have been ended by hand while the lists were read.
    if (state.activeClip?.id !== clip.id) return;

    if (!upcoming) {
      // Off: the clip played once and parks on its start, ready to replay.
      element?.pause();
      if (element) element.currentTime = clip.startMs / 1000;
      set({
        position: clip.startMs / 1000,
        seekNonce: state.seekNonce + 1,
      });
      return;
    }

    await playClip(upcoming.soundId, upcoming.clip);
  } finally {
    clipEnding = false;
  }
};

export const setRepeat = (repeat: RepeatMode) => {
  try {
    localStorage.setItem(REPEAT_KEY, repeat);
  } catch {
    // Private mode: the choice lasts for this visit.
  }
  set({ repeat });
};

/**
 * Everything the player holds belongs to the person signed in, so signing
 * out stops the sound and forgets the shape — the app's sign-out resets.
 */
export const resetPlayer = () => {
  release();
  clearEffects();
  forgetClips();
  forgetWaveforms();
  forgetMemberSince();
  try {
    localStorage.removeItem(REPEAT_KEY);
  } catch {
    // Nothing stored.
  }
  set({ ...initial, loadNonce: state.loadNonce + 1 });
};
