import { describe, expect, it } from 'vitest';

import { type DjStage } from '../../src/lib/autoDj/director';
import { restState, type DjState } from '../../src/lib/autoDj/plan';
import { moveHeight, reliefsOf } from '../../src/lib/autoDj/relief';
import { DJ_COLUMNS, DJ_ROWS } from '../../src/lib/autoDj/setLibrary';
import {
  addCues,
  cuesOf,
  directShow,
  lightAt,
  liftBy,
  litBy,
  moveCues,
  originOf,
  reachOf,
  watchBeats,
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
    lifts: true,
    age: 0,
    again: false,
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

describe('watchBeats', () => {
  it('goes on after a jump back, even told the old place once more', () => {
    const beats = watchBeats({ ...stage, setId: 3 }, bands => {
      bands.fill(0.6);
      return { active: true, rms: 0.3 };
    });
    const look = restState();
    let late = 0;
    for (let s = 40; s < 42; s += 0.05) beats.next(s, 1, look);
    beats.forget();
    // A whole beat of it, so that one is called from there.
    for (let s = 42; s < 43; s += 0.05) beats.next(s, 1, look);
    for (let s = 16; s < 24; s += 0.05) if (beats.next(s, 1, look)) late += 1;
    expect(late).toBeGreaterThan(8);
  });
});

describe('the show, run', () => {
  /** A minute of it at 60 frames a second: how lit each frame's pads are. */
  const run = (setId: number, rate: number) => {
    const look = { ...restState(), rate };
    const beats = watchBeats({ ...stage, setId }, bands => {
      bands.fill(0.6);
      return { active: true, rms: 0.3 };
    });
    const frames: { atS: number; lit: number[] }[] = [];
    let cues: Cue[] = [];
    for (let f = 0; f < 3600; f += 1) {
      const atS = (f / 60) * rate;
      if (f % 4 === 0) {
        const call = beats.next(atS, rate, look);
        if (call)
          cues = addCues(
            cues,
            cuesOf(call, look, originOf(setId, 370, 490)),
            false,
          );
      }
      cues = moveCues(cues, 1 / 60);
      const now = cues;
      frames.push({
        atS,
        lit: Array.from({ length: 70 }, (_, i) => litBy(now, i, 0)),
      });
    }
    return frames;
  };

  // For photosensitive people. A flash is light RISING: pads trading places,
  // half of them fading as the other half light, are not one.
  it('never lifts the whole grid at once more than once a bar', () => {
    for (let setId = 1; setId <= 70; setId += 3)
      for (const rate of [0.65, 1, 1.35]) {
        const frames = run(setId, rate);
        let last = -Infinity;
        for (let f = 3; f < frames.length; f += 1) {
          const then = frames[f - 3].lit;
          const rising = frames[f].lit.filter((l, i) => l - then[i] > 0.1);
          if (rising.length < 63 || frames[f].atS - last < 0.1) continue;
          // A bar of this song is two seconds of it.
          expect(frames[f].atS - last).toBeGreaterThan(1.9);
          last = frames[f].atS;
        }
      }
  }, 20_000);

  it('never flashes any pad more than three times a second', () => {
    for (let setId = 1; setId <= 70; setId += 9)
      for (const rate of [0.65, 1, 1.35]) {
        const frames = run(setId, rate);
        for (let pad = 0; pad < 70; pad += 1) {
          const rises: number[] = [];
          let low = 0;
          let up = false;
          for (const { atS, lit } of frames) {
            const l = lit[pad];
            if (up ? l < 0.1 : l - low > 0.2) {
              up = !up;
              if (up) rises.push(atS / rate);
              low = l;
            } else if (!up) low = Math.min(low, l);
          }
          for (let i = 3; i < rises.length; i += 1)
            expect(rises[i] - rises[i - 3]).toBeGreaterThan(0.95);
        }
      }
  }, 20_000);

  it('lights a beat on it, within a frame', () => {
    const frames = run(3, 1);
    const jumps = frames.filter(
      ({ lit }, i) =>
        i > 0 && lit.some((l, pad) => l - frames[i - 1].lit[pad] > 0.4),
    );
    expect(jumps.length).toBeGreaterThan(40);
    const off = jumps.map(
      ({ atS }) => Math.abs(atS / 0.5 - Math.round(atS / 0.5)) * 0.5,
    );
    expect(off.filter(o => o <= 0.04).length / off.length).toBeGreaterThan(0.8);
  });
});

// Juan, 2026-12-15: every light lifted its pads once, "and it is tiring".
describe('the swell', () => {
  /** The whole song, a frame at a time: how many pads change size in each. */
  const watch = (setId: number, look: DjState = restState()) => {
    const from = originOf(setId, 374, 490);
    let cues: Cue[] = [];
    let heights = Array<number>(70).fill(0);
    let at = -0.01;
    let due = nextPulse(stage, at, 1);
    const sized: { at: number; peak: boolean; pads: number; most: number }[] =
      [];
    for (let t = 0; t < stage.endS; t += 1 / 60) {
      if (due && due.atS <= t) {
        const steps = directShow(setId, look, due);
        const call = { steps, loud: 1, levels: [], wait: 0 };
        if (steps.length) cues = addCues(cues, cuesOf(call, look, from), false);
        at = due.atS + 0.01;
        due = nextPulse(stage, at, 1);
      }
      cues = moveCues(cues, 1 / 60);
      heights = heights.map((was, i) =>
        moveHeight(was, liftBy(cues, i), 1 / 60),
      );
      const all = reliefsOf(heights, setId - 1);
      const sizes = (all ?? []).map(r => Math.max(r.wide, r.tall));
      sized.push({
        at: t,
        peak: stage.sections.some(
          part => part.kind === 'peak' && part.startS <= t && part.endS > t,
        ),
        pads: sizes.filter(size => size > 1.08).length,
        most: Math.max(1, ...sizes),
      });
    }
    return sized;
  };

  it('is a few pads at a time, and most of the time none', () => {
    for (let id = 1; id <= 70; id += 1) {
      const frames = watch(id);
      expect(Math.max(...frames.map(f => f.pads))).toBeLessThanOrEqual(8);
      const moving = frames.filter(f => f.pads > 0);
      expect(moving.length / frames.length).toBeLessThan(0.2);
      const mean = moving.reduce((sum, f) => sum + f.pads, 0) / moving.length;
      expect(mean).toBeLessThan(4.5);
      // Rare, not gone: every four bars, but for one calm phrase in four.
      const still = frames.reduce(
        ({ longest, since }, f) =>
          f.pads
            ? { longest, since: f.at }
            : { longest: Math.max(longest, f.at - since), since },
        { longest: 0, since: 0 },
      );
      expect(still.longest).toBeLessThan(17);
      expect(Math.max(...frames.map(f => f.most))).toBeGreaterThan(1.2);
    }
  }, 20_000);

  it('never rides the rig: a lit column only changes colour', () => {
    for (let id = 1; id <= 70; id += 1) {
      for (let at = -0.01; ; ) {
        const next = nextPulse(stage, at, 1);
        if (!next) break;
        const lifting = directShow(id, restState(), next).filter(s => s.lifts);
        expect(lifting.length).toBeLessThanOrEqual(1);
        if (lifting.length) expect(next.beat % 4).toBe(0);
        at = next.atS + 0.01;
      }
    }
  });
});
