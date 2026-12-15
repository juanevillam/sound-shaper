import { snapRate } from './player';
import { type ActiveEffectLevel } from './shapeDsp';

// ---------------------------------------------------------------------------
// STYLES — the edits people know by name (Juan, 2026-12-14).
//
// "Slowed", "Ultra Slowed" and "Sped Up" are what a short-video sound is
// called when somebody has changed its speed, and each is a COMBINATION of two
// controls this sheet already has: a speed and the pitch switch. A Style is
// that recipe — one pick, and one Intensity.
//
// A STYLE IS THE SPEED EDIT, AND EVERYTHING ELSE STACKS ON IT (Juan,
// 2026-12-14). The names people use are a speed edit PLUS an add-on — "slowed
// + reverb", "sped up + reverb", "ultra slowed + bass boosted", "8D" over any
// of them — so Reverb, Bass Boost, 8D, Echo and Next Room are independent
// add-ons that combine with any Style without disturbing it. Slowed + Reverb
// and Bass Boosted were Styles of their own for a day, owning the reverb and
// the bass, so adding Reverb to Sped Up turned the row to Custom; they went
// when the add-ons became free to stack. Moving the speed or the pitch switch
// by hand still takes the Style away (the row reads Custom, the EQ Presets
// row's idiom), because those two ARE the recipe. This is NOT the
// rejected "a control that moves on its own" (rejected-experiments): every
// one of these moves follows from a pick the person made, in the row above
// the controls it moves.
//
// THE SPEED FOLLOWS THE SONG. "Slowed" is not one rate: a 160 BPM track at
// 0.85× is still fast, and a 75 BPM ballad at 0.8× drags. So each Style names
// the rate it wants for a typical tempo, and the sound's own tempo — the
// Auto DJ's song map already measures it, offline and cached — leans that
// rate further for a fast song and less for a slow one. Half-strength and
// capped on purpose: the edit should still sound like the same edit across a
// library, only fitted to each song, and a tempo misread by an octave (the
// classic tracker error) must not throw it somewhere absurd.
// ---------------------------------------------------------------------------

export type StyleId = 'slowed' | 'ultraSlowed' | 'spedUp';

/** The order the picker lists them in — by speed. */
export const STYLE_IDS: readonly StyleId[] = [
  'slowed',
  'ultraSlowed',
  'spedUp',
];

export type StyleIntensity = ActiveEffectLevel;
export const STYLE_INTENSITIES: readonly StyleIntensity[] = [
  'low',
  'medium',
  'high',
];
export const DEFAULT_STYLE_INTENSITY: StyleIntensity = 'medium';

export const isStyleId = (value: unknown): value is StyleId =>
  (STYLE_IDS as readonly unknown[]).includes(value);
export const isStyleIntensity = (value: unknown): value is StyleIntensity =>
  (STYLE_INTENSITIES as readonly unknown[]).includes(value);

/** What a Style writes — the two controls it owns, and only those. */
export type StyleSettings = {
  rate: number;
  keepPitch: boolean;
};

type StyleRecipe = {
  /** The rate at each intensity for a song at `REFERENCE_BPM`. */
  rates: Record<StyleIntensity, number>;
  /** Whether the speed change carries the pitch with it (the edit's sound). */
  keepPitch: boolean;
};

/**
 * THE RECIPES. Every speed edit runs with Preserve Pitch OFF: the lowered
 * voice and the deep, heavy feel of "slowed" — and the bright, lifted one of
 * "sped up" — ARE the pitch moving with the speed. A pitch-kept slowed edit is
 * just a slower song. (Nightcore and daycore are these same two moves under
 * other names, so they are not listed twice.)
 */
const RECIPES: Record<StyleId, StyleRecipe> = {
  slowed: { rates: { low: 0.9, medium: 0.85, high: 0.8 }, keepPitch: false },
  ultraSlowed: {
    rates: { low: 0.75, medium: 0.7, high: 0.65 },
    keepPitch: false,
  },
  spedUp: { rates: { low: 1.15, medium: 1.25, high: 1.35 }, keepPitch: false },
};

/**
 * The tempo the recipes' rates are written for — the centre of the Auto DJ
 * tracker's own prior (`BPM_PRIOR_CENTRE`), i.e. a typical pop/dance tempo.
 */
export const REFERENCE_BPM = 115;
/** Half-strength: a song twice as fast leans the rate by 2^0.35 ≈ 1.27, not 2. */
export const TEMPO_LEAN_EXPONENT = 0.35;
/** The lean never moves a recipe's rate by more than 15% either way. */
export const TEMPO_LEAN_MAX = 1.15;

/**
 * How far a song's tempo leans a recipe's rate. A faster song than the
 * reference gets a factor under 1 — slowed further, sped up less — and a
 * slower one over 1. `bpm` 0 (no steady pulse found) or unknown leans nothing.
 */
export const tempoLean = (bpm: number | null | undefined): number => {
  if (!bpm || !Number.isFinite(bpm) || bpm <= 0) return 1;
  const lean = Math.pow(REFERENCE_BPM / bpm, TEMPO_LEAN_EXPONENT);
  return Math.min(TEMPO_LEAN_MAX, Math.max(1 / TEMPO_LEAN_MAX, lean));
};

/**
 * THE LEAN MAY NOT CARRY AN EDIT ACROSS 1×. Slowed at Low is 0.9, and a very
 * slow song's +15% made it 1.05: a Slowed that sped the song up. Sped Up at
 * Low landed on exactly 1 for a very fast one, and did nothing. A slowed
 * ballad is still slower than the song, and a sped-up one faster.
 */
const SLOWED_AT_MOST = 0.95;
const SPED_UP_AT_LEAST = 1.05;

/**
 * Everything a Style writes, for one sound. `bpm` is that sound's measured
 * tempo when it is known; without it the recipe's own rate applies, and the
 * lean lands when the song map does.
 */
export const styleSettings = (
  style: StyleId,
  intensity: StyleIntensity,
  bpm?: number | null,
): StyleSettings => {
  const recipe = RECIPES[style];
  const rate = snapRate(recipe.rates[intensity] * tempoLean(bpm));
  return {
    rate:
      style === 'spedUp'
        ? Math.max(SPED_UP_AT_LEAST, rate)
        : Math.min(SLOWED_AT_MOST, rate),
    keepPitch: recipe.keepPitch,
  };
};
