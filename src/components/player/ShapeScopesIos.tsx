import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { AppState, StyleSheet, View } from 'react-native';

import { useReducedMotion } from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Path,
  Stop,
} from 'react-native-svg';

import { useAppTheme } from '@/core';
import { sampleAudio } from '@/lib/analyser';
import { audioEngine } from '@/lib/audioEngine';
import { type EffectLevel } from '@/lib/shapeDsp';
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
} from '@/lib/shapeScopes';

export { SCOPE_HEIGHT } from '@/lib/shapeScopes';

/**
 * STUDIO PARAMETER SCOPES (iOS) — Equalizer, Echo, Reverb, Bass Boost, 8D and
 * Next Room, over one shared `LiveWave`. Every curve is `lib/shapeScopes.ts`,
 * which the web draws from too; this strokes them with react-native-svg.
 *
 * - A SCOPE DRAWS ITS OWN CURVE AND NO OTHER LINE. Each used to carry a zero
 *   line and band gridlines as well, which stacked up with the dividers as
 *   rows of horizontal lines (Juan, 2026-12-15). The one divider under it is
 *   `LiveWave`'s.
 * - Spring glide (`useGlide`) — ONE motion per change. An "edit wake" used
 *   to lift a paused scope to its playing pose for 650 ms after every change
 *   and drop it back, so each level switch moved twice (Juan, 2026-12-15:
 *   "goes up and then goes down"). A scope's pose follows Play alone.
 * - The live wave stops its `rAF` completely once paused and settled.
 */

/**
 * Standard iOS 26 inset-grouped Form top cell inset (`15pt`) and horizontal
 * bleed (`20pt`): extending the SVG viewBox upward by `15pt` (`BLEED_TOP`) and
 * horizontally by `±20pt` (`BLEED_X`) while pairing `ScopeRowIos` with the
 * section's first control row in one centered `VStack` cell lets the `64pt`
 * scope sit flush against the card's top, left, and right borders on every
 * iPhone width (`375pt`..`440pt`) without vertical edge cutoffs or triggering
 * iOS 26's `52pt` `defaultMinListRowHeight` on a standalone scope cell.
 */
const BLEED_TOP = 15;
export const SCOPE_BLEED_X = 20;
const SVG_HEIGHT = SCOPE_HEIGHT + BLEED_TOP;

/** iOS's own separator on a dark sheet's card, sampled off this Form. */
const SHEET_SEPARATOR_DARK = '#404043';

const fadeStops = (color: string, opacity: number) =>
  FADE.map(([offset, share]) => (
    <Stop
      key={offset}
      offset={offset}
      stopColor={color}
      stopOpacity={opacity * share}
    />
  ));

const isAppBackgrounded = (): boolean =>
  AppState.currentState !== 'active' && AppState.currentState !== 'unknown';

export function useGlide(
  target: readonly number[],
  spans: readonly number[],
  reduceMotion = false,
): number[] {
  const key = target.join('|');
  const goal = useRef<number[]>([...target]);
  goal.current = [...target];
  const pos = useRef<number[]>([...target]);
  const vel = useRef<number[]>(target.map(() => 0));
  const [values, setValues] = useState(() => [...target]);

  useEffect(() => {
    const to = goal.current;
    const rest = () => {
      pos.current = [...goal.current];
      vel.current = goal.current.map(() => 0);
      setValues(prev =>
        prev.some((v, i) => v !== goal.current[i]) ? [...goal.current] : prev,
      );
    };
    if (
      pos.current.length !== to.length ||
      glideRests(pos.current, vel.current, to, spans) ||
      reduceMotion ||
      isAppBackgrounded()
    ) {
      rest();
      return;
    }

    let raf = 0;
    let last = performance.now();
    const sub = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') return;
      cancelAnimationFrame(raf);
      rest();
    });
    const tick = (now: number) => {
      const dt = Math.max(0.001, Math.min(0.1, (now - last) / 1000));
      last = now;
      stepGlide(pos.current, vel.current, to, dt);
      if (glideRests(pos.current, vel.current, to, spans)) {
        rest();
        return;
      }
      setValues([...pos.current]);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      sub.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reduceMotion]);

  return values;
}

const useSvgId = (prefix: string) =>
  `${prefix}-${useId().replace(/[^\w-]/g, '')}`;

function ScopeBox({ width, children }: { width: number; children: ReactNode }) {
  const svgWidth = width + SCOPE_BLEED_X * 2;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.box, { width: svgWidth }]}
    >
      {width > 0 ? (
        <Svg
          width={svgWidth}
          height={SVG_HEIGHT}
          viewBox={`${-SCOPE_BLEED_X} ${-BLEED_TOP} ${svgWidth} ${SVG_HEIGHT}`}
          style={styles.svg}
        >
          {children}
        </Svg>
      ) : null}
    </View>
  );
}

/**
 * ONE LIVE WAVE BEHIND EVERY TAB (Juan, 2026-12-15). Each scope used to own
 * one, so a tab switch threw it away and grew another from zero — tiring to
 * watch when moving between effects. `ScopeRowIos` mounts this once, under
 * whichever scope is shown, and it never unmounts with them.
 *
 * The wave is fill only, fading to nothing at its base. THE DIVIDER UNDER THE
 * GRAPH IS HERE TOO, for the same reason: one line that never moves on a tab
 * switch. Taking it away was tried, and the graph read as cut off.
 */
export function LiveWave({
  playing,
  width,
}: {
  playing: boolean;
  width: number;
}) {
  const { colors, scheme } = useAppTheme();
  const reduceMotion = useReducedMotion();
  const fillId = useSvgId('wave-fill');
  const d = useLiveWavePath(playing, width, reduceMotion);
  return (
    <ScopeBox width={width}>
      <Defs>
        <LinearGradient
          id={fillId}
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="0"
          x2="0"
          y2={SCOPE_HEIGHT}
        >
          {fadeStops(colors.onSurface, FILL.wave[scheme])}
        </LinearGradient>
      </Defs>
      {d ? <Path d={d} fill={`url(#${fillId})`} /> : null}
      <Line
        x1={-SCOPE_BLEED_X}
        x2={width + SCOPE_BLEED_X}
        y1={SCOPE_HEIGHT - 0.5}
        y2={SCOPE_HEIGHT - 0.5}
        stroke={scheme === 'dark' ? SHEET_SEPARATOR_DARK : colors.listSeparator}
        strokeWidth={1}
      />
    </ScopeBox>
  );
}

function useLiveWavePath(
  playing: boolean,
  width: number,
  reduceMotion: boolean,
): string {
  const [pathD, setPathD] = useState('');
  const waveRef = useRef(restingWave());
  const playingRef = useRef(playing);
  playingRef.current = playing;

  useEffect(() => {
    const wave = waveRef.current;
    if (width <= 4 || reduceMotion || (!playing && waveRests(wave))) {
      setPathD('');
      return;
    }

    const raw = new Float32Array(WAVE.bins);
    let raf = 0;
    let last = performance.now();

    const loop = (now: number) => {
      if (isAppBackgrounded()) {
        raf = 0;
        return;
      }
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const isPlaying = playingRef.current;
      const heard =
        isPlaying && sampleAudio(raw, WAVE.loHz, WAVE.hiHz).active ? raw : null;
      const d = stepWave(wave, heard, isPlaying, dt, width);
      setPathD(prev => (prev === d ? prev : d));
      if (!d && !isPlaying) {
        wave.bins.fill(0);
        wave.gate = 0;
        return;
      }
      raf = requestAnimationFrame(loop);
    };

    const sub = AppState.addEventListener('change', nextState => {
      if (nextState !== 'active') {
        cancelAnimationFrame(raf);
        raf = 0;
      } else if (!raf && (playingRef.current || !waveRests(wave))) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    });

    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      sub.remove();
    };
  }, [playing, width, reduceMotion]);

  return pathD;
}

/** A trace: its halo in dark, then the ink. */
function Trace({
  line,
  glow,
  opacity,
}: {
  line: string;
  /** The halo's strength, 0 for none. */
  glow: number;
  opacity: number;
}) {
  const { colors, scheme } = useAppTheme();
  return (
    <>
      {scheme === 'dark' && glow > 0 ? (
        <Path
          d={line}
          fill="none"
          stroke={GLOW.color}
          strokeWidth={GLOW.width}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={GLOW.opacity * glow}
        />
      ) : null}
      <Path
        d={line}
        fill="none"
        stroke={colors.onSurface}
        strokeWidth={TRACE_WIDTH}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={opacity}
      />
    </>
  );
}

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
  const { colors, scheme } = useAppTheme();
  const fillId = useSvgId('scope-fill');
  const opacity = scopeOpacities(active, playing);
  return (
    <ScopeBox width={width}>
      <Defs>
        <LinearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          {split
            ? ([1, 0, 1] as const).map((share, i) => (
                <Stop
                  key={i}
                  offset={`${i * 50}%`}
                  stopColor={colors.onSurface}
                  stopOpacity={FILL.eq[scheme] * share}
                />
              ))
            : fadeStops(colors.onSurface, FILL.curve[scheme])}
        </LinearGradient>
      </Defs>
      <Path d={area} fill={`url(#${fillId})`} opacity={opacity.area} />
      <Trace
        line={line}
        glow={active && playing ? 1 : 0}
        opacity={opacity.line}
      />
    </ScopeBox>
  );
}

type ScopeProps = { level: EffectLevel; playing: boolean; width: number };

export function EqScope({
  gains,
  playing,
  width,
}: {
  gains: readonly number[];
  playing: boolean;
  width: number;
}) {
  const values = useGlide(eqPose(gains, playing), EQ_SPANS, useReducedMotion());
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

/** An effect's scope: its pose for a level, glided, drawn as its curve. */
const effectScope = (
  pose: (level: EffectLevel, playing: boolean) => number[],
  spans: readonly number[],
  path: (values: readonly number[], width: number) => ScopePath,
) =>
  function EffectScope({ level, playing, width }: ScopeProps) {
    const values = useGlide(pose(level, playing), spans, useReducedMotion());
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

/** Where the lap is drawn: see `stepOrbit`. */
function useOrbitPhase(
  run: boolean,
  hzRef: { current: number },
  reduceMotion: boolean,
): number {
  const phaseRef = useRef(audioEngine.orbitState()?.phase ?? 0);
  const [phase, setPhase] = useState(phaseRef.current);
  useEffect(() => {
    if (!run || reduceMotion) return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      if (isAppBackgrounded()) {
        raf = 0;
        return;
      }
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      phaseRef.current = stepOrbit(
        phaseRef.current,
        hzRef.current,
        dt,
        audioEngine.orbitState(),
      );
      setPhase(phaseRef.current);
      raf = requestAnimationFrame(loop);
    };
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        cancelAnimationFrame(raf);
        raf = 0;
      } else if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }
    });
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      sub.remove();
    };
  }, [run, reduceMotion, hzRef]);
  return phase;
}

export function EightDScope({ level, playing, width }: ScopeProps) {
  const { colors } = useAppTheme();
  const reduceMotion = useReducedMotion();
  const lastOn = useRef<Exclude<EffectLevel, 'off'>>('medium');
  if (level !== 'off') lastOn.current = level;
  const values = useGlide(
    orbitPose(level, playing, lastOn.current),
    ORBIT_SPANS,
    reduceMotion,
  );
  const [depth, , hz, opacity] = values;
  const hzRef = useRef(hz);
  hzRef.current = hz;
  const phase = useOrbitPhase(
    playing && (level !== 'off' || depth > 0.001),
    hzRef,
    reduceMotion,
  );
  const { headY, line } = orbitPath(values, phase, width);
  return (
    <ScopeBox width={width}>
      <Trace
        line={line}
        glow={depth > 0.001 ? Math.min(1, depth / 0.6) : 0}
        opacity={opacity}
      />
      <Circle
        cx={width}
        cy={headY}
        r={ORBIT_DOT_R}
        fill={colors.onSurface}
        opacity={opacity}
      />
    </ScopeBox>
  );
}

const styles = StyleSheet.create({
  box: {
    height: SCOPE_HEIGHT,
  },
  svg: {
    marginTop: -BLEED_TOP,
  },
});
