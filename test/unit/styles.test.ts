import { describe, expect, it } from 'vitest';

import { RATE_MAX, RATE_MIN } from '@/lib/player';
import {
  REFERENCE_BPM,
  STYLE_IDS,
  STYLE_INTENSITIES,
  styleFollowsTempo,
  styleSettings,
  tempoLean,
  TEMPO_LEAN_MAX,
} from '@/lib/styles';

describe('styles', () => {
  it('a song at the reference tempo gets the recipe exactly', () => {
    expect(styleSettings('slowed', 'medium', REFERENCE_BPM).rate).toBe(0.85);
    expect(styleSettings('ultraSlowed', 'high', REFERENCE_BPM).rate).toBe(0.65);
    expect(styleSettings('spedUp', 'medium', REFERENCE_BPM).rate).toBe(1.25);
  });

  it('an unknown tempo leans nothing', () => {
    expect(tempoLean(undefined)).toBe(1);
    expect(tempoLean(0)).toBe(1);
    expect(styleSettings('slowed', 'medium').rate).toBe(0.85);
  });

  it('a fast song is slowed further and sped up less; a slow one the opposite', () => {
    const fast = 160;
    const slow = 75;
    expect(styleSettings('slowed', 'medium', fast).rate).toBeLessThan(0.85);
    expect(styleSettings('slowed', 'medium', slow).rate).toBeGreaterThan(0.85);
    expect(styleSettings('spedUp', 'medium', fast).rate).toBeLessThan(1.25);
    expect(styleSettings('spedUp', 'medium', slow).rate).toBeGreaterThan(1.25);
  });

  it('the lean is capped, so an octave misread cannot throw the rate far', () => {
    expect(tempoLean(400)).toBeCloseTo(1 / TEMPO_LEAN_MAX, 9);
    expect(tempoLean(20)).toBeCloseTo(TEMPO_LEAN_MAX, 9);
  });

  it('every rate is a real slider stop inside the range', () => {
    for (const style of STYLE_IDS)
      for (const intensity of STYLE_INTENSITIES)
        for (const bpm of [undefined, 60, 90, 115, 140, 180]) {
          const { rate } = styleSettings(style, intensity, bpm);
          expect(rate).toBeGreaterThanOrEqual(RATE_MIN);
          expect(rate).toBeLessThanOrEqual(RATE_MAX);
          expect(Number((rate / 0.05).toFixed(6)) % 1).toBe(0);
        }
  });

  it('more intensity is always more of the edit', () => {
    for (const style of ['slowed', 'slowedReverb', 'ultraSlowed'] as const) {
      const [low, medium, high] = STYLE_INTENSITIES.map(
        i => styleSettings(style, i, REFERENCE_BPM).rate,
      );
      expect(low).toBeGreaterThan(medium);
      expect(medium).toBeGreaterThan(high);
    }
    const [low, medium, high] = STYLE_INTENSITIES.map(
      i => styleSettings('spedUp', i, REFERENCE_BPM).rate,
    );
    expect(low).toBeLessThan(medium);
    expect(medium).toBeLessThan(high);
  });

  it('each recipe writes the controls its name promises', () => {
    expect(styleSettings('slowed', 'low')).toMatchObject({
      keepPitch: false,
      reverb: 'off',
      bass: 'off',
    });
    expect(styleSettings('slowedReverb', 'high').reverb).toBe('high');
    expect(styleSettings('ultraSlowed', 'medium').reverb).toBe('medium');
    expect(styleSettings('bassBoosted', 'high')).toEqual({
      rate: 1,
      keepPitch: true,
      reverb: 'off',
      bass: 'high',
    });
    // Bass Boosted does not move the speed, so it never waits on a tempo.
    expect(styleSettings('bassBoosted', 'high', 170).rate).toBe(1);
    expect(styleFollowsTempo('bassBoosted')).toBe(false);
    expect(styleFollowsTempo('slowed')).toBe(true);
  });
});
