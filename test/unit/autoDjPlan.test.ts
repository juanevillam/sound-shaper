import { describe, expect, it } from 'vitest';

import {
  findDrops,
  isActiveAutoDjMode,
  nextMoveIndex,
  restState,
  stateAt,
  type Mix,
} from '../../src/lib/autoDj/plan';

const bars = [
  ...Array(8).fill(0.3),
  ...Array(16).fill(0.9),
  ...Array(8).fill(0.35),
  ...Array(16).fill(1),
  ...Array(4).fill(0.6),
];

describe('findDrops', () => {
  it('finds the drops where the music comes back in', () => {
    expect(findDrops(bars)).toEqual([8, 32]);
  });
});

describe('stateAt', () => {
  const mix: Mix = {
    setId: 1,
    moves: [
      { atS: 2, ...restState(), gains: [1, 1, 1, 1, 1], echo: 'low' },
      { atS: 5, nextRoom: 'medium', bass: 'high' },
      { atS: 9, rate: 0.7, speed: 'ultraSlowed', keepPitch: false },
    ],
  };

  it('folds every move up to the playhead', () => {
    expect(stateAt(mix, 6)).toEqual({
      ...restState(),
      gains: [1, 1, 1, 1, 1],
      echo: 'low',
      nextRoom: 'medium',
      bass: 'high',
    });
    expect(stateAt(mix, 9).speed).toBe('ultraSlowed');
  });

  it('finds the next move after a time', () => {
    expect(nextMoveIndex(mix, 0)).toBe(0);
    expect(nextMoveIndex(mix, 5)).toBe(2);
    expect(nextMoveIndex(mix, 1e9)).toBe(3);
  });
});

describe('isActiveAutoDjMode', () => {
  it('accepts the two ways to play, and nothing else', () => {
    expect(isActiveAutoDjMode('sound')).toBe(true);
    expect(isActiveAutoDjMode('all')).toBe(true);
    expect(isActiveAutoDjMode('off')).toBe(false);
    expect(isActiveAutoDjMode(null)).toBe(false);
  });
});
