import { snapRate } from './player';
import { type ActiveEffectLevel, type EffectLevel } from './shapeDsp';

// ---------------------------------------------------------------------------
// STYLES — the edits people know by name (Juan, 2026-12-14).
//
// "Slowed", "Slowed + Reverb", "Ultra Slowed", "Sped Up" and "Bass Boosted"
// are what a short-video sound is called when somebody has reworked it, and
// each is a COMBINATION of controls this sheet already has: a speed, the
// pitch switch, the reverb, the bass boost. Asking someone to rebuild one
// from four rows is asking them to know the recipe. A Style is the recipe —
// one pick, and one Intensity — and the rows below it show what it set, so
// it can still be taken apart by hand.
//
// A STYLE SETS ITS CONTROLS AND THEN STEPS ASIDE. It writes the rate, the
// pitch switch, the reverb and the bass boost exactly as moving those rows
// would, and nothing else: the EQ, Echo and Next Room are left as they were,
// because none of these edits is defined by them. Moving any control a Style
// owns takes the Style away (the row reads Custom, the EQ Presets row's own
// idiom), because the sound is no longer that recipe. This is NOT the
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

export type StyleId =
  | 'slowed'
  | 'slowedReverb'
  | 'ultraSlowed'
  | 'spedUp'
  | 'bassBoosted';

/** The order the picker lists them in — slowest to fastest, then the bass. */
export const STYLE_IDS: readonly StyleId[] = [
  'slowed',
  'slowedReverb',
  'ultraSlowed',
  'spedUp',
  'bassBoosted',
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

/** What a Style writes — every control it owns, and only those. */
export type StyleSettings = {
  rate: number;
  keepPitch: boolean;
  reverb: EffectLevel;
  bass: EffectLevel;
};

type StyleRecipe = {
  /** The rate at each intensity for a song at `REFERENCE_BPM`; 1 = untouched. */
  rates: Record<StyleIntensity, number>;
  /** Whether the speed change carries the pitch with it (the edit's sound). */
  keepPitch: boolean;
  /** Reverb follows the intensity, or stays off. */
  reverb: boolean;
  /** Bass Boost follows the intensity, or stays off. */
  bass: boolean;
};

/**
 * THE RECIPES. Every speed edit runs with Preserve Pitch OFF: the lowered
 * voice and the deep, heavy feel of "slowed" — and the bright, lifted one of
 * "sped up" — ARE the pitch moving with the speed. A pitch-kept slowed edit is
 * just a slower song.
 *
 * Ultra Slowed carries reverb as well as Slowed + Reverb does: the genre is
 * almost never heard dry, and at 0.65× without a room the sound reads as a
 * broken tape rather than as an edit.
 */
const RECIPES: Record<StyleId, StyleRecipe> = {
  slowed: {
    rates: { low: 0.9, medium: 0.85, high: 0.8 },
    keepPitch: false,
    reverb: false,
    bass: false,
  },
  slowedReverb: {
    rates: { low: 0.9, medium: 0.85, high: 0.8 },
    keepPitch: false,
    reverb: true,
    bass: false,
  },
  ultraSlowed: {
    rates: { low: 0.75, medium: 0.7, high: 0.65 },
    keepPitch: false,
    reverb: true,
    bass: false,
  },
  spedUp: {
    rates: { low: 1.15, medium: 1.25, high: 1.35 },
    keepPitch: false,
    reverb: false,
    bass: false,
  },
  bassBoosted: {
    rates: { low: 1, medium: 1, high: 1 },
    keepPitch: true,
    reverb: false,
    bass: true,
  },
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
  const base = recipe.rates[intensity];
  // A Style that does not touch the speed does not lean it either.
  const rate = base === 1 ? 1 : snapRate(base * tempoLean(bpm));
  return {
    rate,
    keepPitch: recipe.keepPitch,
    reverb: recipe.reverb ? intensity : 'off',
    bass: recipe.bass ? intensity : 'off',
  };
};

/** Whether a Style's recipe moves the speed — and so wants the song's tempo. */
export const styleFollowsTempo = (style: StyleId): boolean =>
  Object.values(RECIPES[style].rates).some(rate => rate !== 1);
