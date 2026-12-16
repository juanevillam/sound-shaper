import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { formatTime } from '@app/lib/player';

import {
  isTabHidden,
  prefersReducedMotion,
  sampleAudio,
  stepEnvelope,
} from '../analyser';
import { useScheme } from '../appearance';
import { createClip, updateClip, type Clip } from '../clips';
import { t } from '../i18n';
import type { Sound } from '../library';
import { cue, pause, playClip, scrubTo, usePlayer } from '../player';
import { noteClipSaved } from '../trophies';
import {
  levelAt,
  useWaveform,
  type Waveform,
  type WaveformState,
} from '../waveform';

import { PlayPauseGlyph } from './glyphs';
import { showToast } from './Toast';

/**
 * THE CLIP EDITOR — the app's ClipTrimEditor (Voice Memos' trim anatomy,
 * producing a clip) on the web: a ZOOMED waveform panning under a fixed
 * centred playhead at 100px a second, the ruler panning with it, the
 * selection as a wash between two draggable edge lines; a full-track
 * OVERVIEW carrying the selection frame; the large timecode; ±15 and play.
 * The scale never changes — the waveform moves, the coordinates stand still.
 *
 * Same studio instrument family as `NowPlaying` and `ShapePanel`: at rest the
 * waveform and readouts sit calm in monochrome ink; while playing or trimming,
 * phosphor contrast rises on the selected range, playhead pass, timecode, and
 * active edge timestamp, then settles over `--dur-settle` (450 ms).
 */

const PPS = 100;
const WAVE_HEIGHT = 224;
const RULER_HEIGHT = 28;
const BAND_BOTTOM_PAD = 10;
const WAVE_INK_RATIO = 0.78;
const BAR_PITCH = 4.5;
const BAR_WIDTH = 2;
const TRACK_EDGE_PAD = 40;
const EDGE_TOUCH = 22;
const OVERVIEW_HEIGHT = 56;
const OVERVIEW_BAR_PITCH = 2.5;
const OVERVIEW_BAR_WIDTH = 1.5;
const CAP_WIDTH = 14;
const MIN_GAP_S = 1;
const SKIP_S = 15;
/** The bone's share of the ink's height, where the wave will stand. */
const BONE_LEVEL = 0.18;
const BAND_BONE = Math.round(BONE_LEVEL * WAVE_HEIGHT * WAVE_INK_RATIO);
const OVERVIEW_BONE = Math.round(BONE_LEVEL * OVERVIEW_HEIGHT);
const INK_IN_MS = 220;
const BONE_OUT_MS = 180;

const PALETTES = {
  dark: {
    ink: '245 245 245',
    accent: '0 145 255',
    playhead: '#ff4245',
    panel: 'rgb(255 255 255 / 0.075)',
    muted: 'rgb(235 235 245 / 0.6)',
    halo: 'rgb(22 22 22 / 0.6)',
    phosphorRgb: '165 215 255',
  },
  light: {
    ink: '0 0 0',
    accent: '0 136 255',
    playhead: '#ff383c',
    panel: 'rgb(0 0 0 / 0.05)',
    muted: 'rgb(60 60 67 / 0.6)',
    halo: 'rgb(242 242 247 / 0.6)',
    phosphorRgb: '',
  },
};

/** A canvas sized to its box at the device's pixel ratio. */
const useCanvas = (height: number) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    setWidth(Math.round(canvas.clientWidth));
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.round(entry.contentRect.width)),
    );
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const context = () => {
    const canvas = ref.current;
    if (!canvas || !width) return null;
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== width * ratio || canvas.height !== height * ratio) {
      canvas.width = width * ratio;
      canvas.height = height * ratio;
    }
    const ctx = canvas.getContext('2d');
    ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx?.clearRect(0, 0, width, height);
    return ctx;
  };

  return { ref, width, context };
};

/**
 * Smoothly ramps a 0..1 phosphor glow factor (`160 ms` rise while `live`,
 * `450 ms` settle back to `0` at rest) and blends live post-DSP audio energy
 * while playing. Stops `rAF` completely once settled.
 */
function useLiveGlow(live: boolean, playing: boolean): number {
  const [glow, setGlow] = useState(0);

  useEffect(() => {
    if (prefersReducedMotion() || isTabHidden()) {
      setGlow(live ? 0.75 : 0);
      return;
    }

    let raf = 0;
    let last = performance.now();
    let base = glow;
    let audioBoost = 0;

    const tick = (now: number) => {
      if (isTabHidden()) {
        raf = 0;
        return;
      }
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const target = live ? 1 : 0;
      base = stepEnvelope(base, target, dt, 0.1, 0.22);

      if (playing) {
        const sample = sampleAudio();
        const level = sample.active ? Math.min(1, sample.rms * 2.4) : 0;
        audioBoost = stepEnvelope(audioBoost, level, dt, 0.08, 0.3);
      } else {
        audioBoost = stepEnvelope(audioBoost, 0, dt, 0.08, 0.25);
      }

      const combined = base * (playing ? 0.68 + 0.32 * audioBoost : 0.85);
      if (!playing && Math.abs(base - target) < 0.006) {
        setGlow(target * 0.85);
        return;
      }
      setGlow(combined);
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (isTabHidden()) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, playing]);

  return glow;
}

/**
 * THE WAVE ARRIVES AS A CROSSFADE — the app's. While the sound is being read a
 * solid bone holds its place: flat bars stood there before, and a quiet
 * recording looks just like them. A wave already in hand stands at once,
 * because nothing arrived. `ink` is how far the bars are in, 0 to 1.
 */
const useArrival = (state: WaveformState['state']) => {
  const [ink, setInk] = useState(state === 'ready' ? 1 : 0);
  const [bone, setBone] = useState(state === 'loading');
  const there = useRef(state === 'ready');

  useEffect(() => {
    if (state === 'loading') {
      there.current = false;
      setInk(0);
      setBone(true);
      return;
    }
    const gone = setTimeout(() => setBone(false), BONE_OUT_MS);
    let frame = 0;
    if (state === 'ready' && !there.current) {
      there.current = true;
      let from = 0;
      const step = (now: number) => {
        from ||= now;
        const at = Math.min(1, (now - from) / INK_IN_MS);
        setInk(at < 0.5 ? 2 * at * at : 1 - 2 * (1 - at) ** 2);
        if (at < 1) frame = requestAnimationFrame(step);
      };
      // Behind another tab no frame comes, and it has to be there anyway.
      if (isTabHidden()) setInk(1);
      else frame = requestAnimationFrame(step);
    }
    return () => {
      clearTimeout(gone);
      if (frame) {
        cancelAnimationFrame(frame);
        setInk(1);
      }
    };
  }, [state]);

  return {
    bone: bone && (state === 'loading' ? 'is-waiting' : 'is-leaving'),
    ink,
  };
};
type Arrival = ReturnType<typeof useArrival>;

type Drag =
  | { kind: 'scrub'; x0: number; base: number; head: number }
  | { kind: 'start' | 'end' }
  | { kind: 'seek'; head: number };

export function ClipEditor({
  sound,
  clip,
  onDone,
}: {
  sound: Sound;
  clip: Clip | null;
  onDone: () => void;
}) {
  const wave = useWaveform(sound.id, sound.audioUrl);
  const arrival = useArrival(wave.state);
  const position = usePlayer(s => s.position);
  const playing = usePlayer(s => s.playing);
  const engineDuration = usePlayer(s => s.duration);
  const duration = Math.max(
    1,
    engineDuration || (sound.durationMs ?? 0) / 1000,
  );

  // Entry pauses and frames the playhead −7 … +8 (always a 15 s window when
  // the track allows, matching iOS `useClipTrimScreen`); a clip being edited
  // opens on its own range with the playhead at its start.
  const [range, setRange] = useState<[number, number]>(() => {
    if (clip) return [clip.startMs / 1000, clip.endMs / 1000];
    const initialStart = Math.max(0, Math.round(position - 7));
    const initialEnd = Math.max(
      Math.min(duration, initialStart + 15),
      Math.min(duration, initialStart + MIN_GAP_S),
    );
    return [initialStart, initialEnd];
  });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [activeEdge, setActiveEdge] = useState<'start' | 'end' | null>(null);
  const [start, end] = range;

  useEffect(() => {
    cue(sound);
    pause();
    if (clip) scrubTo(clip.startMs / 1000);
    // Once, on entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The sound changed under the editor (skip or deletion): leave, as iOS does.
  const soundIdRef = useRef(sound.id);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  useEffect(() => {
    if (sound.id !== soundIdRef.current) onDoneRef.current();
  }, [sound.id]);

  const head =
    drag && (drag.kind === 'scrub' || drag.kind === 'seek')
      ? drag.head
      : position;

  const interacting = drag !== null || activeEdge !== null;
  const live = playing || interacting;
  const glow = useLiveGlow(live, playing);
  const movingEdge =
    activeEdge ??
    (drag?.kind === 'start' || drag?.kind === 'end' ? drag.kind : null);

  const play = () => {
    if (playing) return pause();
    const inside = head >= start && head < end - 0.25;
    void playClip(
      sound.id,
      { id: 'trim', startMs: start * 1000, endMs: end * 1000 },
      { from: inside ? head : undefined, once: true },
    );
  };

  const skip = (by: number) =>
    scrubTo(Math.min(Math.max(head + by, 0), duration));

  const setEdge = (edge: 'start' | 'end', seconds: number) =>
    setRange(([s, e]) =>
      edge === 'start'
        ? [Math.min(Math.max(seconds, 0), e - MIN_GAP_S), e]
        : [s, Math.max(Math.min(seconds, duration), s + MIN_GAP_S)],
    );

  return (
    <div className="editor">
      <Band
        arrival={arrival}
        waveform={wave.state === 'ready' ? wave.waveform : null}
        failed={wave.state === 'failed'}
        duration={duration}
        head={head}
        start={start}
        end={end}
        playing={playing}
        glow={glow}
        drag={drag}
        setDrag={setDrag}
        setEdge={setEdge}
      />

      <div className="editor-overview">
        <Overview
          arrival={arrival}
          waveform={wave.state === 'ready' ? wave.waveform : null}
          duration={duration}
          head={head}
          start={start}
          end={end}
          glow={glow}
          setDrag={setDrag}
          setActiveEdge={setActiveEdge}
          setEdge={setEdge}
        />
        <div className="editor-caption">
          <span className={movingEdge === 'start' ? 'is-live' : undefined}>
            {formatTime(start)}
          </span>
          <span className={movingEdge !== null ? 'is-live' : undefined}>
            {formatTime(end - start)}
          </span>
          <span className={movingEdge === 'end' ? 'is-live' : undefined}>
            {formatTime(end)}
          </span>
        </div>
      </div>

      {/* The handles, for a keyboard and a screen reader. */}
      <input
        className="sr"
        type="range"
        min={0}
        max={duration}
        step={0.1}
        value={start}
        aria-label={t('player.clips.startHandle')}
        aria-valuetext={formatTime(start)}
        onChange={e => setEdge('start', Number(e.target.value))}
      />
      <input
        className="sr"
        type="range"
        min={0}
        max={duration}
        step={0.1}
        value={end}
        aria-label={t('player.clips.endHandle')}
        aria-valuetext={formatTime(end)}
        onChange={e => setEdge('end', Number(e.target.value))}
      />

      <div
        className={live ? 'editor-timecode is-live' : 'editor-timecode'}
        aria-live="off"
      >
        {formatTime(head)}
      </div>

      <div className="transport">
        <button
          type="button"
          tabIndex={0}
          className="glyph skip15"
          onClick={() => skip(-SKIP_S)}
        >
          <SkipGlyph back />
          <span className="sr">
            {t('player.clips.skipBack', { s: String(SKIP_S) })}
          </span>
        </button>
        <button
          type="button"
          tabIndex={0}
          className="glyph play"
          onClick={play}
        >
          <PlayPauseGlyph playing={playing} />
          <span className="sr">
            {playing ? t('player.pause') : t('player.play')}
          </span>
        </button>
        <button
          type="button"
          tabIndex={0}
          className="glyph skip15"
          onClick={() => skip(SKIP_S)}
        >
          <SkipGlyph />
          <span className="sr">
            {t('player.clips.skipForward', { s: String(SKIP_S) })}
          </span>
        </button>
      </div>

      <EditorCommit
        range={range}
        clip={clip}
        soundId={sound.id}
        onDone={onDone}
      />
    </div>
  );
}

// The commit lives in the sheet's bar; this hands Home what it needs.
let commit: (() => void) | null = null;
export const commitClipEditor = () => commit?.();

const EditorCommit = ({
  range,
  clip,
  soundId,
  onDone,
}: {
  range: [number, number];
  clip: Clip | null;
  soundId: string;
  onDone: () => void;
}) => {
  useEffect(() => {
    commit = () => {
      const value = {
        startMs: Math.round(range[0] * 1000),
        endMs: Math.round(range[1] * 1000),
      };
      const write = clip
        ? updateClip(soundId, clip.id, value)
        : createClip(soundId, value);
      if (!clip) {
        // Re-framing moves the range and nothing else; only a new clip
        // counts toward Clipper and Splicer.
        noteClipSaved();
      }
      write.catch(() => showToast(t('snackbar.clip-save-failed')));
      showToast(t(clip ? 'snackbar.clip-updated' : 'snackbar.clip-created'));
      pause();
      onDone();
    };
    return () => {
      commit = null;
    };
  });
  return null;
};

function Band({
  arrival,
  waveform,
  failed,
  duration,
  head,
  start,
  end,
  playing,
  glow,
  drag,
  setDrag,
  setEdge,
}: {
  arrival: Arrival;
  waveform: Waveform | null;
  failed: boolean;
  duration: number;
  head: number;
  start: number;
  end: number;
  playing: boolean;
  glow: number;
  drag: Drag | null;
  setDrag: (drag: Drag | null) => void;
  setEdge: (edge: 'start' | 'end', seconds: number) => void;
}) {
  const height = WAVE_HEIGHT + RULER_HEIGHT + BAND_BOTTOM_PAD;
  const { ref, width, context } = useCanvas(height);
  const {
    ink: INK,
    accent: ACCENT,
    playhead: PLAYHEAD,
    panel: PANEL,
    muted: MUTED,
    halo: HALO,
    phosphorRgb: PHOSPHOR_RGB,
  } = PALETTES[useScheme()];

  useLayoutEffect(() => {
    const ctx = context();
    if (!ctx) return;
    const mid = width / 2;
    const x = (s: number) => mid + (s - head) * PPS;

    // The track's panel, overhanging its ends so the first bar breathes.
    ctx.fillStyle = PANEL;
    ctx.beginPath();
    ctx.roundRect(
      x(0) - TRACK_EDGE_PAD,
      0,
      duration * PPS + TRACK_EDGE_PAD * 2,
      height,
      16,
    );
    ctx.fill();

    // The selection's wash.
    ctx.fillStyle = `rgb(${ACCENT} / 0.16)`;
    ctx.fillRect(x(start), 0, (end - start) * PPS, WAVE_HEIGHT);

    // Batched bar paths: one draw call for outside bars, one for inside bars
    // (plus played-inside bars while previewing), avoiding per-bar shadowBlur.
    const fromS = Math.max(0, head - mid / PPS);
    const toS = Math.min(duration, head + mid / PPS);
    const pitchS = BAR_PITCH / PPS;

    const outBars: { bx: number; by: number; bh: number }[] = [];
    const inBars: { bx: number; by: number; bh: number; played: boolean }[] =
      [];

    for (
      let k = Math.floor(fromS / pitchS);
      waveform && k * pitchS < toS;
      k += 1
    ) {
      const s = k * pitchS;
      const inRange = s >= start && s <= end;
      const level = levelAt(waveform, s, s + pitchS);
      const bh = Math.max(2, level * WAVE_HEIGHT * WAVE_INK_RATIO);
      const bx = x(s);
      const by = (WAVE_HEIGHT - bh) / 2;
      if (inRange) {
        inBars.push({ bx, by, bh, played: playing && s <= head });
      } else {
        outBars.push({ bx, by, bh });
      }
    }

    ctx.globalAlpha = arrival.ink;
    if (outBars.length > 0) {
      ctx.fillStyle = `rgb(${INK} / 0.35)`;
      ctx.beginPath();
      for (const b of outBars) ctx.rect(b.bx, b.by, BAR_WIDTH, b.bh);
      ctx.fill();
    }

    if (inBars.length > 0) {
      ctx.save();
      const alpha = 0.76 + 0.2 * glow;
      ctx.fillStyle = `rgb(${INK} / ${alpha.toFixed(3)})`;
      if (PHOSPHOR_RGB && glow > 0.01) {
        ctx.shadowColor = `rgb(${PHOSPHOR_RGB} / ${(0.24 * glow).toFixed(3)})`;
        ctx.shadowBlur = 3.5 * glow;
      }
      ctx.beginPath();
      for (const b of inBars) {
        if (!b.played) ctx.rect(b.bx, b.by, BAR_WIDTH, b.bh);
      }
      ctx.fill();

      // Bars already swept by the playhead during a live preview shine brighter.
      if (playing) {
        ctx.fillStyle = `rgb(${INK} / 0.98)`;
        if (PHOSPHOR_RGB && glow > 0.01) {
          ctx.shadowColor = `rgb(${PHOSPHOR_RGB} / ${(0.34 * glow).toFixed(3)})`;
          ctx.shadowBlur = 4.5 * glow;
        }
        ctx.beginPath();
        for (const b of inBars) {
          if (b.played) ctx.rect(b.bx, b.by, BAR_WIDTH, b.bh);
        }
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.globalAlpha = 1;

    // The ruler: a second per label, one minor tick at the half.
    ctx.fillStyle = MUTED;
    ctx.font = '500 12px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    for (let s = Math.floor(fromS * 2) / 2; s <= toS; s += 0.5) {
      const whole = Number.isInteger(s);
      ctx.fillRect(x(s) - 0.5, WAVE_HEIGHT, 1, whole ? 8 : 4);
      if (whole) ctx.fillText(formatTime(s), x(s), WAVE_HEIGHT + 22);
    }

    // The edges.
    ctx.fillStyle = `rgb(${ACCENT})`;
    for (const s of [start, end]) {
      ctx.beginPath();
      ctx.roundRect(x(s) - 1.5, 0, 3, WAVE_HEIGHT, 1.5);
      ctx.fill();
    }

    // The playhead: a line with Voice Memos' dots, over a ground-coloured
    // halo so the bars never strobe against it.
    ctx.fillStyle = HALO;
    ctx.fillRect(mid - 3, 0, 6, WAVE_HEIGHT);
    ctx.fillStyle = PLAYHEAD;
    ctx.fillRect(mid - 1, 0, 2, WAVE_HEIGHT);
    for (const y of [5, WAVE_HEIGHT - 5]) {
      ctx.beginPath();
      ctx.arc(mid, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (failed) {
      ctx.fillStyle = MUTED;
      ctx.font = '13px system-ui, -apple-system, sans-serif';
      ctx.fillText(
        t('player.clips.waveformUnavailable'),
        mid,
        WAVE_HEIGHT / 2 - 24,
      );
    }
  });

  const timeAt = (clientX: number) => {
    const rect = ref.current!.getBoundingClientRect();
    return head + (clientX - rect.left - width / 2) / PPS;
  };

  // As much of the track as the window shows.
  const boneFrom = Math.max(0, width / 2 - head * PPS);
  const boneTo = Math.min(width, width / 2 + (duration - head) * PPS);

  return (
    <div className="editor-stage editor-band">
      {arrival.bone && (
        <span
          className={`bone editor-bone ${arrival.bone}`}
          style={{
            left: boneFrom,
            top: (WAVE_HEIGHT - BAND_BONE) / 2,
            width: boneTo - boneFrom,
            height: BAND_BONE,
          }}
        />
      )}
      <canvas
        ref={ref}
        className={drag ? 'editor-band is-dragging' : 'editor-band'}
        style={{ height }}
        aria-hidden="true"
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const rect = e.currentTarget.getBoundingClientRect();
          const px = e.clientX - rect.left;
          const xs = width / 2 + (start - head) * PPS;
          const xe = width / 2 + (end - head) * PPS;
          if (Math.abs(px - xe) <= EDGE_TOUCH) setDrag({ kind: 'end' });
          else if (Math.abs(px - xs) <= EDGE_TOUCH) setDrag({ kind: 'start' });
          else setDrag({ kind: 'scrub', x0: e.clientX, base: head, head });
        }}
        onPointerMove={e => {
          if (!drag) return;
          if (drag.kind === 'start' || drag.kind === 'end')
            setEdge(drag.kind, timeAt(e.clientX));
          else if (drag.kind === 'scrub')
            setDrag({
              ...drag,
              head: Math.min(
                Math.max(drag.base - (e.clientX - drag.x0) / PPS, 0),
                duration,
              ),
            });
        }}
        onPointerUp={() => {
          if (drag?.kind === 'scrub') scrubTo(drag.head);
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
      />
    </div>
  );
}

function Overview({
  arrival,
  waveform,
  duration,
  head,
  start,
  end,
  glow,
  setDrag,
  setActiveEdge,
  setEdge,
}: {
  arrival: Arrival;
  waveform: Waveform | null;
  duration: number;
  head: number;
  start: number;
  end: number;
  glow: number;
  setDrag: (drag: Drag | null) => void;
  setActiveEdge: (edge: 'start' | 'end' | null) => void;
  setEdge: (edge: 'start' | 'end', seconds: number) => void;
}) {
  const { ref, width, context } = useCanvas(OVERVIEW_HEIGHT);
  const {
    ink: INK,
    accent: ACCENT,
    playhead: PLAYHEAD,
    panel: PANEL,
    phosphorRgb: PHOSPHOR_RGB,
  } = PALETTES[useScheme()];
  const [held, setHeld] = useState<'start' | 'end' | 'seek' | null>(null);
  // The frame's caps stand outside the range, so the track sits inset by one.
  const inner = Math.max(1, width - CAP_WIDTH * 2);
  const x = (s: number) => CAP_WIDTH + (s / duration) * inner;

  useLayoutEffect(() => {
    const ctx = context();
    if (!ctx) return;

    ctx.fillStyle = PANEL;
    ctx.beginPath();
    ctx.roundRect(0, 0, width, OVERVIEW_HEIGHT, 8);
    ctx.fill();

    const bars = waveform ? Math.floor(inner / OVERVIEW_BAR_PITCH) : 0;
    const pitchS = (OVERVIEW_BAR_PITCH / inner) * duration;

    ctx.globalAlpha = arrival.ink;
    ctx.fillStyle = `rgb(${INK} / 0.34)`;
    ctx.beginPath();
    for (let i = 0; waveform && i < bars; i += 1) {
      const s = i * pitchS;
      if (s >= start && s <= end) continue;
      const level = levelAt(waveform, s, (i + 1) * pitchS);
      const h = Math.max(1.5, level * (OVERVIEW_HEIGHT - 12));
      ctx.rect(
        CAP_WIDTH + i * OVERVIEW_BAR_PITCH,
        (OVERVIEW_HEIGHT - h) / 2,
        OVERVIEW_BAR_WIDTH,
        h,
      );
    }
    ctx.fill();

    ctx.save();
    ctx.fillStyle = `rgb(${INK} / ${(0.76 + 0.16 * glow).toFixed(3)})`;
    if (PHOSPHOR_RGB && glow > 0.01) {
      ctx.shadowColor = `rgb(${PHOSPHOR_RGB} / ${(0.22 * glow).toFixed(3)})`;
      ctx.shadowBlur = 3 * glow;
    }
    ctx.beginPath();
    for (let i = 0; waveform && i < bars; i += 1) {
      const s = i * pitchS;
      if (s < start || s > end) continue;
      const level = levelAt(waveform, s, (i + 1) * pitchS);
      const h = Math.max(1.5, level * (OVERVIEW_HEIGHT - 12));
      ctx.rect(
        CAP_WIDTH + i * OVERVIEW_BAR_PITCH,
        (OVERVIEW_HEIGHT - h) / 2,
        OVERVIEW_BAR_WIDTH,
        h,
      );
    }
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;

    // The selection frame: rails top and bottom, a cap at each end with a
    // chevron pointing in — the app's ClipTrimFrame.
    const left = x(start) - CAP_WIDTH;
    const right = x(end) + CAP_WIDTH;
    ctx.fillStyle = `rgb(${ACCENT})`;
    ctx.beginPath();
    ctx.roundRect(left, 0, right - left, OVERVIEW_HEIGHT, 7);
    ctx.roundRect(x(start), 4, x(end) - x(start), OVERVIEW_HEIGHT - 8, 2);
    ctx.fill('evenodd');
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const mid = OVERVIEW_HEIGHT / 2;
    ctx.beginPath();
    ctx.moveTo(left + 9, mid - 5);
    ctx.lineTo(left + 5, mid);
    ctx.lineTo(left + 9, mid + 5);
    ctx.moveTo(right - 9, mid - 5);
    ctx.lineTo(right - 5, mid);
    ctx.lineTo(right - 9, mid + 5);
    ctx.stroke();

    ctx.fillStyle = PLAYHEAD;
    ctx.fillRect(x(head) - 1, 2, 2, OVERVIEW_HEIGHT - 4);
  });

  const timeAt = (clientX: number) => {
    const rect = ref.current!.getBoundingClientRect();
    return ((clientX - rect.left - CAP_WIDTH) / inner) * duration;
  };

  return (
    <div className="editor-stage">
      {arrival.bone && (
        <span
          className={`bone editor-bone ${arrival.bone}`}
          style={{
            left: CAP_WIDTH,
            right: CAP_WIDTH,
            top: (OVERVIEW_HEIGHT - OVERVIEW_BONE) / 2,
            height: OVERVIEW_BONE,
          }}
        />
      )}
      <canvas
        ref={ref}
        className="editor-strip"
        style={{ height: OVERVIEW_HEIGHT }}
        aria-hidden="true"
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
          if (Math.abs(px - (x(end) + CAP_WIDTH / 2)) <= CAP_WIDTH + 8) {
            setHeld('end');
            setActiveEdge('end');
          } else if (
            Math.abs(px - (x(start) - CAP_WIDTH / 2)) <=
            CAP_WIDTH + 8
          ) {
            setHeld('start');
            setActiveEdge('start');
          } else {
            setHeld('seek');
            setDrag({ kind: 'seek', head: timeAt(e.clientX) });
          }
        }}
        onPointerMove={e => {
          if (held === 'start' || held === 'end')
            setEdge(held, timeAt(e.clientX));
          else if (held === 'seek')
            setDrag({
              kind: 'seek',
              head: Math.min(Math.max(timeAt(e.clientX), 0), duration),
            });
        }}
        onPointerUp={e => {
          if (held === 'seek')
            scrubTo(Math.min(Math.max(timeAt(e.clientX), 0), duration));
          setHeld(null);
          setActiveEdge(null);
          setDrag(null);
        }}
        onPointerCancel={() => {
          setHeld(null);
          setActiveEdge(null);
          setDrag(null);
        }}
      />
    </div>
  );
}

/** Apple's gobackward.15 / goforward.15: an open arrow round the number. */
const SkipGlyph = ({ back }: { back?: boolean }) => (
  <svg viewBox="0 0 32 32" aria-hidden="true">
    <g transform={back ? 'matrix(-1 0 0 1 32 0)' : undefined}>
      <path
        d="M16 5.5A10.5 10.5 0 1 0 26.5 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path d="M15 1.8 20.4 5.5 15 9.2Z" fill="currentColor" />
    </g>
    <text
      x="16"
      y="20"
      textAnchor="middle"
      fontSize="10"
      fontWeight="700"
      fill="currentColor"
      fontFamily="system-ui, -apple-system, sans-serif"
    >
      15
    </text>
  </svg>
);
