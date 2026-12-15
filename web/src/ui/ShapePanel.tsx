import type { ReactNode } from 'react';

import { RATE_RANGE, rateLabel, RATE_STEP } from '@app/lib/player';
import {
  EFFECT_LEVELS,
  EQ_BANDS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  EQ_PRESETS,
  type EffectLevel,
} from '@app/lib/shapeDsp';

import { byHand, useAutoDj } from '../autoDj';
import { locale, t } from '../i18n';
import {
  presetOf,
  setBand as setBandRaw,
  setEcho as setEchoRaw,
  setKeepPitch as setKeepPitchRaw,
  setNextRoom as setNextRoomRaw,
  setPreset as setPresetRaw,
  setRate as setRateRaw,
  usePlayer,
} from '../player';

import { ChevronRightGlyph } from './glyphs';
import {
  EchoScope,
  eqExtremeDb,
  EqScope,
  echoTapDb,
  formatSignedDb,
  nextRoom1kDb,
  NextRoomScope,
} from './Scopes';

// Any control moved by hand takes the controls back from the DJ — the app's
// `byHand`: the DJ stops with the shape where it is, and the move stands.
const setBand = byHand(setBandRaw);
const setEcho = byHand(setEchoRaw);
const setKeepPitch = byHand(setKeepPitchRaw);
const setNextRoom = byHand(setNextRoomRaw);
const setPreset = byHand(setPresetRaw);
const setRate = byHand(setRateRaw);

/**
 * The Shape card's summary — the app's `useShapeSummary`: it states what is
 * not default and nothing else, in the sheet's own order, or "None".
 */
export function useShapeSummary(): string {
  const gains = usePlayer(s => s.gains);
  const rate = usePlayer(s => s.rate);
  const keepPitch = usePlayer(s => s.keepPitch);
  const echo = usePlayer(s => s.echo);
  const nextRoom = usePlayer(s => s.nextRoom);
  const djOn = useAutoDj(s => s.on);
  const preset = presetOf(gains);

  // While the DJ mixes, every value below is its, not the person's.
  if (djOn) return t('player.autoDj');
  return (
    [
      preset === 'flat'
        ? null
        : preset === 'custom'
          ? t('player.shape.custom')
          : t(`player.eq.presets.${preset}`),
      rate === 1 ? null : rateLabel(rate, locale),
      rate === 1 || keepPitch ? null : t('player.shape.pitchOff'),
      echo === 'off' ? null : t('player.echo'),
      nextRoom === 'off' ? null : t('player.nextRoom'),
    ]
      .filter(Boolean)
      .join(' · ') || t('player.shape.none')
  );
}

const LevelPicker = ({
  label,
  value,
  meta,
  scope,
  onChange,
}: {
  label: string;
  value: EffectLevel;
  meta?: string | null;
  scope?: ReactNode;
  onChange: (level: EffectLevel) => void;
}) => (
  <div className="card">
    {scope}
    <label
      className={value !== 'off' ? 'cell picker is-active' : 'cell picker'}
    >
      <span className="cell-name">{label}</span>
      {meta && <span className="picker-meta">{meta}</span>}
      <select
        value={value}
        onChange={e => onChange(e.target.value as EffectLevel)}
      >
        {EFFECT_LEVELS.map(level => (
          <option key={level} value={level}>
            {t(`player.shape.levels.${level}`)}
          </option>
        ))}
      </select>
    </label>
  </div>
);

/** The Shape sheet's form — what `SidePanel` holds while Shape is open. */
export function ShapeForm({
  covered = false,
  onDj,
}: {
  covered?: boolean;
  onDj: () => void;
}) {
  const playing = usePlayer(s => s.playing);
  const scopesLive = playing && !covered;
  const gains = usePlayer(s => s.gains);
  const rate = usePlayer(s => s.rate);
  const rateRange = RATE_RANGE;
  const keepPitch = usePlayer(s => s.keepPitch);
  const echo = usePlayer(s => s.echo);
  const nextRoom = usePlayer(s => s.nextRoom);
  const preset = presetOf(gains);

  const eqActive = gains.some(g => g !== 0);
  const eqDb = eqExtremeDb(gains);

  return (
    <>
      {/* DJ Juan takes the controls, so he takes this sheet's place. */}
      <div className="card">
        <button type="button" className="cell link-row" onClick={onDj}>
          <span className="cell-name">{t('player.autoDj')}</span>
          <span className="chevron">
            <ChevronRightGlyph />
          </span>
        </button>
      </div>

      <div className="card">
        <label
          className={
            preset !== 'flat' ? 'cell picker is-active' : 'cell picker'
          }
        >
          <span className="cell-name">{t('player.shape.presets')}</span>
          <select value={preset} onChange={e => setPreset(e.target.value)}>
            {EQ_PRESETS.map(p => (
              <option key={p.i18nKey} value={p.i18nKey}>
                {t(`player.eq.presets.${p.i18nKey}`)}
              </option>
            ))}
            <option value="custom" hidden disabled>
              {t('player.shape.custom')}
            </option>
          </select>
        </label>
      </div>

      <section>
        <h3 className="section-head split has-value">
          <span>{t('player.eq.title')}</span>
          {eqActive && (
            <span className="head-value is-active">{formatSignedDb(eqDb)}</span>
          )}
        </h3>
        <div className="card">
          <EqScope gains={gains} playing={scopesLive} />
          {EQ_BANDS.map((band, i) => {
            const active = gains[i] !== 0;
            return (
              <label key={band.hz} className="cell band">
                <span className="band-hz">{band.label}</span>
                <input
                  type="range"
                  className="slider"
                  min={EQ_MIN_DB}
                  max={EQ_MAX_DB}
                  step={1}
                  value={gains[i]}
                  aria-label={`${band.hz} Hz`}
                  aria-valuetext={`${gains[i]} dB`}
                  style={
                    {
                      '--fill':
                        (gains[i] - EQ_MIN_DB) / (EQ_MAX_DB - EQ_MIN_DB),
                    } as React.CSSProperties
                  }
                  onChange={e => setBand(i, Number(e.target.value))}
                />
                <span className={active ? 'band-db is-active' : 'band-db'}>
                  {gains[i] > 0 ? `+${gains[i]}` : gains[i]}
                </span>
              </label>
            );
          })}
        </div>
        <p className="section-foot">{t('player.eq.hint')}</p>
      </section>

      <section>
        <h3 className="section-head split has-value">
          <span>{t('player.speed')}</span>
          <span className={rate !== 1 ? 'head-value is-active' : 'head-value'}>
            {rateLabel(rate, locale)}
          </span>
        </h3>
        <div className="card">
          <div className="cell">
            <input
              type="range"
              className="slider"
              min={rateRange.min}
              max={rateRange.max}
              step={RATE_STEP}
              value={rate}
              aria-label={t('player.speed')}
              aria-valuetext={rateLabel(rate, locale)}
              style={
                {
                  '--fill':
                    (rate - rateRange.min) / (rateRange.max - rateRange.min),
                } as React.CSSProperties
              }
              onChange={e => setRate(Number(e.target.value))}
            />
          </div>
        </div>
      </section>

      <section>
        <div className="card">
          <label className="cell">
            <span className="cell-name">{t('player.keepPitch')}</span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              checked={keepPitch}
              onChange={e => setKeepPitch(e.target.checked)}
            />
          </label>
        </div>
        <p className="section-foot">{t('player.keepPitchDescription')}</p>
      </section>

      <section>
        <LevelPicker
          label={t('player.echo')}
          value={echo}
          meta={echo === 'off' ? null : formatSignedDb(echoTapDb(echo))}
          scope={<EchoScope level={echo} playing={scopesLive} />}
          onChange={setEcho}
        />
        <p className="section-foot">{t('player.echoDescription')}</p>
      </section>

      <section>
        <LevelPicker
          label={t('player.nextRoom')}
          value={nextRoom}
          meta={
            nextRoom === 'off' ? null : formatSignedDb(nextRoom1kDb(nextRoom))
          }
          scope={<NextRoomScope level={nextRoom} playing={scopesLive} />}
          onChange={setNextRoom}
        />
        <p className="section-foot">{t('player.nextRoomDescription')}</p>
      </section>
    </>
  );
}
