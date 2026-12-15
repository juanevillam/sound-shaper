import { describe, expect, it } from 'vitest';

import {
  DJ_TARGET_DB,
  djLevelDb,
  stateLoudnessDb,
} from '../../src/lib/autoDj/loudness';
import { restState, type DjState } from '../../src/lib/autoDj/plan';
import { curve, DJ_SETS } from '../../src/lib/autoDj/setLibrary';

/** An untouched sound, but for what is being asked about. */
const only = (state: Partial<DjState>): DjState => ({
  ...restState(),
  ...state,
});

describe('stateLoudnessDb', () => {
  it('reads an untouched sound as 0 dB', () => {
    expect(stateLoudnessDb(only({}))).toBeCloseTo(0, 5);
  });

  it('puts the shaped presets within a dB and a half of each other', () => {
    const presets = [
      [3, 2, 0, -1, -2],
      [-4, -2, 2, 3, -2],
      [-2, -2, 0, 1, 4],
      [2, 2, -1, -3, -5],
      [-3, -2, 2, 4, 2],
    ].map(gains => stateLoudnessDb(only({ gains })));
    expect(Math.max(...presets) - Math.min(...presets)).toBeLessThan(1.5);
  });

  it('grows quieter with each level of everything that costs level', () => {
    for (const key of ['nextRoom', 'echo', 'reverb', 'bass'] as const) {
      const steps = (['off', 'low', 'medium', 'high'] as const).map(level =>
        stateLoudnessDb(only({ [key]: level })),
      );
      steps.slice(1).forEach((x, i) => expect(x, key).toBeLessThan(steps[i]));
    }
  });
});

describe('djLevelDb', () => {
  it('only ever takes level away', () => {
    expect(djLevelDb(only({}))).toBeCloseTo(DJ_TARGET_DB, 5);
    expect(djLevelDb(only({ nextRoom: 'high', echo: 'high' }))).toBe(0);
  });

  it('never meets a scene in the library too far down to hold', () => {
    for (const set of DJ_SETS) {
      for (const key of ['verse', 'drop', 'turn', 'fall'] as const) {
        const { eq, ...scene } = set[key];
        expect(
          stateLoudnessDb({ ...scene, gains: curve(eq), nextRoom: 'off' }),
          `${set.name} ${key}`,
        ).toBeGreaterThan(DJ_TARGET_DB - 2.5);
      }
    }
  });
});
