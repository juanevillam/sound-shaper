import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { GRID_MIN_HEIGHT } from '@app/lib/autoDj/pads';
import { ACTIVE_AUTO_DJ_MODES } from '@app/lib/autoDj/plan';
import { djSet, setNumber } from '@app/lib/autoDj/setLibrary';
import { useDjHoverStore } from '@app/store/djHover';
import { create } from 'zustand';

import { prefersReducedMotion } from '../analyser';
import { useAutoDj } from '../autoDj';
import { playDjSet, setAutoDjMode, shuffleDjSet, stopAutoDj } from '../djDesk';
import { t } from '../i18n';
import { usePlayer } from '../player';

import { DjFamilyHeads, DjPadGrid } from './DjPadGrid';
import {
  djReadout,
  endSweep,
  LONG_WAIT_MS,
  padName,
  runSweep,
} from './djWords';
import { ShuffleGlyph, StopGlyph } from './glyphs';
import { Segmented } from './Segmented';

/**
 * DJ JUAN'S OWN SHEET — the app's `dj-juan.tsx`, which has the why of it: what
 * is playing, the pads, and what he mixes. Shuffle and Stop are the bar's.
 */

// ── A shuffle's light, which the bar starts and the pads show ─────────────

/** The pad a running shuffle is over, or null. */
const useSweep = create<{ cursor: number | null }>()(() => ({ cursor: null }));
const onSweep = (cursor: number | null) => useSweep.setState({ cursor });
const stopSweep = () => {
  endSweep();
  onSweep(null);
};

const onShuffle = () => {
  stopSweep();
  // The set is chosen and on its way at once; the light only catches up.
  const id = shuffleDjSet();
  if (!prefersReducedMotion()) runSweep(id, onSweep);
};

/** The bar's trailing pill. Stop keeps its place while he is off, dimmed. */
export const DjActions = () => {
  const on = useAutoDj(s => s.on);
  return (
    <span className="glass-pill">
      <button
        type="button"
        tabIndex={0}
        disabled={!on}
        onClick={e => {
          // Stopped, this one switches off, and the focus would fall to nothing.
          (e.currentTarget.nextElementSibling as HTMLElement).focus();
          stopAutoDj();
        }}
      >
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
  const dj = useAutoDj(s => s);
  const slow = useLongWait(dj.on && dj.stage === null);
  const { line, tempo } = djReadout(dj, shown, sweeping, slow);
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
      {/* Spoken: what plays, and not what a pointer is passing over. */}
      <span className="sr" aria-live="polite">
        {active === null ? '' : dj.status === 'failed' ? line : padName(active)}
      </span>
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
  useEffect(() => stopSweep, []);

  const onPick = (id: number) => {
    stopSweep();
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
