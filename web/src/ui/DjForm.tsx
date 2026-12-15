import { memo, useEffect, useRef, useState } from 'react';

import { ACTIVE_AUTO_DJ_MODES } from '@app/lib/autoDj/plan';
import {
  DJ_COLUMNS,
  DJ_FAMILIES,
  DJ_ROWS,
  DJ_SETS,
  djSet,
  setNumber,
  type DjSet,
} from '@app/lib/autoDj/setLibrary';
import {
  nextCue,
  padDistance,
  sweepPath,
  sweepTimes,
} from '@app/lib/autoDj/stage';

import { prefersReducedMotion } from '../analyser';
import {
  autoDjState,
  playDjSet,
  setAutoDjMode,
  shuffleDjSet,
  stopAutoDj,
  useAutoDj,
} from '../autoDj';
import { t } from '../i18n';
import { playerState, usePlayer } from '../player';

import { ShuffleGlyph, StopGlyph } from './glyphs';

/**
 * DJ JUAN'S OWN SHEET — the app's `dj-juan` screen and `DjPadGrid`: the set
 * that is playing, what it is doing and what is coming, all 70 sets as pads,
 * and the deck under them. Those files hold the why of every number here.
 */

const SWEEP_STEPS = 14;
const SWEEP_MS = 900;
const RING_DELAY = 0.09;

/** "Ultra Slowed + Reverb" — everything on at the moment, by name. */
const useDoing = (): string => {
  const speed = useAutoDj(s => s.speed);
  return usePlayer(
    s =>
      [
        speed === 'original' ? null : t(`player.style.${speed}`),
        s.reverb === 'off' ? null : t('player.reverb'),
        s.echo === 'off' ? null : t('player.echo'),
        s.bass === 'off' ? null : t('player.bassBoost'),
        s.eightD === 'off' ? null : t('player.eightD'),
        s.nextRoom === 'off' ? null : t('player.nextRoom'),
      ]
        .filter(Boolean)
        .join(' + ') || t('player.style.original'),
  );
};

/** "Next: Drop in 4 bars", or how the reading is going before there is one. */
const useComing = (): string => {
  const on = useAutoDj(s => s.on);
  const mode = useAutoDj(s => s.mode);
  const stage = useAutoDj(s => s.stage);
  const ready = useAutoDj(s => s.ready);
  const total = useAutoDj(s => s.total);
  // A string out of the selector, so a position every frame re-renders this
  // line only when its words change.
  const coming = usePlayer(s => {
    if (!stage) return null;
    const cue = nextCue(stage, s.position);
    const what =
      cue.what !== 'cut'
        ? t(`player.dj.cue.${cue.what}`)
        : mode === 'sound'
          ? t('player.dj.cue.restart')
          : (s.queue.find(x => x.id === stage.next?.soundId)?.name ??
            t('player.dj.cue.cut'));
    const key =
      cue.unit === 'seconds'
        ? 'player.dj.inSeconds'
        : cue.count === 1
          ? 'player.dj.inOneBar'
          : 'player.dj.inBars';
    return t(key, { n: String(cue.count), what });
  });
  if (!on) return t('player.dj.idle');
  if (coming) return coming;
  return mode === 'all' && total > 0
    ? t('player.dj.readingLibrary', {
        ready: String(ready),
        total: String(total),
      })
    : t('player.dj.readingSound');
};

function Readout({ shown }: { shown: number | null }) {
  const on = useAutoDj(s => s.on);
  const beatS = useAutoDj(s => s.stage?.beatS ?? 0);
  const rate = usePlayer(s => s.rate);
  const doing = useDoing();
  const coming = useComing();
  return (
    <div className="dj-readout">
      <div className="dj-line">
        <span className={shown === null ? 'dj-number is-idle' : 'dj-number'}>
          {shown === null ? '000' : setNumber(shown)}
        </span>
        <span className="dj-name">
          <strong>
            {shown === null ? t('player.dj.choose') : djSet(shown).name}
          </strong>
          <span>{on ? doing : ' '}</span>
        </span>
        {on && beatS > 0 && (
          <span className="dj-tempo">
            <strong>{Math.round((60 / beatS) * rate)}</strong>
            <span>BPM</span>
          </span>
        )}
      </div>
      <p>{coming}</p>
    </div>
  );
}

const cellOf = (id: number): React.CSSProperties => ({
  gridColumn: ((id - 1) % DJ_COLUMNS) + 1,
  gridRow: Math.floor((id - 1) / DJ_COLUMNS) + 1,
});

const Pad = memo(function Pad({
  set,
  state,
  onPick,
}: {
  set: DjSet;
  state: 'on' | 'next' | 'off';
  onPick: (id: number) => void;
}) {
  return (
    <button
      type="button"
      className={`dj-pad is-${state}`}
      style={
        {
          ...cellOf(set.id),
          '--heat': (set.heat - 1) / (DJ_ROWS - 1),
        } as React.CSSProperties
      }
      aria-pressed={state === 'on'}
      aria-label={t('player.dj.pad', {
        n: String(set.id),
        name: set.name,
        family: t(`player.dj.family.${set.family}`),
      })}
      title={set.name}
      onClick={() => onPick(set.id)}
    >
      {setNumber(set.id)}
    </button>
  );
});

/** The beat, travelling out from the playing pad: one layer per ring. */
const Rings = memo(function Rings({ active }: { active: number }) {
  const box = useRef<HTMLDivElement>(null);
  const playing = usePlayer(s => s.playing);

  useEffect(() => {
    const rings = [...(box.current?.children ?? [])] as HTMLElement[];
    if (!playing) return;
    let frame = requestAnimationFrame(function draw() {
      frame = requestAnimationFrame(draw);
      const { stage } = autoDjState();
      const beat =
        stage && stage.beatS > 0
          ? (playerState().position - stage.firstBarS) / stage.beatS
          : null;
      rings.forEach((el, i) => {
        const ring = i + 1;
        const reach = 1 - ring / DJ_ROWS;
        if (beat === null) {
          el.style.opacity = '0';
          return;
        }
        const at = beat - ring * RING_DELAY;
        const phase = at - Math.floor(at);
        const first = ((Math.floor(at) % 4) + 4) % 4 === 0;
        const swell =
          phase < 0.12 ? phase / 0.12 : Math.exp(-(phase - 0.12) * 4.2);
        el.style.opacity = String(swell * reach * reach * (first ? 1 : 0.55));
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      rings.forEach(el => (el.style.opacity = '0'));
    };
  }, [playing, active]);

  return (
    <div ref={box} className="dj-rings" aria-hidden="true">
      {Array.from({ length: DJ_ROWS - 1 }, (_, i) => (
        <div key={i} className="dj-grid">
          {DJ_SETS.filter(
            s => padDistance(s.id, active, DJ_COLUMNS) === i + 1,
          ).map(s => (
            <i key={s.id} style={cellOf(s.id)} />
          ))}
        </div>
      ))}
    </div>
  );
});

export function DjForm() {
  const on = useAutoDj(s => s.on);
  const mode = useAutoDj(s => s.mode);
  const setId = useAutoDj(s => s.setId);
  const nextId = useAutoDj(s => s.stage?.next?.setId ?? null);

  /** The pad a running shuffle is over, or null. */
  const [cursor, setCursor] = useState<number | null>(null);
  const sweep = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => sweep.current.forEach(clearTimeout), []);

  const endSweep = () => {
    sweep.current.forEach(clearTimeout);
    sweep.current = [];
    setCursor(null);
  };
  const [onPick] = useState(() => (id: number) => {
    endSweep();
    playDjSet(id);
  });

  const onShuffle = () => {
    endSweep();
    // The set is chosen and on its way at once; the light only catches up.
    const id = shuffleDjSet();
    if (prefersReducedMotion()) return;
    const path = sweepPath(id, DJ_SETS.length, SWEEP_STEPS, Math.random);
    setCursor(path[0]);
    sweep.current = sweepTimes(SWEEP_STEPS, SWEEP_MS).map((ms, i) =>
      setTimeout(
        () => setCursor(i === SWEEP_STEPS - 1 ? null : path[i + 1]),
        ms,
      ),
    );
  };

  const active = on ? setId : null;
  const lit = cursor ?? active;
  const next =
    on && mode === 'all' && cursor === null && nextId !== active
      ? nextId
      : null;

  return (
    <div className="dj">
      <Readout shown={lit} />
      <div className="dj-board">
        <div className="dj-families" aria-hidden="true">
          {DJ_FAMILIES.map(family => (
            <span key={family}>{t(`player.dj.family.${family}`)}</span>
          ))}
        </div>
        <div className="dj-pads">
          <div className="dj-grid">
            {DJ_SETS.map(set => (
              <Pad
                key={set.id}
                set={set}
                onPick={onPick}
                state={set.id === lit ? 'on' : set.id === next ? 'next' : 'off'}
              />
            ))}
          </div>
          {active !== null && cursor === null && !prefersReducedMotion() && (
            <Rings active={active} />
          )}
        </div>
      </div>
      <div className="dj-deck">
        <div
          className="segmented"
          role="radiogroup"
          aria-label={t('player.autoDj')}
        >
          {ACTIVE_AUTO_DJ_MODES.map(m => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={m === mode}
              className={m === mode ? 'is-active' : ''}
              onClick={() => setAutoDjMode(m)}
            >
              {t(`player.dj.mode.${m}`)}
            </button>
          ))}
        </div>
        <div className="dj-buttons">
          <button type="button" className="pill is-primary" onClick={onShuffle}>
            <ShuffleGlyph />
            {t('player.dj.shuffle')}
          </button>
          {on && (
            <button
              type="button"
              className="pill"
              onClick={() => stopAutoDj({ restore: true })}
            >
              <StopGlyph />
              {t('player.dj.stop')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
