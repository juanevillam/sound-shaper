import { describe, expect, it } from 'vitest';

import { type DjStage } from '../../src/lib/autoDj/director';
import { restState, type DjState } from '../../src/lib/autoDj/plan';
import { DJ_COLUMNS, DJ_ROWS } from '../../src/lib/autoDj/setLibrary';
import {
  directShow,
  lightAt,
  reachOf,
  PICTURES,
  type Cue,
  type Figure,
} from '../../src/lib/autoDj/show';
import { nextPulse, pulseGait } from '../../src/lib/autoDj/stage';

// Two minutes at 120: calm, a drop, calm again, a second drop.
const stage: DjStage = {
  setId: 1,
  soundId: 'a',
  startS: 0,
  endS: 128,
  firstBarS: 0,
  beatS: 0.5,
  sure: Array<number>(80).fill(1),
  sections: [
    { kind: 'verse', startS: 0, endS: 32 },
    { kind: 'peak', startS: 32, endS: 64 },
    { kind: 'break', startS: 64, endS: 96 },
    { kind: 'peak', startS: 96, endS: 128 },
  ],
  next: null,
};

const play = (setId: number, look: DjState = restState()) => {
  const beats: { atS: number; peak: boolean; figures: Figure[] }[] = [];
  for (let at = -0.01; ; ) {
    const next = nextPulse(stage, at, 1);
    if (!next) return beats;
    beats.push({
      atS: next.atS,
      peak: next.peak,
      figures: directShow(setId, look, next).map(s => s.figure),
    });
    at = next.atS + 0.01;
  }
};

describe('directShow', () => {
  it('is the same show every time, and another for another set', () => {
    expect(play(7)).toEqual(play(7));
    const shows = new Set(
      Array.from({ length: 20 }, (_, i) => JSON.stringify(play(i + 1))),
    );
    expect(shows.size).toBeGreaterThan(15);
  });

  it('hits on nearly every beat, and on every one of a drop', () => {
    for (let id = 1; id <= 70; id += 1) {
      const share = (peak: boolean) => {
        const of = play(id).filter(b => b.peak === peak);
        return of.filter(b => b.figures.length).length / of.length;
      };
      expect(share(true)).toBe(1);
      expect(share(false)).toBeGreaterThan(0.8);
      expect(share(false)).toBeLessThan(1);
    }
  });

  it('lights the whole grid once a bar at most', () => {
    for (let id = 1; id <= 70; id += 1) {
      const whole = play(id)
        .filter(b => b.figures.includes('bloom'))
        .map(b => b.atS);
      whole.slice(1).forEach((at, i) => {
        expect(at - whole[i]).toBeGreaterThanOrEqual(4 * stage.beatS);
      });
    }
  });

  it('uses many figures over a song', () => {
    for (let id = 1; id <= 70; id += 1) {
      expect(new Set(play(id).flatMap(b => b.figures)).size).toBeGreaterThan(8);
    }
  });

  it('goes dark where the beat is not certain', () => {
    const unsure = { ...stage, sure: stage.sure.map((_, i) => +(i >= 8)) };
    for (const atS of [0.1, 8, 15.4]) {
      const pulse = nextPulse(unsure, atS, 1)!;
      expect(directShow(1, null, pulse)).toEqual([]);
    }
    expect(directShow(1, null, nextPulse(unsure, 15.9, 1)!)).not.toEqual([]);
    // A sound with no beat at all has nothing to be on.
    const still = nextPulse({ ...stage, beatS: 0 }, 4, 1)!;
    expect(directShow(1, null, still)).toEqual([]);
  });

  it('climbs through a build', () => {
    const build = (rise: number) =>
      directShow(1, null, {
        atS: 0,
        arrival: false,
        peak: false,
        strength: 0.5,
        rise,
        sure: true,
        beat: 20,
      })[0].strength;
    expect(build(0.9)).toBeGreaterThan(build(0.2));
  });

  it('draws a picture for a part, and lights the whole grid for a drop', () => {
    const at = (s: number) => play(3).find(b => b.atS === s)!.figures;
    expect(at(64)).toEqual(['picture']);
    expect(at(32)).toContain('bloom');
    expect(at(96)).toContain('bloom');
  });
});

describe('lightAt', () => {
  const figures: Figure[] = [
    'ring',
    'cross',
    'rows',
    'columns',
    'across',
    'down',
    'diagonal',
    'frame',
    'checker',
    'chase',
    'beams',
    'stripes',
    'halves',
    'quarters',
    'bars',
    'rain',
    'bloom',
    'picture',
  ];
  const cue = (figure: Figure, over: Partial<Cue> = {}): Cue => ({
    figure,
    front: 0,
    strength: 1,
    gait: pulseGait(restState()),
    column: 3,
    row: 5,
    wide: 1.13,
    tall: 0.87,
    flip: false,
    seed: 4,
    step: 2,
    wait: 0,
    levels: [1, 0.8, 0.6, 0.5, 0.4, 0.3, 0.2],
    picture: 1,
    ...over,
  });

  it('lights something, stays within 0 and 1, and is gone at the end', () => {
    for (const figure of figures) {
      for (const flip of [false, true]) {
        let least = 0;
        let most = 0;
        let left = 0;
        for (let front = -2.4; front <= reachOf(figure); front += 0.2) {
          left = 0;
          for (let c = 0; c < DJ_COLUMNS; c += 1) {
            for (let r = 0; r < DJ_ROWS; r += 1) {
              const light = lightAt(cue(figure, { flip, front }), c, r, 0);
              least = Math.min(least, light);
              most = Math.max(most, light);
              left = Math.max(left, light);
            }
          }
        }
        expect(least, figure).toBe(0);
        expect(most, figure).toBeLessThanOrEqual(1);
        expect(most, figure).toBeGreaterThan(0.5);
        expect(left, figure).toBeLessThan(0.16);
      }
    }
  });

  it('keeps every picture to the grid', () => {
    for (const picture of Object.values(PICTURES)) {
      expect(picture).toHaveLength(DJ_COLUMNS * DJ_ROWS);
    }
  });
});
