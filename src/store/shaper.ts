import { create } from 'zustand';

import { type TranslationKey } from '@/i18n';
import { EQ_BANDS, audioEngine, type EffectLevel } from '@/lib/audioEngine';
import { EQ_PRESETS } from '@/lib/shapeDsp';
import {
  DEFAULT_STYLE_INTENSITY,
  styleSettings,
  type StyleId,
  type StyleIntensity,
} from '@/lib/styles';

import { usePlayerStore } from './player';

// The user's sound-shaping settings — the UI's source of truth. Every setter
// also pushes the change onto the live audio graph so it's heard immediately.
// Settings are global (not per-sound), so shaping carries across the queue.
//
// NOTHING HERE IS PERSISTED, and SAVED SHAPES ARE GONE (2026-08-22). A shape
// was a named config — the curve plus rate and keep-pitch — stored at
// `users/{uid}/shapes` and applied from the Shape sheet; creating and deleting
// them was pulled to make that sheet one thing (presets, EQ, speed, pitch) and
// to stop maintaining a feature nobody had asked for yet. The Firestore
// documents of anyone who saved one are LEFT ALONE — the rules and the
// delete-account sweep still name the subcollection, so old data still gets
// cleaned up on account deletion; nothing reads it. If it comes back after a
// release, the shape of it is in git.

// The curated presets live in `shapeDsp.ts` (pure, so the Auto DJ planner and
// the tests read the same curves); re-exported so every caller keeps its path.
export { EQ_PRESETS };

/**
 * A preset's label — ONE map from id to copy for the Shape sheet on both
 * platforms and the shape summary. The typed `t()` needs literal keys, so the
 * ids are mapped explicitly; `null` for anything that is not a preset id.
 */
export const presetLabel = (
  t: (key: TranslationKey) => string,
  key: string | null,
): string | null => {
  switch (key) {
    case 'flat':
      return t('player.eq.presets.flat');
    case 'bass':
      return t('player.eq.presets.bass');
    case 'vocal':
      return t('player.eq.presets.vocal');
    case 'treble':
      return t('player.eq.presets.treble');
    case 'warm':
      return t('player.eq.presets.warm');
    case 'bright':
      return t('player.eq.presets.bright');
    default:
      return null;
  }
};

/**
 * A graded effect's level label (Echo, Next Room) — one map for the Shape
 * sheet on both platforms, arranged like `presetLabel` for the same reason.
 */
export const levelLabel = (
  t: (key: TranslationKey) => string,
  level: EffectLevel,
): string => {
  switch (level) {
    case 'low':
      return t('player.shape.levels.low');
    case 'medium':
      return t('player.shape.levels.medium');
    case 'high':
      return t('player.shape.levels.high');
    default:
      return t('player.shape.levels.off');
  }
};

/**
 * A Style's label — the same arrangement as `presetLabel`, because the typed
 * `t()` needs literal keys. `null` (no Style) reads Original, and `'custom'`
 * (a Style whose controls were then moved by hand) reads Custom.
 */
export const styleLabel = (
  t: (key: TranslationKey) => string,
  style: StyleId | 'custom' | null,
): string => {
  switch (style) {
    case 'slowed':
      return t('player.style.slowed');
    case 'ultraSlowed':
      return t('player.style.ultraSlowed');
    case 'spedUp':
      return t('player.style.spedUp');
    case 'custom':
      return t('player.shape.custom');
    default:
      return t('player.style.original');
  }
};

/** A band's gain as the Shape sheet prints it — signed, whole dB. */
export const dbLabel = (db: number): string => (db > 0 ? `+${db}` : `${db}`);

type ShaperState = {
  gains: number[]; // per-band, dB
  activePreset: string | null; // i18nKey while gains match a preset, else null
  /**
   * Next Room — the sound heard through a wall, graded by level ('off' plus
   * three depths — see `NEXT_ROOM_LEVELS` in `shapeDsp.ts`; it was a boolean
   * until 2026-09-25). It lives HERE rather than in
   * the player store, beside `rate` and `keepPitch`, because it is shaping: it
   * is applied by `audioEngine`, it is what the Shape summary reports, and it
   * is user-scoped in exactly the way the curve is (see `reset`). The two in
   * the player store are there because the TRANSPORT reads them — a rate is
   * published to the system now-playing session, and a wall is not.
   */
  nextRoom: EffectLevel;
  /**
   * Echo — the repeats, graded by level ('off' plus three depths — see
   * `ECHO_LEVELS`). It is INDEPENDENT of `nextRoom`
   * rather than exclusive with it (Juan's call, 2026-09-17): the two act on
   * different axes, a wall on frequency and repeats on time, and a party down a
   * hallway genuinely has both. A control that silently moves another one is
   * a rule you can only learn by watching it happen.
   */
  echo: EffectLevel;
  /**
   * Reverb — the room behind the sound, graded by level (`REVERB_LEVELS`). It
   * shares Echo's convolver (`spaceImpulse`) and is as independent of it as
   * Echo is of Next Room.
   */
  reverb: EffectLevel;
  /** Bass Boost — a low shelf into a soft limiter (`BASS_BOOST_LEVELS`). */
  bass: EffectLevel;
  /** 8D Audio — the sound circling the head (`EIGHT_D_LEVELS`). */
  eightD: EffectLevel;
  /**
   * The Style the sound is in (`lib/styles.ts`): a named speed edit that set
   * the speed and the pitch switch. `null` is no Style; `'custom'` is a Style
   * whose speed or pitch was then moved by hand, so the row stops claiming a
   * recipe the sound no longer follows. The add-ons stack on it untouched.
   */
  style: StyleId | 'custom' | null;
  /** How strong the Style is — kept across picks, like the Form's own rows. */
  styleIntensity: StyleIntensity;
  /**
   * The tempo the current Style was last fitted to (`styleSettings`), so a
   * change of intensity keeps the same song's fit.
   */
  styleBpm: number | null;
  setBandGain: (index: number, db: number) => void;
  applyPreset: (i18nKey: string) => void;
  /**
   * A whole curve at once — the Auto DJ's lever. A build sweeps all five
   * bands a step per beat, and five `setBandGain`s would be five pushes and
   * five trim recomputations for one move.
   */
  applyGains: (gains: number[]) => void;
  setNextRoom: (level: EffectLevel) => void;
  setEcho: (level: EffectLevel) => void;
  setReverb: (level: EffectLevel) => void;
  setBass: (level: EffectLevel) => void;
  setEightD: (level: EffectLevel) => void;
  /**
   * Put the sound in a Style — or back to Original with `null`, which returns
   * the speed and the pitch switch to their defaults and leaves every add-on
   * where it is. `bpm` is the playing sound's
   * tempo when it is already known; `StyleDirector` refits it when it lands.
   */
  applyStyle: (style: StyleId | null, bpm?: number | null) => void;
  setStyleIntensity: (intensity: StyleIntensity) => void;
  /** The playing sound's tempo is known (or changed with the sound): refit. */
  refitStyle: (bpm: number | null) => void;
  /**
   * The speed or the pitch switch was moved by hand: the row reads Custom. Called by
   * the Shape sheet's own handlers, never by the engine or the Auto DJ.
   */
  leaveStyle: () => void;
  /**
   * The Equalizer and the five effects off, all at once. The speed, the pitch
   * switch and the Style stay: Original is what puts those back.
   */
  clearEffects: () => void;
  /** Back to flat — sign-out and account wipe. See `reset` below. */
  reset: () => void;
};

const flat = (): number[] => EQ_BANDS.map(() => 0);
const sameGains = (a: number[], b: number[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);
/** The preset a curve is, or null for one drawn by hand. */
export const matchPreset = (gains: number[]): string | null =>
  EQ_PRESETS.find(preset => sameGains(preset.gains, gains))?.i18nKey ?? null;

export const useShaperStore = create<ShaperState>()((set, get) => ({
  gains: flat(),
  activePreset: 'flat',
  nextRoom: 'off',
  echo: 'off',
  reverb: 'off',
  bass: 'off',
  eightD: 'off',
  style: null,
  styleIntensity: DEFAULT_STYLE_INTENSITY,
  styleBpm: null,

  setBandGain: (index, db) => {
    const gains = get().gains.slice();
    gains[index] = db;
    // Hand-tweaking a band leaves whatever preset was applied.
    set({ gains, activePreset: matchPreset(gains) });
    audioEngine.setBandGain(index, db);
  },

  setNextRoom: level => {
    set({ nextRoom: level });
    audioEngine.setNextRoom(level);
  },

  setEcho: level => {
    set({ echo: level });
    audioEngine.setEcho(level);
  },

  setReverb: level => {
    set({ reverb: level });
    audioEngine.setReverb(level);
  },

  setBass: level => {
    set({ bass: level });
    audioEngine.setBass(level);
  },

  setEightD: level => {
    set({ eightD: level });
    audioEngine.setEightD(level);
  },

  applyStyle: (style, bpm = null) => {
    const player = usePlayerStore.getState();
    if (style === null) {
      // ORIGINAL: the speed and the pitch switch back to their defaults. No
      // add-on — Reverb, Bass Boost, 8D, Echo, Next Room, the EQ — is a
      // Style's to clear, because none of them is a Style's to set.
      set({ style: null, styleBpm: null });
      if (player.rate !== 1) player.setRate(1);
      if (!player.keepPitch) player.setKeepPitch(true);
      return;
    }
    const settings = styleSettings(style, get().styleIntensity, bpm);
    set({ style, styleBpm: bpm });
    if (player.rate !== settings.rate) player.setRate(settings.rate);
    if (player.keepPitch !== settings.keepPitch)
      player.setKeepPitch(settings.keepPitch);
  },

  setStyleIntensity: intensity => {
    set({ styleIntensity: intensity });
    const { style, styleBpm } = get();
    if (style !== null && style !== 'custom') get().applyStyle(style, styleBpm);
  },

  refitStyle: bpm => {
    const { style, styleIntensity } = get();
    if (style === null || style === 'custom') return;
    set({ styleBpm: bpm });
    // ONLY THE RATE MOVES: the tempo is all a refit knows about, and the rest
    // of the recipe is already standing.
    const { rate } = styleSettings(style, styleIntensity, bpm);
    const player = usePlayerStore.getState();
    if (player.rate !== rate) player.setRate(rate);
  },

  leaveStyle: () => {
    const { style } = get();
    if (style !== null && style !== 'custom') set({ style: 'custom' });
  },

  applyPreset: i18nKey => {
    const preset = EQ_PRESETS.find(entry => entry.i18nKey === i18nKey);
    if (!preset) return;
    const gains = [...preset.gains];
    set({ gains, activePreset: i18nKey });
    audioEngine.apply(gains);
  },

  applyGains: next => {
    const gains = [...next];
    set({ gains, activePreset: matchPreset(gains) });
    audioEngine.apply(gains);
  },

  clearEffects: () => {
    const gains = flat();
    set({
      gains,
      activePreset: 'flat',
      nextRoom: 'off',
      echo: 'off',
      reverb: 'off',
      bass: 'off',
      eightD: 'off',
    });
    // Every level passed: `apply` leaves alone what it is not given.
    audioEngine.apply(gains, 'off', 'off', 'off', 'off');
    audioEngine.setEightD('off');
  },

  /**
   * THE CURVE IS USER-SCOPED, AND FORGETTING THAT HANDED SOMEONE ELSE'S
   * TROPHY OUT.
   *
   * Nothing here is persisted, so this survives only until the process dies —
   * but a sign-out and sign-in inside one session is exactly the window that
   * matters. `useTrophyTriggers` awards `first-shape` on
   * `rate !== 1 || gains.some(gain => gain !== 0)`, and the two halves of that
   * test were cleaned up differently: `rate` lives in the player store, which
   * the auth listener already reset, while `gains` lives here and was reset by
   * nobody. So account A dragged a band or picked a preset, signed out, and
   * account B was awarded First Shape off A's activity the moment its trophies
   * hydrated. Same class as the two persisted counters in 0f5260d and Topper's
   * recent searches — a device-local cache is not a device-local FACT.
   *
   * `audioEngine.apply` rather than a bare `set`, because the engine keeps its
   * OWN copy of the curve (`settings.gains`, module scope, so a freshly built
   * graph inherits the current shaping) and that copy is just as user-scoped.
   * It is safe with no graph standing: `apply` writes the module settings
   * before `pushSettings` returns early.
   *
   * IT WAS DELETED FOR HAVING NO CALLERS six hours before the sibling resets
   * were added (1bd1895, then 0f5260d) — the two passes crossed, and "uncalled"
   * turned out to mean "missing a call site" rather than "dead".
   */
  reset: () => {
    get().clearEffects();
    set({
      style: null,
      styleIntensity: DEFAULT_STYLE_INTENSITY,
      styleBpm: null,
    });
  },
}));
