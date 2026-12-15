import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { audioEngine } from '@app/lib/audioEngine';
import type { EffectLevel } from '@app/lib/shapeDsp';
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
import { useScheme } from '../appearance';

/**
 * THE SHAPE INSPECTOR'S SCOPES, as the app's `ShapeScopesIos.tsx` draws them:
 * every curve, fade and pose is `lib/shapeScopes.ts`, shared, and this strokes
 * them with the browser's own SVG. That file has the why of the rules here: a
 * scope draws its own curve and no other line, moves once per change, and
 * stands over ONE live wave that never unmounts with a tab.
 */

/** Run `step` every frame while `on`, and not behind another tab. */
const useFrames = (on: boolean, step: (dt: number) => boolean | void) => {
  const latest = useRef(step);
  latest.current = step;
  useEffect(() => {
    if (!on) return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.max(0.001, Math.min(0.1, (now - last) / 1000));
      last = now;
      raf = latest.current(dt) === false ? 0 : requestAnimationFrame(loop);
    };
    const start = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      raf = isTabHidden() ? 0 : requestAnimationFrame(loop);
    };
    start();
    document.addEventListener('visibilitychange', start);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', start);
    };
  }, [on]);
};

/** The values on their way to `target`, on the spring every scope shares. */
const useGlide = (
  target: readonly number[],
  spans: readonly number[],
): number[] => {
  const pos = useRef([...target]);
  const vel = useRef(target.map(() => 0));
  const [values, setValues] = useState(() => [...target]);
  const moving =
    !prefersReducedMotion() &&
    !glideRests(pos.current, vel.current, target, spans);

  useFrames(moving, dt => {
    stepGlide(pos.current, vel.current, target, dt);
    const rests = glideRests(pos.current, vel.current, target, spans);
    if (rests) {
      pos.current = [...target];
      vel.current = target.map(() => 0);
    }
    setValues([...pos.current]);
    return !rests;
  });
  if (prefersReducedMotion()) {
    pos.current = [...target];
    return pos.current;
  }
  return values;
};

const useSvgId = (prefix: string) =>
  `${prefix}-${useId().replace(/[^\w-]/g, '')}`;

const Svg = ({ children, width }: { children: ReactNode; width: number }) => (
  <svg viewBox={`0 0 ${width} ${SCOPE_HEIGHT}`} aria-hidden="true">
    {children}
  </svg>
);

const FadeStops = ({ opacity }: { opacity: number }) =>
  FADE.map(([offset, share]) => (
    <stop
      key={offset}
      offset={offset}
      stopColor="var(--ink)"
      stopOpacity={opacity * share}
    />
  ));

/** The graph's place in the card: its width measured once, and the wave. */
export function ScopeBox({
  children,
  playing,
}: {
  children: (width: number) => ReactNode;
  playing: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(Math.round(el.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={box} className="scope" aria-hidden="true">
      {width > 0 && (
        <>
          <LiveWave playing={playing} width={width} />
          {children(width)}
        </>
      )}
    </div>
  );
}

function LiveWave({ playing, width }: { playing: boolean; width: number }) {
  const scheme = useScheme();
  const fillId = useSvgId('wave');
  const path = useRef<SVGPathElement>(null);
  const wave = useRef(restingWave());
  const raw = useRef(new Float32Array(WAVE.bins));
  const [sounding, setSounding] = useState(false);
  useEffect(() => {
    if (playing) setSounding(true);
  }, [playing]);

  useFrames(sounding && !prefersReducedMotion(), dt => {
    const heard =
      playing && sampleAudio(raw.current, WAVE.loHz, WAVE.hiHz).active
        ? raw.current
        : null;
    const d = stepWave(wave.current, heard, playing, dt, width);
    path.current?.setAttribute('d', d);
    if (!playing && (!d || waveRests(wave.current))) {
      wave.current = restingWave();
      path.current?.setAttribute('d', '');
      setSounding(false);
      return false;
    }
  });

  return (
    <Svg width={width}>
      <defs>
        <linearGradient
          id={fillId}
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="0"
          x2="0"
          y2={SCOPE_HEIGHT}
        >
          <FadeStops opacity={FILL.wave[scheme]} />
        </linearGradient>
      </defs>
      <path ref={path} fill={`url(#${fillId})`} />
    </Svg>
  );
}

/** A trace: its halo in dark, then the ink. */
const Trace = ({
  glow,
  line,
  opacity,
}: {
  line: string;
  /** The halo's strength, 0 for none. */
  glow: number;
  opacity: number;
}) => {
  const scheme = useScheme();
  return (
    <>
      {scheme === 'dark' && glow > 0 && (
        <path
          d={line}
          className="scope-trace"
          stroke={GLOW.color}
          strokeWidth={GLOW.width}
          opacity={GLOW.opacity * glow}
        />
      )}
      <path
        d={line}
        className="scope-trace"
        stroke="var(--ink)"
        strokeWidth={TRACE_WIDTH}
        opacity={opacity}
      />
    </>
  );
};

/** A curve over its fill: every scope but the 8D one. */
function CurveScope({
  active,
  path: { area, line },
  playing,
  split = false,
  width,
}: {
  active: boolean;
  path: ScopePath;
  playing: boolean;
  /** The Equalizer's fill: both ways out of the middle. */
  split?: boolean;
  width: number;
}) {
  const scheme = useScheme();
  const fillId = useSvgId('scope');
  const opacity = scopeOpacities(active, playing);
  return (
    <Svg width={width}>
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          {split ? (
            [1, 0, 1].map((share, i) => (
              <stop
                key={i}
                offset={`${i * 50}%`}
                stopColor="var(--ink)"
                stopOpacity={FILL.eq[scheme] * share}
              />
            ))
          ) : (
            <FadeStops opacity={FILL.curve[scheme]} />
          )}
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${fillId})`} opacity={opacity.area} />
      <Trace
        line={line}
        glow={active && playing ? 1 : 0}
        opacity={opacity.line}
      />
    </Svg>
  );
}

export function EqScope({
  gains,
  playing,
  width,
}: {
  gains: readonly number[];
  playing: boolean;
  width: number;
}) {
  const values = useGlide(eqPose(gains, playing), EQ_SPANS);
  return (
    <CurveScope
      active={gains.some(g => g !== 0)}
      path={eqPath(values, width)}
      playing={playing}
      split
      width={width}
    />
  );
}

type ScopeProps = { level: EffectLevel; playing: boolean; width: number };

/** An effect's scope: its pose for a level, glided, drawn as its curve. */
const effectScope = (
  pose: (level: EffectLevel, playing: boolean) => number[],
  spans: readonly number[],
  path: (values: readonly number[], width: number) => ScopePath,
) =>
  function EffectScope({ level, playing, width }: ScopeProps) {
    const values = useGlide(pose(level, playing), spans);
    return (
      <CurveScope
        active={level !== 'off'}
        path={path(values, width)}
        playing={playing}
        width={width}
      />
    );
  };

export const EchoScope = effectScope(echoPose, ECHO_SPANS, echoPath);
export const ReverbScope = effectScope(reverbPose, REVERB_SPANS, reverbPath);
export const BassBoostScope = effectScope(bassPose, BASS_SPANS, bassPath);
export const NextRoomScope = effectScope(roomPose, ROOM_SPANS, roomPath);

export function EightDScope({ level, playing, width }: ScopeProps) {
  const lastOn = useRef<Exclude<EffectLevel, 'off'>>('medium');
  if (level !== 'off') lastOn.current = level;
  const values = useGlide(
    orbitPose(level, playing, lastOn.current),
    ORBIT_SPANS,
  );
  const [depth, , hz, opacity] = values;
  const [phase, setPhase] = useState(
    () => audioEngine.orbitState()?.phase ?? 0,
  );
  useFrames(
    playing && (level !== 'off' || depth > 0.001) && !prefersReducedMotion(),
    dt => setPhase(p => stepOrbit(p, hz, dt, audioEngine.orbitState())),
  );
  const { headY, line } = orbitPath(values, phase, width);
  return (
    <Svg width={width}>
      <Trace
        line={line}
        glow={depth > 0.001 ? Math.min(1, depth / 0.6) : 0}
        opacity={opacity}
      />
      <circle
        cx={width}
        cy={headY}
        r={ORBIT_DOT_R}
        fill="var(--ink)"
        opacity={opacity}
      />
    </Svg>
  );
}
