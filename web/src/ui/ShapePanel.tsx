import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { audioEngine } from '@app/lib/audioEngine';
import { djSet } from '@app/lib/autoDj/setLibrary';
import { RATE_RANGE, rateLabel, RATE_STEP } from '@app/lib/player';
import {
  EFFECT_LEVELS,
  EQ_BANDS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  EQ_PRESETS,
  type EffectLevel,
} from '@app/lib/shapeDsp';
import { formatSignedDb } from '@app/lib/shapeScopes';
import {
  isStyleId,
  STYLE_IDS,
  STYLE_INTENSITIES,
  type StyleId,
} from '@app/lib/styles';

import { prefersReducedMotion } from '../analyser';
import { useAutoDj } from '../autoDj';
import { byHand, ownedByStyle } from '../djDesk';
import { locale, t, useLocale } from '../i18n';
import {
  applyStyle,
  clearEffects,
  playerState,
  setBand,
  setEffect,
  setKeepPitch,
  setPreset,
  setRate,
  setStyleIntensity,
  usePlayer,
} from '../player';
import { presetOf } from '../shape';
import { knownBpm } from '../style';

import { ChevronRightGlyph } from './glyphs';
import { Scope } from './Scopes';
import { Segmented } from './Segmented';
import {
  bandHz,
  inspected,
  INSPECTOR_KEYS,
  levelIn,
  levelLabel,
  presetLabel,
  shapeSummary,
  TAB_FILL,
  type InspectorKey,
} from './shapeWords';
import { tabKey, tabRail, type TabRail } from './tabRail';

/** The shape, a field at a time: the store changes with every frame played. */
const useShape = () => ({
  gains: usePlayer(s => s.gains),
  rate: usePlayer(s => s.rate),
  keepPitch: usePlayer(s => s.keepPitch),
  style: usePlayer(s => s.style),
  echo: usePlayer(s => s.echo),
  reverb: usePlayer(s => s.reverb),
  bass: usePlayer(s => s.bass),
  eightD: usePlayer(s => s.eightD),
  nextRoom: usePlayer(s => s.nextRoom),
});

/**
 * The Shape card's summary — the app's `useShapeSummary`: it states what is
 * not default and nothing else, in the sheet's own order, or "None". A Style
 * speaks for the speed and the pitch it set; every add-on prints beside it.
 */
export function useShapeSummary(): string {
  const shape = useShape();
  const djOn = useAutoDj(s => s.on);
  // While the DJ mixes, every value below is his, not the person's.
  return djOn ? t('player.autoDj') : shapeSummary(shape);
}

// ── The inspector's tabs ──────────────────────────────────────────────────

/** The app's `ShapeTilesIos`. `tabRail.ts` moves it. A tab that is on is
 *  filled, and how full says how strong it is. */
function Tabs({
  levelOf,
  onSelect,
  selected,
  spoken,
}: {
  levelOf: (key: InspectorKey) => EffectLevel;
  onSelect: (key: InspectorKey) => void;
  selected: InspectorKey;
  /** The full name and its state: "Reverb, Medium". */
  spoken: (key: InspectorKey) => string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const rail = useRef<TabRail | null>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const placed = useRef(false);
  const language = useLocale();

  useLayoutEffect(() => {
    if (!scroller.current || !thumb.current) return;
    const made = tabRail(scroller.current, thumb.current, setEdges);
    rail.current = made;
    return made.stop;
  }, []);
  // The first placement lands; every later one slides.
  useLayoutEffect(() => {
    rail.current?.place(placed.current && !prefersReducedMotion());
    placed.current = true;
  }, [language, selected]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const next = tabKey(
      e.key,
      INSPECTOR_KEYS.indexOf(selected),
      INSPECTOR_KEYS.length,
    );
    if (next === undefined) return;
    e.preventDefault();
    onSelect(INSPECTOR_KEYS[next]);
    scroller.current
      ?.querySelectorAll<HTMLElement>('[role="tab"]')
      [next].focus({ preventScroll: true });
  };

  return (
    <div className="tabs">
      <div
        ref={scroller}
        className={[
          'tabs-scroller',
          edges.left && 'fades-left',
          edges.right && 'fades-right',
        ]
          .filter(Boolean)
          .join(' ')}
        role="tablist"
        aria-label={t('player.shape.title')}
        onKeyDown={onKeyDown}
      >
        <span ref={thumb} className="tabs-thumb" aria-hidden="true" />
        {INSPECTOR_KEYS.map(key => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`shape-tab-${key}`}
            aria-selected={key === selected}
            aria-controls="shape-inspector"
            aria-label={spoken(key)}
            tabIndex={key === selected ? 0 : -1}
            style={{ '--full': TAB_FILL[levelOf(key)] } as React.CSSProperties}
            onClick={() => {
              if (!rail.current?.wasDragged()) onSelect(key);
            }}
          >
            {t(`player.shape.tiles.${key}`)}
          </button>
        ))}
      </div>
      {/* For a mouse only: a finger swipes, and the keyboard has the arrows. */}
      {([-1, 1] as const).map(
        by =>
          edges[by < 0 ? 'left' : 'right'] && (
            <button
              key={by}
              type="button"
              className={`tabs-more ${by < 0 ? 'is-left' : 'is-right'}`}
              tabIndex={-1}
              aria-hidden="true"
              onPointerEnter={() => rail.current?.goAlong(by)}
              onPointerLeave={() => rail.current?.stopGoing()}
              onClick={() => rail.current?.jumpAlong(by)}
            >
              <ChevronRightGlyph />
            </button>
          ),
      )}
    </div>
  );
}

// ── Rows ──────────────────────────────────────────────────────────────────

/** A section's small header: its control's name, and its value. */
const ValueHead = ({
  on,
  title,
  value,
}: {
  on: boolean;
  title: string;
  value: string;
}) => (
  <h3 className="section-head split has-value">
    <span>{title}</span>
    <span className={on ? 'head-value is-active' : 'head-value'}>{value}</span>
  </h3>
);

const MenuRow = ({
  children,
  label,
  onChange,
  value,
}: {
  children: ReactNode;
  label: string;
  onChange: (value: string) => void;
  value: string;
}) => (
  <label className="cell picker">
    <span className="cell-name">{label}</span>
    <select value={value} onChange={e => onChange(e.target.value)}>
      {children}
    </select>
  </label>
);

/** Listed only while it is true: nobody picks it, a hand makes it. */
const CustomOption = () => (
  <option value="custom" hidden disabled>
    {t('player.shape.custom')}
  </option>
);

const Slider = ({
  label,
  max,
  min,
  onChange,
  step,
  text,
  value,
}: {
  label: string;
  max: number;
  min: number;
  onChange: (value: number) => void;
  step: number;
  text: string;
  value: number;
}) => (
  <input
    type="range"
    className="slider"
    tabIndex={0}
    min={min}
    max={max}
    step={step}
    value={value}
    aria-label={label}
    aria-valuetext={text}
    style={{ '--fill': (value - min) / (max - min) } as React.CSSProperties}
    onChange={e => onChange(Number(e.target.value))}
  />
);

/**
 * THE SHAPE SHEET — the app's `shaper.tsx`, card for card: Style and its
 * Intensity, DJ Juan, the speed and the pitch, and the inspector. That file
 * and `ShapeInspectorIos.tsx` have the why of the arrangement.
 *
 * THE PERSON'S OWN SHAPE, EVEN WHILE DJ JUAN HOLDS THE CONTROLS: it shows what
 * he will give back, and touching any of it takes it back now (`byHand`).
 */
export function ShapeForm({
  covered = false,
  onDj,
}: {
  covered?: boolean;
  onDj: () => void;
}) {
  const playing = usePlayer(s => s.playing) && !covered;
  const live = useShape();
  const own = useAutoDj(s => s.snapshot) ?? live;
  const intensity = usePlayer(s => s.styleIntensity);
  const djSetId = useAutoDj(s => (s.on ? s.setId : null));
  const { gains, keepPitch, rate, style } = own;
  const preset = presetOf(gains);

  /** The tab the card shows. The Equalizer first: it is the one most used. */
  const [selected, setSelected] = useState<InspectorKey>('eq');

  // Reverb's rooms, made once the sheet has landed: building one stops the
  // page for long enough to be seen in the middle of its own animation.
  useEffect(() => {
    let cancel: (() => void) | undefined;
    const timer = setTimeout(() => {
      cancel = audioEngine.warmReverb();
    }, 600);
    return () => {
      clearTimeout(timer);
      cancel?.();
    };
  }, []);

  const pickStyle = (picked: string) => {
    const { current } = playerState();
    byHand(applyStyle)(
      isStyleId(picked) ? (picked as StyleId) : null,
      // Its tempo when it is already known, so the Style lands fitted.
      (current && knownBpm(current.id)) ?? null,
    );
  };

  const level = selected === 'eq' ? 'off' : levelIn(own, selected);
  const { about, full, name, on } = inspected(own, selected);

  return (
    <>
      <div className={isStyleId(style) ? 'card has-more' : 'card'}>
        <MenuRow
          label={t('player.style.title')}
          value={style ?? 'original'}
          onChange={pickStyle}
        >
          {['original', ...STYLE_IDS].map(id => (
            <option key={id} value={id}>
              {t(`player.style.${id}`)}
            </option>
          ))}
          <CustomOption />
        </MenuRow>
        {/* Only while a Style is on: Original has no intensity to set. It
            slides in and out, as Settings reveals a row under a switch. */}
        <div className="more" inert={!isStyleId(style)}>
          <div className="more-clip">
            <div className="cell is-segments">
              <Segmented
                label={t('player.style.intensity')}
                options={STYLE_INTENSITIES}
                value={intensity}
                labelOf={levelLabel}
                onChange={byHand(setStyleIntensity)}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <button
          type="button"
          tabIndex={0}
          className="cell link-row"
          onClick={onDj}
        >
          <span className="cell-name">{t('player.autoDj')}</span>
          {djSetId !== null && (
            <span className="cell-value">{djSet(djSetId).name}</span>
          )}
          <span className="chevron">
            <ChevronRightGlyph />
          </span>
        </button>
      </div>

      <section>
        <ValueHead
          title={t('player.speed')}
          value={rateLabel(rate, locale)}
          on={rate !== 1}
        />
        <div className="card">
          <div className="cell">
            <Slider
              label={t('player.speed')}
              min={RATE_RANGE.min}
              max={RATE_RANGE.max}
              step={RATE_STEP}
              value={rate}
              text={rateLabel(rate, locale)}
              onChange={byHand(ownedByStyle(setRate))}
            />
          </div>
          <label className="cell">
            <span className="cell-name">{t('player.keepPitch')}</span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              tabIndex={0}
              checked={keepPitch}
              onChange={e =>
                byHand(ownedByStyle(setKeepPitch))(e.target.checked)
              }
            />
          </label>
        </div>
      </section>

      <section>
        <ValueHead title={name} value={full} on={on} />
        <div className="card inspector">
          <Tabs
            levelOf={key => levelIn(own, key)}
            selected={selected}
            onSelect={setSelected}
            spoken={key => {
              const { name: its, value } = inspected(own, key);
              return locale === 'zh' ? `${its}，${value}` : `${its}, ${value}`;
            }}
          />
          <div
            role="tabpanel"
            id="shape-inspector"
            aria-labelledby={`shape-tab-${selected}`}
          >
            <Scope
              tab={selected}
              level={level}
              gains={gains}
              playing={playing}
            />
            {selected === 'eq' ? (
              <>
                <MenuRow
                  label={t('player.shape.presets')}
                  value={preset}
                  onChange={byHand(setPreset)}
                >
                  {EQ_PRESETS.map(({ i18nKey }) => (
                    <option key={i18nKey} value={i18nKey}>
                      {presetLabel(i18nKey)}
                    </option>
                  ))}
                  <CustomOption />
                </MenuRow>
                {EQ_BANDS.map(({ hz }, i) => {
                  const db = formatSignedDb(gains[i], locale, 0);
                  return (
                    <div key={hz} className="cell band">
                      <span className="band-hz">{bandHz(hz)}</span>
                      <Slider
                        label={bandHz(hz)}
                        min={EQ_MIN_DB}
                        max={EQ_MAX_DB}
                        step={1}
                        value={gains[i]}
                        text={db}
                        onChange={value => byHand(setBand)(i, value)}
                      />
                      <span
                        className={gains[i] ? 'band-db is-active' : 'band-db'}
                      >
                        {db}
                      </span>
                    </div>
                  );
                })}
              </>
            ) : (
              <div className="cell is-segments">
                <Segmented
                  key={selected}
                  label={name}
                  options={EFFECT_LEVELS}
                  value={level}
                  labelOf={levelLabel}
                  onChange={to => byHand(setEffect)(selected, to)}
                />
              </div>
            )}
          </div>
        </div>
        <p className="section-foot">{about}</p>
      </section>

      {/* One is turned off where it is; from two on, all of them at once. */}
      {INSPECTOR_KEYS.filter(key => levelIn(own, key) !== 'off').length > 1 && (
        <div className="card">
          <button
            type="button"
            tabIndex={0}
            className="cell action-row"
            onClick={() => {
              byHand(clearEffects)();
              // This button is about to go, and the focus with it.
              document.getElementById(`shape-tab-${selected}`)?.focus();
            }}
          >
            {t('player.shape.allOff')}
          </button>
        </div>
      )}
    </>
  );
}
