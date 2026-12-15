import { describe, expect, it } from 'vitest';

import { EFFECT_LEVELS } from '../../src/lib/shapeDsp';
import {
  bassPath,
  bassPose,
  echoPath,
  echoPose,
  eqLevel,
  eqPath,
  eqPose,
  orbitPath,
  orbitPose,
  restingWave,
  reverbPath,
  reverbPose,
  roomPath,
  roomPose,
  SCOPE_HEIGHT,
  stepOrbit,
  stepWave,
  waveRests,
} from '../../src/lib/shapeScopes';

const ys = (d: string) =>
  [...d.matchAll(/[MLC ,](-?[\d.]+) (-?[\d.]+)/g)].map(m => Number(m[2]));

describe('the scopes', () => {
  it('keep every trace clear of the controls, at every level', () => {
    const lines = [true, false].flatMap(playing => [
      ...EFFECT_LEVELS.flatMap(level => [
        echoPath(echoPose(level, playing), 370).line,
        reverbPath(reverbPose(level, playing), 370).line,
        bassPath(bassPose(level, playing), 370).line,
        roomPath(roomPose(level, playing), 370).line,
        orbitPath(orbitPose(level, playing, 'high'), 1, 370).line,
      ]),
      eqPath(eqPose([12, 12, 12, 12, 12], playing), 370).line,
      eqPath(eqPose([-12, -12, -12, -12, -12], playing), 370).line,
    ]);
    for (const line of lines) {
      expect(Math.min(...ys(line))).toBeGreaterThanOrEqual(6);
      expect(Math.max(...ys(line))).toBeLessThanOrEqual(SCOPE_HEIGHT - 6);
    }
  });

  it('draws the wave while something sounds, and lets it rest after', () => {
    const wave = restingWave();
    const loud = new Float32Array(42).fill(0.8);
    expect(waveRests(wave)).toBe(true);
    for (let i = 0; i < 60; i += 1) stepWave(wave, loud, true, 1 / 60, 370);
    expect(stepWave(wave, loud, true, 1 / 60, 370)).not.toBe('');
    for (let i = 0; i < 200; i += 1) stepWave(wave, null, false, 1 / 60, 370);
    expect(stepWave(wave, null, false, 1 / 60, 370)).toBe('');
  });

  it('pulls the drawn lap onto the engine without a jump', () => {
    let phase = 0;
    for (let i = 0; i < 180; i += 1) {
      const engine = { phase: 2 + (2 * Math.PI * i) / (60 * 8) };
      const next = stepOrbit(phase, 1 / 8, 1 / 60, engine);
      expect(Math.abs(next - phase)).toBeLessThan(0.15);
      phase = next;
    }
    expect(phase).toBeCloseTo(2 + (2 * Math.PI * 179) / 480, 1);
  });
});

describe('eqLevel', () => {
  it('puts the curve in the steps the effects have', () => {
    expect(eqLevel([0, 0, 0, 0, 0])).toBe('off');
    expect(eqLevel([1, 0, 0, 0, 0])).toBe('low');
    expect(eqLevel([0, 0, -6, 0, 0])).toBe('medium');
    expect(eqLevel([12, 0, 0, 0, 0])).toBe('high');
  });
});
