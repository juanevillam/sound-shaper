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
  EIGHT_D_LEVELS,
  EQ_BANDS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  EQ_PRESETS,
  type EffectLevel,
} from '@app/lib/shapeDsp';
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
import {
  isStyleId,
  STYLE_IDS,
  STYLE_INTENSITIES,
  type StyleId,
} from '@app/lib/styles';

import { prefersReducedMotion } from '../analyser';
import { byHand, ownedByStyle, useAutoDj } from '../autoDj';
import { locale, t, useLocale } from '../i18n';
import {
  applyStyle,
  clearEffects,
  playerState,
  presetOf,
  setBand,
  setBass,
  setEcho,
  setEightD,
  setKeepPitch,
  setNextRoom,
  setPreset,
  setRate,
  setReverb,
  setStyleIntensity,
  usePlayer,
  type PlayerState,
} from '../player';
import { knownBpm } from '../style';

import { ChevronRightGlyph } from './glyphs';
import {
  BassBoostScope,
  EchoScope,
  EightDScope,
  EqScope,
  NextRoomScope,
  ReverbScope,
  ScopeBox,
} from './Scopes';
import { Segmented } from './Segmented';

/** A Style's name: null is Original, `'custom'` one taken apart by hand. */
const styleLabel = (style: PlayerState['style']): string =>
  style === 'custom'
    ? t('player.shape.custom')
    : t(`player.style.${style ?? 'original'}`);
const levelLabel = (level: EffectLevel): string =>
  t(`player.shape.levels.${level}`);
const presetLabel = (preset: string): string =>
  preset === 'custom'
    ? t('player.shape.custom')
    : t(`player.eq.presets.${preset}`);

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
  const {
    bass,
    echo,
    eightD,
    gains,
    keepPitch,
    nextRoom,
    rate,
    reverb,
    style,
  } = useShape();
  const preset = presetOf(gains);
  const djOn = useAutoDj(s => s.on);

  // While the DJ mixes, every value below is his, not the person's.
  if (djOn) return t('player.autoDj');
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
}

// ── The inspector's tabs ──────────────────────────────────────────────────

type InspectorKey = 'eq' | ShapeEffect;
const INSPECTOR_KEYS: readonly InspectorKey[] = ['eq', ...SHAPE_EFFECTS];

/** How fast an edge of the tabs goes along, and after how long a rest. */
const ALONG_PX_S = 240;
const ALONG_AFTER_MS = 150;

/**
 * A SEGMENTED CONTROL THAT SCROLLS — the app's `ShapeTilesIos`: one capsule, a
 * thumb that slides, edges that fade while there are more tabs past them, and
 * the selected one centred. A tab that is on is filled, and how full says how
 * strong it is.
 */
/** How full a tab is. No stronger: the label over it has to stay readable. */
const TAB_FILL: Record<EffectLevel, number> = {
  off: 0,
  low: 0.18,
  medium: 0.35,
  high: 0.55,
};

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
  const [edges, setEdges] = useState({ left: false, right: false });
  const placed = useRef(false);
  const language = useLocale();

  const readEdges = () => {
    const el = scroller.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft < el.scrollWidth - el.clientWidth - 4;
    setEdges(now =>
      now.left === left && now.right === right ? now : { left, right },
    );
  };

  const place = useRef((smooth: boolean) => {
    const el = scroller.current;
    const tab = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!el || !tab || !thumb.current) return;
    thumb.current.style.transition = smooth ? '' : 'none';
    thumb.current.style.width = `${tab.offsetWidth}px`;
    thumb.current.style.transform = `translateX(${tab.offsetLeft}px)`;
    el.scrollTo({
      left: tab.offsetLeft + tab.offsetWidth / 2 - el.clientWidth / 2,
      behavior: smooth ? 'smooth' : 'instant',
    });
    readEdges();
  }).current;

  // The first placement lands; every later one slides.
  useLayoutEffect(() => {
    place(placed.current && !prefersReducedMotion());
    placed.current = true;
  }, [language, place, selected]);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => place(false));
    observer.observe(el);
    return () => observer.disconnect();
  }, [place]);

  // ── A mouse's ways along ──

  /** Going along for as long as the pointer rests on an edge. */
  const going = useRef(0);
  const stopGoing = () => cancelAnimationFrame(going.current);
  useEffect(() => stopGoing, []);
  const goAlong = (by: 1 | -1) => {
    stopGoing();
    const el = scroller.current;
    if (!el || prefersReducedMotion()) return;
    let at = el.scrollLeft;
    let last = performance.now();
    const step = (now: number) => {
      at += by * ALONG_PX_S * Math.min(0.05, (now - last) / 1000);
      last = now;
      el.scrollLeft = at;
      // At the end its arrow goes, and nothing says the pointer has left it.
      if (at > 0 && at < el.scrollWidth - el.clientWidth)
        going.current = requestAnimationFrame(step);
    };
    // Not for a pointer only passing over.
    const from = performance.now();
    const wait = (now: number) => {
      last = now;
      going.current = requestAnimationFrame(
        now - from < ALONG_AFTER_MS ? wait : step,
      );
    };
    going.current = requestAnimationFrame(wait);
  };
  const jumpAlong = (by: 1 | -1) => {
    stopGoing();
    const el = scroller.current;
    el?.scrollBy({
      left: by * el.clientWidth * 0.6,
      behavior: prefersReducedMotion() ? 'instant' : 'smooth',
    });
  };

  /** Held and dragged, as a finger would; let go without moving, a click. */
  const dragged = useRef(false);
  const grab = (e: React.PointerEvent) => {
    dragged.current = false;
    const el = scroller.current;
    if (!el || e.pointerType !== 'mouse' || e.button) return;
    const from = { x: e.clientX, left: el.scrollLeft };
    const move = (now: PointerEvent) => {
      const by = now.clientX - from.x;
      if (Math.abs(by) > 4) dragged.current = true;
      if (dragged.current) el.scrollLeft = from.left - by;
    };
    const drop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', drop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', drop);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const now = INSPECTOR_KEYS.indexOf(selected);
    const last = INSPECTOR_KEYS.length - 1;
    const next = {
      ArrowRight: now === last ? 0 : now + 1,
      ArrowLeft: now === 0 ? last : now - 1,
      Home: 0,
      End: last,
    }[e.key];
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
        onPointerDown={grab}
        role="tablist"
        aria-label={t('player.shape.title')}
        onKeyDown={onKeyDown}
        onScroll={readEdges}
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
              if (!dragged.current) onSelect(key);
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
              onPointerEnter={() => goAlong(by)}
              onPointerLeave={stopGoing}
              onClick={() => jumpAlong(by)}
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

const bandHz = (hz: number) => (hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`);

const SETTERS: Record<ShapeEffect, (level: EffectLevel) => void> = {
  echo: level => setEcho(level),
  reverb: level => setReverb(level),
  bassBoost: level => setBass(level),
  eightD: level => setEightD(level),
  nextRoom: level => setNextRoom(level),
};
const SCOPES = {
  echo: EchoScope,
  reverb: ReverbScope,
  bassBoost: BassBoostScope,
  eightD: EightDScope,
  nextRoom: NextRoomScope,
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
  const levels: Record<ShapeEffect, EffectLevel> = {
    echo: own.echo,
    reverb: own.reverb,
    bassBoost: own.bass,
    eightD: own.eightD,
    nextRoom: own.nextRoom,
  };
  const preset = presetOf(gains);
  const shaped = gains.some(g => g !== 0);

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

  const nameOf = (key: InspectorKey) =>
    t(key === 'eq' ? 'player.eq.title' : `player.${key}`);
  const valueOf = (key: InspectorKey) =>
    key === 'eq' ? presetLabel(preset) : levelLabel(levels[key]);
  const isOn = (key: InspectorKey) =>
    key === 'eq' ? shaped : levels[key] !== 'off';

  const level = selected === 'eq' ? 'off' : levels[selected];
  const detail =
    selected === 'eq'
      ? shaped && formatSignedDb(eqExtremeDb(gains), locale)
      : level !== 'off' && metaOf[selected](level);
  const Scope = selected === 'eq' ? null : SCOPES[selected];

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
        <ValueHead
          title={nameOf(selected)}
          value={[valueOf(selected), detail].filter(Boolean).join(' · ')}
          on={isOn(selected)}
        />
        <div className="card inspector">
          <Tabs
            levelOf={key => (key === 'eq' ? eqLevel(gains) : levels[key])}
            selected={selected}
            onSelect={setSelected}
            spoken={key => `${nameOf(key)}, ${valueOf(key)}`}
          />
          <div
            role="tabpanel"
            id="shape-inspector"
            aria-labelledby={`shape-tab-${selected}`}
          >
            <ScopeBox playing={playing}>
              {width =>
                Scope ? (
                  <Scope level={level} playing={playing} width={width} />
                ) : (
                  <EqScope gains={gains} playing={playing} width={width} />
                )
              }
            </ScopeBox>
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
                  label={nameOf(selected)}
                  options={EFFECT_LEVELS}
                  value={level}
                  labelOf={levelLabel}
                  onChange={byHand(SETTERS[selected])}
                />
              </div>
            )}
          </div>
        </div>
        <p className="section-foot">
          {t(
            selected === 'eq'
              ? 'player.eq.description'
              : `player.${selected}Description`,
          )}
        </p>
      </section>

      {/* One is turned off where it is; from two on, all of them at once. */}
      {INSPECTOR_KEYS.filter(isOn).length > 1 && (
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
