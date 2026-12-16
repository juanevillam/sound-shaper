import { rateLabel } from '@app/lib/player';
import { EIGHT_D_LEVELS, type EffectLevel } from '@app/lib/shapeDsp';
import { SHAPE_EFFECTS, type ShapeEffect } from '@app/lib/shapeEffects';
import {
  bassBoostDb,
  echoTapDb,
  eqExtremeDb,
  eqLevel,
  formatSignedDb,
  nextRoom1kDb,
  reverbDecayLabel,
} from '@app/lib/shapeScopes';
import { isStyleId } from '@app/lib/styles';

import { locale, t } from '../i18n';
import { presetOf, type ShapeState } from '../shape';

/**
 * WHAT THE SHAPE SHEET SAYS OF A SHAPE, in words and numbers: the app's
 * `useShapeSummary` and its inspector's headers. No React: juanevillam.com
 * says the same.
 */
export type InspectorKey = 'eq' | ShapeEffect;
export const INSPECTOR_KEYS: readonly InspectorKey[] = ['eq', ...SHAPE_EFFECTS];

/** The shape a sheet shows, without how strong its Style is. */
export type Shape = Omit<ShapeState, 'styleIntensity' | 'styleBpm'>;

/** A Style's name: null is Original, `'custom'` one taken apart by hand. */
export const styleLabel = (style: Shape['style']): string =>
  style === 'custom'
    ? t('player.shape.custom')
    : t(`player.style.${style ?? 'original'}`);
export const levelLabel = (level: EffectLevel): string =>
  t(`player.shape.levels.${level}`);
export const presetLabel = (preset: string): string =>
  preset === 'custom'
    ? t('player.shape.custom')
    : t(`player.eq.presets.${preset}`);

/**
 * The Shape card's summary: what is not default and nothing else, in the
 * sheet's own order, or "None". A Style speaks for the speed and the pitch it
 * set; every add-on prints beside it.
 */
export const shapeSummary = ({
  bass,
  echo,
  eightD,
  gains,
  keepPitch,
  nextRoom,
  rate,
  reverb,
  style,
}: Shape): string => {
  const preset = presetOf(gains);
  const styled = isStyleId(style);
  return (
    [
      styled ? styleLabel(style) : null,
      preset === 'flat' ? null : presetLabel(preset),
      styled || rate === 1 ? null : rateLabel(rate, locale),
      styled || rate === 1 || keepPitch ? null : t('player.shape.pitchOff'),
      echo === 'off' ? null : t('player.echo'),
      reverb === 'off' ? null : t('player.reverb'),
      bass === 'off' ? null : t('player.bassBoost'),
      eightD === 'off' ? null : t('player.eightD'),
      nextRoom === 'off' ? null : t('player.nextRoom'),
    ]
      .filter(Boolean)
      .join(' · ') || t('player.shape.none')
  );
};

/** What an effect's level comes to, in its own unit. */
const metaOf: Record<
  ShapeEffect,
  (level: Exclude<EffectLevel, 'off'>) => string
> = {
  echo: level => formatSignedDb(echoTapDb(level), locale),
  reverb: level => reverbDecayLabel(level, locale),
  bassBoost: level => formatSignedDb(bassBoostDb(level), locale),
  eightD: level =>
    t('player.eightDLap', {
      seconds: String(EIGHT_D_LEVELS[level].periodSeconds),
    }),
  nextRoom: level => formatSignedDb(nextRoom1kDb(level), locale),
};

/** How strong each tab is; the Equalizer in the steps the effects have. */
export const levelIn = (shape: Shape, key: InspectorKey): EffectLevel =>
  key === 'eq'
    ? eqLevel(shape.gains)
    : key === 'bassBoost'
      ? shape.bass
      : shape[key];

/** A tab's full name, its value, and the number under that value. */
export const inspected = (shape: Shape, key: InspectorKey) => {
  const level = levelIn(shape, key);
  const { gains } = shape;
  const value = key === 'eq' ? presetLabel(presetOf(gains)) : levelLabel(level);
  const detail =
    level === 'off'
      ? null
      : key === 'eq'
        ? formatSignedDb(eqExtremeDb(gains), locale)
        : metaOf[key](level);
  return {
    name: t(key === 'eq' ? 'player.eq.title' : `player.${key}`),
    value,
    full: [value, detail].filter(Boolean).join(' · '),
    on: level !== 'off',
    about: t(
      key === 'eq' ? 'player.eq.description' : `player.${key}Description`,
    ),
  };
};

/** How full a tab is. No stronger: the label over it has to stay readable. */
export const TAB_FILL: Record<EffectLevel, number> = {
  off: 0,
  low: 0.18,
  medium: 0.35,
  high: 0.55,
};

export const bandHz = (hz: number) =>
  hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`;
