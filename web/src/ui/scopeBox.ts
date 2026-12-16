import { audioEngine } from '@app/lib/audioEngine';
import type { EffectLevel } from '@app/lib/shapeDsp';
import type { ShapeEffect } from '@app/lib/shapeEffects';
import {
  BASS_SPANS,
  bassPath,
  bassPose,
  ECHO_SPANS,
  echoPath,
  echoPose,
  EQ_SPANS,
  eqPath,
  eqPose,
  FADE,
  FILL,
  glideRests,
  GLOW,
  ORBIT_DOT_R,
  ORBIT_SPANS,
  orbitPath,
  orbitPose,
  restingWave,
  REVERB_SPANS,
  reverbPath,
  reverbPose,
  ROOM_SPANS,
  roomPath,
  roomPose,
  SCOPE_HEIGHT,
  scopeOpacities,
  stepGlide,
  stepOrbit,
  stepWave,
  TRACE_WIDTH,
  WAVE,
  waveRests,
  type ScopePath,
} from '@app/lib/shapeScopes';

import { isTabHidden, prefersReducedMotion, sampleAudio } from '../analyser';

/**
 * THE SHAPE INSPECTOR'S SCOPES, as the app's `ShapeScopesIos.tsx` draws them:
 * every curve, fade and pose is `lib/shapeScopes.ts`, shared, and this strokes
 * them with the browser's own SVG. That file has the why of the rules here: a
 * scope draws its own curve and no other line, moves once per change, and
 * stands over ONE live wave that never goes away with a tab.
 *
 * Plain DOM, one frame loop for all of it, and it stops when nothing moves:
 * the app's web and juanevillam.com each give it a box in their own card.
 */
export type ScopeView = {
  tab: 'eq' | ShapeEffect;
  /** The effect's level; the Equalizer is told its gains instead. */
  level: EffectLevel;
  gains: readonly number[];
  playing: boolean;
  scheme: 'light' | 'dark';
};

type Curve = {
  pose: (view: ScopeView) => number[];
  spans: readonly number[];
  path: (values: readonly number[], width: number) => ScopePath;
};
const curve = (
  pose: (level: EffectLevel, playing: boolean) => number[],
  spans: readonly number[],
  path: Curve['path'],
): Curve => ({ pose: v => pose(v.level, v.playing), spans, path });

/** Every scope but the 8D one: a curve over its fill. */
const CURVES: Record<Exclude<ScopeView['tab'], 'eightD'>, Curve> = {
  eq: { pose: v => eqPose(v.gains, v.playing), spans: EQ_SPANS, path: eqPath },
  echo: curve(echoPose, ECHO_SPANS, echoPath),
  reverb: curve(reverbPose, REVERB_SPANS, reverbPath),
  bassBoost: curve(bassPose, BASS_SPANS, bassPath),
  nextRoom: curve(roomPose, ROOM_SPANS, roomPath),
};

const SVG = 'http://www.w3.org/2000/svg';
const svgOf = (
  name: string,
  attributes: Record<string, string | number> = {},
) => {
  const el = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes))
    el.setAttribute(key, String(value));
  return el;
};
const stop = (offset: string | number, opacity: number) =>
  svgOf('stop', {
    offset,
    'stop-color': 'var(--ink)',
    'stop-opacity': opacity,
  });
const fadeStops = (opacity: number) =>
  FADE.map(([offset, share]) => stop(offset, opacity * share));

let made = 0;

export const scopeBox = (box: HTMLElement) => {
  made += 1;
  const waveId = `scope-wave-${made}`;
  const fillId = `scope-fill-${made}`;

  // The wave under, the curve over it: two pictures in one place.
  const waveSvg = svgOf('svg', { 'aria-hidden': 'true' });
  const waveFill = svgOf('linearGradient', {
    id: waveId,
    gradientUnits: 'userSpaceOnUse',
    x1: 0,
    y1: 0,
    x2: 0,
    y2: SCOPE_HEIGHT,
  });
  const wavePath = svgOf('path', { fill: `url(#${waveId})` });
  const svg = svgOf('svg', { 'aria-hidden': 'true' });
  const fill = svgOf('linearGradient', {
    id: fillId,
    x1: 0,
    y1: 0,
    x2: 0,
    y2: 1,
  });
  const area = svgOf('path', { fill: `url(#${fillId})` });
  const trace = { class: 'scope-trace' };
  const halo = svgOf('path', {
    ...trace,
    stroke: GLOW.color,
    'stroke-width': GLOW.width,
  });
  const line = svgOf('path', {
    ...trace,
    stroke: 'var(--ink)',
    'stroke-width': TRACE_WIDTH,
  });
  const dot = svgOf('circle', { r: ORBIT_DOT_R, fill: 'var(--ink)' });
  for (const [parent, gradient, ...shapes] of [
    [waveSvg, waveFill, wavePath],
    [svg, fill, area, halo, line, dot],
  ]) {
    const defs = svgOf('defs');
    defs.append(gradient);
    parent.append(defs, ...shapes);
  }
  box.replaceChildren(waveSvg, svg);

  let width = 0;
  let view: ScopeView | null = null;
  /** The values on their way, on the spring every scope shares. */
  let pos: number[] = [];
  let vel: number[] = [];
  let spans: readonly number[] = [];
  let lastOn: Exclude<EffectLevel, 'off'> = 'medium';
  let phase = 0;
  let wave = restingWave();
  const heard = new Float32Array(WAVE.bins);
  let sounding = false;
  let raf = 0;
  let last = 0;

  const poseOf = (v: ScopeView) =>
    v.tab === 'eightD'
      ? orbitPose(v.level, v.playing, lastOn)
      : CURVES[v.tab].pose(v);
  const gliding = () => !!view && !glideRests(pos, vel, poseOf(view), spans);
  const turning = () =>
    view?.tab === 'eightD' &&
    view.playing &&
    (view.level !== 'off' || pos[0] > 0.001);

  const ink = (d: string, opacity: number, glow: number) => {
    line.setAttribute('d', d);
    line.setAttribute('opacity', String(opacity));
    const glows = glow > 0 && view?.scheme === 'dark';
    halo.setAttribute('d', glows ? d : '');
    halo.setAttribute('opacity', String(GLOW.opacity * glow));
  };

  const draw = () => {
    if (!view || !width) return;
    if (view.tab === 'eightD') {
      const [depth, , , opacity] = pos;
      const { headY, line: d } = orbitPath(pos, phase, width);
      area.setAttribute('d', '');
      ink(d, opacity, depth > 0.001 ? Math.min(1, depth / 0.6) : 0);
      dot.setAttribute('cx', String(width));
      dot.setAttribute('cy', String(headY));
      dot.setAttribute('opacity', String(opacity));
      return;
    }
    const { playing, tab } = view;
    const active =
      tab === 'eq' ? view.gains.some(g => g !== 0) : view.level !== 'off';
    const paths = CURVES[tab].path(pos, width);
    const opacity = scopeOpacities(active, playing);
    area.setAttribute('d', paths.area);
    area.setAttribute('opacity', String(opacity.area));
    ink(paths.line, opacity.line, active && playing ? 1 : 0);
    dot.setAttribute('opacity', '0');
  };

  const paint = () => {
    if (!view) return;
    const { scheme, tab } = view;
    waveFill.replaceChildren(...fadeStops(FILL.wave[scheme]));
    // The Equalizer's fill goes both ways out of the middle.
    fill.replaceChildren(
      ...(tab === 'eq'
        ? [1, 0, 1].map((share, i) =>
            stop(`${i * 50}%`, FILL.eq[scheme] * share),
          )
        : fadeStops(FILL.curve[scheme])),
    );
  };

  const stepLiveWave = (dt: number) => {
    const playing = !!view?.playing;
    const sound =
      playing && sampleAudio(heard, WAVE.loHz, WAVE.hiHz).active ? heard : null;
    const d = stepWave(wave, sound, playing, dt, width);
    wavePath.setAttribute('d', d);
    if (!playing && (!d || waveRests(wave))) {
      wave = restingWave();
      wavePath.setAttribute('d', '');
      sounding = false;
    }
  };

  const frame = (now: number) => {
    raf = 0;
    const dt = Math.max(0.001, Math.min(0.1, (now - last) / 1000));
    last = now;
    if (!view) return;
    if (sounding) stepLiveWave(dt);
    const glides = gliding();
    const turns = turning();
    if (glides) {
      const target = poseOf(view);
      stepGlide(pos, vel, target, dt);
      if (glideRests(pos, vel, target, spans)) {
        pos = target;
        vel = target.map(() => 0);
      }
    }
    if (turns) phase = stepOrbit(phase, pos[2], dt, audioEngine.orbitState());
    if (glides || turns) draw();
    wake(now);
  };
  /** Only while something moves, and not behind another tab. */
  const wake = (from = performance.now()) => {
    if (raf || isTabHidden() || prefersReducedMotion()) return;
    if (!sounding && !gliding() && !turning()) return;
    last = from;
    raf = requestAnimationFrame(frame);
  };
  const rest = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  const onVisibility = () => (isTabHidden() ? rest() : wake());
  document.addEventListener('visibilitychange', onVisibility);

  const measure = () => {
    // In the drawing's own units, whatever size the box draws it at.
    const tall = svg.clientHeight || SCOPE_HEIGHT;
    const wide = Math.round((box.clientWidth * SCOPE_HEIGHT) / tall);
    if (!wide || wide === width) return;
    width = wide;
    for (const el of [waveSvg, svg])
      el.setAttribute('viewBox', `0 0 ${width} ${SCOPE_HEIGHT}`);
    draw();
  };
  const observer = new ResizeObserver(measure);
  observer.observe(box);

  return {
    /** What to show now. A new tab lands; a new value glides. */
    show: (next: ScopeView) => {
      const before = view;
      view = next;
      if (next.level !== 'off') lastOn = next.level;
      const swapped = before?.tab !== next.tab;
      if (swapped) {
        if (next.tab === 'eightD') {
          if (next.level === 'off') lastOn = 'medium';
          phase = audioEngine.orbitState()?.phase ?? 0;
          spans = ORBIT_SPANS;
        } else spans = CURVES[next.tab].spans;
      }
      if (swapped || prefersReducedMotion()) {
        pos = poseOf(next);
        vel = pos.map(() => 0);
      }
      if (swapped || before?.scheme !== next.scheme) paint();
      if (next.playing) sounding = true;
      measure();
      draw();
      wake();
    },
    stop: () => {
      rest();
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      box.replaceChildren();
    },
  };
};
export type ScopeBox = ReturnType<typeof scopeBox>;
