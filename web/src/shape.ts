import { audioEngine } from '@app/lib/audioEngine';
import { snapRate } from '@app/lib/player';
import { EQ_PRESETS, type EffectLevel } from '@app/lib/shapeDsp';
import type { ShapeEffect } from '@app/lib/shapeEffects';
import {
  DEFAULT_STYLE_INTENSITY,
  isStyleId,
  styleSettings,
  type StyleId,
  type StyleIntensity,
} from '@app/lib/styles';

/**
 * THE SHAPE, AND THE HANDS THAT MOVE IT — the app's `store/shaper.ts`, for a
 * player that plays a media element. It belongs to no one player: this app's
 * (`player.ts`) and the one on juanevillam.com, which takes this file as it is
 * (`scripts/sync-shaper-website.mjs` in the portfolio), each hand it their
 * state.
 */
export type ShapeState = {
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
};

const FLAT = EQ_PRESETS[0].gains;

export const restingShape = (): ShapeState => ({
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
});

export const presetOf = (gains: number[]): string =>
  EQ_PRESETS.find(p => p.gains.every((g, i) => g === gains[i]))?.i18nKey ??
  'custom';

export const shapeControls = ({
  element,
  get,
  set,
}: {
  /** What is loaded, if anything is. */
  element: () => HTMLAudioElement | null;
  get: () => ShapeState;
  set: (patch: Partial<ShapeState>) => void;
}) => {
  const setPreset = (key: string) => {
    const preset = EQ_PRESETS.find(p => p.i18nKey === key);

    if (!preset) return;
    audioEngine.apply(preset.gains);
    set({ gains: [...preset.gains] });
  };

  /** A whole curve at once — Auto DJ's lever, one push for five bands. */
  const applyGains = (gains: number[]) => {
    audioEngine.apply(gains);
    set({ gains: [...gains] });
  };

  const setBand = (index: number, db: number) => {
    audioEngine.setBandGain(index, db);
    set({ gains: get().gains.map((g, i) => (i === index ? db : g)) });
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
    const el = element();
    if (!el || el.paused || !left) return;
    const was = el.currentTime;
    checks = setTimeout(() => {
      if (el !== element() || el.paused) return;
      if (el.currentTime === was && !el.seeking) void el.play().catch(() => {});
      keepGoing(left - 1);
    }, CHECK_MS);
  };

  const setRate = (rate: number) => {
    const snapped = snapRate(rate);

    const el = element();
    if (el) el.playbackRate = snapped;
    set({ rate: snapped });
    keepGoing();
  };

  const setKeepPitch = (keepPitch: boolean) => {
    const el = element();
    if (el) el.preservesPitch = keepPitch;
    set({ keepPitch });
  };

  const setEcho = (level: EffectLevel) => {
    audioEngine.setEcho(level);
    set({ echo: level });
  };

  const setNextRoom = (level: EffectLevel) => {
    audioEngine.setNextRoom(level);
    set({ nextRoom: level });
  };

  const setReverb = (level: EffectLevel) => {
    audioEngine.setReverb(level);
    set({ reverb: level });
  };

  const setBass = (level: EffectLevel) => {
    audioEngine.setBass(level);
    set({ bass: level });
  };

  const setEightD = (level: EffectLevel) => {
    audioEngine.setEightD(level);
    set({ eightD: level });
  };

  /** An effect by the name its tab has. */
  const setEffect = (effect: ShapeEffect, level: EffectLevel) =>
    ({
      echo: setEcho,
      reverb: setReverb,
      bassBoost: setBass,
      eightD: setEightD,
      nextRoom: setNextRoom,
    })[effect](level);

  /**
   * The Equalizer and the five effects off, all at once. The speed, the pitch and
   * the Style stay: Original is what puts those back.
   */
  const clearEffects = () => {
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
    if (get().keepPitch !== keepPitch) setKeepPitch(keepPitch);
    if (get().rate !== rate) setRate(rate);
  };

  /**
   * Put the sound in a Style, or back to Original with null: the speed and the
   * pitch go to their defaults and every add-on stays. `bpm` is the playing
   * sound's tempo when it is known; `fitStyles` refits it when it lands.
   */
  const applyStyle = (style: StyleId | null, bpm: number | null) => {
    set({ style, styleBpm: style && bpm });
    applyRecipe(
      style
        ? styleSettings(style, get().styleIntensity, bpm)
        : { rate: 1, keepPitch: true },
    );
  };

  const setStyleIntensity = (styleIntensity: StyleIntensity) => {
    set({ styleIntensity });
    const { style, styleBpm } = get();
    if (isStyleId(style)) applyStyle(style, styleBpm);
  };

  /** The playing sound's tempo is known, or changed with the sound. */
  const refitStyle = (bpm: number | null) => {
    const { style, styleIntensity } = get();
    if (!isStyleId(style)) return;
    set({ styleBpm: bpm });
    // Only the rate: the rest of the recipe is already standing.
    const { rate } = styleSettings(style, styleIntensity, bpm);
    if (get().rate !== rate) setRate(rate);
  };

  /** The speed or the pitch was moved by hand: the row reads Custom. */
  const leaveStyle = () => {
    if (isStyleId(get().style)) set({ style: 'custom' });
  };

  /** The Style's name back, with the shape it was taken away with. */
  const restoreStyle = (style: ShapeState['style']) => {
    if (get().style !== style) set({ style });
  };

  return {
    applyGains,
    applyStyle,
    clearEffects,
    leaveStyle,
    refitStyle,
    restoreStyle,
    setBand,
    setBass,
    setEcho,
    setEffect,
    setEightD,
    setKeepPitch,
    setNextRoom,
    setPreset,
    setRate,
    setReverb,
    setStyleIntensity,
  };
};
