import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { GRID_MIN_HEIGHT } from '@app/lib/autoDj/pads';
import { ACTIVE_AUTO_DJ_MODES, type DjState } from '@app/lib/autoDj/plan';
import {
  DJ_SETS,
  djSet,
  sceneRate,
  setNumber,
} from '@app/lib/autoDj/setLibrary';
import { sweepPath, sweepTimes } from '@app/lib/autoDj/stage';
import { useDjHoverStore } from '@app/store/djHover';
import { create } from 'zustand';

import { prefersReducedMotion } from '../analyser';
import {
  playDjSet,
  setAutoDjMode,
  shuffleDjSet,
  stopAutoDj,
  useAutoDj,
} from '../autoDj';
import { t } from '../i18n';
import { usePlayer } from '../player';

import { DjFamilyHeads, DjPadGrid } from './DjPadGrid';
import { ShuffleGlyph, StopGlyph } from './glyphs';
import { Segmented } from './Segmented';

/**
 * DJ JUAN'S OWN SHEET — the app's `dj-juan.tsx`, which has the why of it: what
 * is playing, the pads, and what he mixes. Shuffle and Stop are the bar's.
 */

// ── A shuffle's light, which the bar starts and the pads show ─────────────

const SWEEP_STEPS = 14;
const SWEEP_MS = 900;

/** The pad a running shuffle is over, or null. */
const useSweep = create<{ cursor: number | null }>()(() => ({ cursor: null }));
let sweep: ReturnType<typeof setTimeout>[] = [];
const endSweep = () => {
  sweep.forEach(clearTimeout);
  sweep = [];
  useSweep.setState({ cursor: null });
};

const onShuffle = () => {
  endSweep();
  // The set is chosen and on its way at once; the light only catches up.
  const id = shuffleDjSet();
  if (prefersReducedMotion()) return;
  const path = sweepPath(id, DJ_SETS.length, SWEEP_STEPS, Math.random);
  useSweep.setState({ cursor: path[0] });
  sweep = sweepTimes(SWEEP_STEPS, SWEEP_MS).map((ms, i) =>
    setTimeout(
      () =>
        useSweep.setState({
          cursor: i === SWEEP_STEPS - 1 ? null : path[i + 1],
        }),
      ms,
    ),
  );
};

/** The bar's trailing pill. Stop keeps its place while he is off, dimmed. */
export const DjActions = () => {
  const on = useAutoDj(s => s.on);
  return (
    <span className="glass-pill">
      <button type="button" tabIndex={0} disabled={!on} onClick={stopAutoDj}>
        <StopGlyph />
        <span className="sr">{t('player.dj.stop')}</span>
      </button>
      <button type="button" tabIndex={0} onClick={onShuffle}>
        <ShuffleGlyph />
        <span className="sr">{t('player.dj.shuffle')}</span>
      </button>
    </span>
  );
};

// ── The readout ───────────────────────────────────────────────────────────

type Effects = Pick<DjState, 'speed' | 'reverb' | 'echo' | 'bass' | 'eightD'> &
  Partial<Pick<DjState, 'nextRoom'>>;

/** "Ultra Slowed + Reverb" — everything on, by name. */
const effectsLine = ({
  bass,
  echo,
  eightD,
  nextRoom = 'off',
  reverb,
  speed,
}: Effects): string =>
  [
    speed === 'original' ? null : t(`player.style.${speed}`),
    reverb === 'off' ? null : t('player.reverb'),
    echo === 'off' ? null : t('player.echo'),
    bass === 'off' ? null : t('player.bassBoost'),
    eightD === 'off' ? null : t('player.eightD'),
    nextRoom === 'off' ? null : t('player.nextRoom'),
  ]
    .filter(Boolean)
    .join(' + ') || t('player.style.original');

/** How long a wait lasts before it is worth a word: the app's own. */
const LONG_WAIT_MS = 400;

const useLongWait = (waiting: boolean): boolean => {
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setLong(true), LONG_WAIT_MS);
    return () => {
      clearTimeout(timer);
      setLong(false);
    };
  }, [waiting]);
  return long;
};

/** A hand that hovers is told so; a finger slides. */
const HOVERS = '(hover: hover) and (pointer: fine)';

/** The line and the tempo belong to the set that is named, always. */
const useReadout = (shown: number | null, sweeping: boolean) => {
  const on = useAutoDj(s => s.on);
  const mode = useAutoDj(s => s.mode);
  const beatS = useAutoDj(s => s.stage?.beatS ?? 0);
  const mixing = useAutoDj(s => s.stage !== null);
  const look = useAutoDj(s => s.look);
  const ready = useAutoDj(s => s.ready);
  const total = useAutoDj(s => s.total);
  const slow = useLongWait(on && !mixing);

  if (shown === null || (!on && !sweeping)) {
    return {
      line: t(
        matchMedia(HOVERS).matches ? 'player.dj.idleHover' : 'player.dj.idle',
      ),
      tempo: null,
    };
  }
  const live = mixing && !sweeping ? look : null;
  const { verse } = djSet(shown);
  const bpm = beatS > 0 ? 60 / beatS : 0;
  const tempo = bpm
    ? Math.round(bpm * (live?.rate ?? sceneRate(verse, bpm)))
    : null;
  if (slow && !sweeping) {
    return {
      line:
        mode === 'all' && total > 0
          ? t('player.dj.readingLibrary', {
              ready: String(ready),
              total: String(total),
            })
          : t('player.dj.readingSound'),
      tempo,
    };
  }
  return { line: effectsLine(live ?? verse), tempo };
};

function Readout({
  active,
  cursor,
}: {
  active: number | null;
  cursor: number | null;
}) {
  const hover = useDjHoverStore(s => s.id);
  const shown = hover ?? cursor ?? active;
  const sweeping = cursor !== null || (hover !== null && hover !== active);
  const { line, tempo } = useReadout(shown, sweeping);
  return (
    <div className="dj-readout">
      <span className={shown === null ? 'dj-number is-idle' : 'dj-number'}>
        {shown === null ? '000' : setNumber(shown)}
      </span>
      <span className="dj-title">
        <strong>
          {shown === null ? t('player.dj.choose') : djSet(shown).name}
        </strong>
        {tempo !== null && (
          <span className="dj-tempo">
            {tempo}
            <small>BPM</small>
          </span>
        )}
      </span>
      <p>{line}</p>
    </div>
  );
}

// ── The sheet ─────────────────────────────────────────────────────────────

export function DjForm({ onClose }: { onClose: () => void }) {
  const on = useAutoDj(s => s.on);
  const mode = useAutoDj(s => s.mode);
  const setId = useAutoDj(s => s.setId);
  const stage = useAutoDj(s => s.stage);
  const playing = usePlayer(s => s.playing);
  const cursor = useSweep(s => s.cursor);
  const [picks, setPicks] = useState(0);
  useEffect(() => endSweep, []);

  const onPick = (id: number) => {
    endSweep();
    setPicks(n => n + 1);
    playDjSet(id);
  };

  /** A window too short for all the pads: they scroll. */
  const room = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useLayoutEffect(() => {
    const el = room.current;
    if (!el) return;
    const measure = () => setScrolls(el.clientHeight < GRID_MIN_HEIGHT);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const active = on ? setId : null;
  const next =
    on && mode === 'all' && stage?.next && stage.next.setId !== setId
      ? stage.next.setId
      : null;

  return (
    <div className="dj">
      <Readout active={active} cursor={cursor} />
      <hr />
      <DjFamilyHeads shown={cursor ?? active} />
      <div ref={room} className={scrolls ? 'dj-scroll scrolls' : 'dj-scroll'}>
        <DjPadGrid
          active={active}
          cursor={cursor}
          next={next}
          onClose={onClose}
          onPick={onPick}
          picks={picks}
          playing={playing}
          scrolls={scrolls}
          stage={stage}
        />
      </div>
      <hr />
      <Segmented
        className="is-large"
        label={t('player.autoDj')}
        options={ACTIVE_AUTO_DJ_MODES}
        value={mode}
        labelOf={m => t(`player.dj.mode.${m}`)}
        onChange={setAutoDjMode}
      />
    </div>
  );
}
