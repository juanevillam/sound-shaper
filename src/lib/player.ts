// Playback now runs through the sound-shaping graph — see `lib/audioEngine.ts`
// (the graph + transport) and `components/player/AudioEngine.tsx` (the mounted
// streaming <Audio> element). The audio session is activated on play and kept
// alive in the background by the media foreground service the audio-api config
// plugin installs, so there's no app-start session setup here anymore.

import type { Locale } from '@/i18n';

/** Seconds → "m:ss" for the scrubber's time labels. */
export const formatTime = (seconds: number): string => {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
};

/**
 * THE SPEED RANGE IS 0.5×–1.5× IN TWENTIETHS, FOR EVERYONE (Juan, 2026-12-14).
 *
 * It has moved three times, and the history is the argument. 0.5×–1.5× in
 * tenths shipped first; 2026-09-16 narrowed it to 0.75×–1.25× on the reading
 * that the two ends are a dirge and a chipmunk nobody listens at; 2026-12-08
 * gave the wide range back as the PLATINUM's reward. Styles (`lib/styles.ts`)
 * settled it: Ultra Slowed lives at 0.65× and below, and slowed/sped-up edits
 * are exactly the "unlistenable" ends — a feature locked behind every trophy
 * limits the app rather than rewarding anyone. So the wide range is the
 * default and the reward is gone.
 *
 * THE STEP STAYS 0.05, so the useful speeds are still picked rather than aimed
 * at, and 1× is the exact midpoint (stop 10 of 20) — the one value a person
 * has to be able to get back to without reading the label. 0.5–1.5 rather than
 * 0.25–1.75 because it is the range the patched phase vocoder was signed off on
 * by ear on hardware; nothing has listened to the stretcher further out.
 *
 * These live here rather than in either surface because BOTH state them — the
 * iOS Shape sheet and the web's Shape panel — which is the drift `rateLabel`
 * moved here to avoid. Auto DJ's sets stay inside it too
 * (`autoDj/setLibrary.ts`).
 */
export const RATE_MIN = 0.5;
export const RATE_MAX = 1.5;
export const RATE_STEP = 0.05;

export type RateRange = { min: number; max: number };

export const RATE_RANGE: RateRange = { min: RATE_MIN, max: RATE_MAX };

/**
 * A slider's raw value → the nearest stop, clamped to the range.
 *
 * FLOAT MATH ON THESE STEPS DRIFTS, and it drifts twice over: a slider hands
 * back 0.7000000000000001 on its own, and `Math.round(v / 0.05) * 0.05` re-
 * introduces it (19 × 0.05 is 0.9500000000000001). The fixed-decimal pass is
 * what keeps a stop exactly the number its label prints, so `rate === 1`
 * — which the trophy trigger and the shape summary both test — stays true.
 *
 * It used to be `Math.round(value / RATE_STEP) / 10` inline in both sheets, a
 * form that silently encoded the step being a tenth.
 */
export const snapRate = (
  value: number,
  range: RateRange = RATE_RANGE,
): number => {
  const stepped = Math.round(value / RATE_STEP) * RATE_STEP;
  const clamped = Math.min(range.max, Math.max(range.min, stepped));
  return Number(clamped.toFixed(2));
};

/**
 * THE iOS SLIDER RUNS ON STOP INDICES, NOT ON RATES (2026-10-10). SwiftUI's
 * `Slider` draws its tick marks natively when given a `step` (a sibling app's
 * Text Size slider shows them) — but at 0.75…1.25 by 0.05 the span was not a whole number
 * of steps in floating point (0.5 / 0.05 is 9.999…), and this slider drew
 * none. Index 0…`lastStop` by 1 is exact; the rate is derived from it.
 */
export const lastStopOf = (range: RateRange): number =>
  Math.round((range.max - range.min) / RATE_STEP);

export const RATE_LAST_STOP = lastStopOf(RATE_RANGE);

export const rateToStop = (
  rate: number,
  range: RateRange = RATE_RANGE,
): number => Math.round((rate - range.min) / RATE_STEP);

export const stopToRate = (
  stop: number,
  range: RateRange = RATE_RANGE,
): number => snapRate(range.min + Math.round(stop) * RATE_STEP, range);

/** Playback-rate label, e.g. `1.25×` in English, `1,25×` in Spanish.
 *
 *  THE SEPARATOR FOLLOWS THE APP'S LANGUAGE, NOT THE DEVICE'S. It used to be a
 *  hardcoded comma, so English and Chinese — both decimal-POINT locales — read
 *  "1,2×". The device locale is the wrong source of truth too: the app's
 *  language is its own setting, and the two disagree the moment somebody runs
 *  the app in Spanish on an English phone. So callers pass the `locale` they
 *  already hold from `useI18n`, the same way the trophy screens format their
 *  percentages and dates.
 *
 *  Lives here rather than in ShaperSheet so the iOS twin does not have to
 *  re-export it (a `Foo.ios.tsx` cannot import values from `./Foo`). */
export const rateLabel = (rate: number, locale: Locale) =>
  `${new Intl.NumberFormat(locale).format(rate)}\u00d7`;
