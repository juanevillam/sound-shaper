import { describe, expect, it } from 'vitest';

import { GLOW, keepCalm, newCalm } from '../../src/lib/autoDj/calm';
import { BRIGHTEST, padFill } from '../../src/lib/autoDj/pads';
import { restState, type DjState } from '../../src/lib/autoDj/plan';
import {
  DJ_COLUMNS,
  DJ_ROWS,
  DJ_SETS,
  type DjSet,
} from '../../src/lib/autoDj/setLibrary';
import {
  addCues,
  cuesOf,
  directShow,
  litBy,
  moveCues,
  moveSpin,
  originOf,
  type Cue,
} from '../../src/lib/autoDj/show';

/**
 * WCAG 2.3.1, worked out: how many times in its worst second a large part of the
 * grid flashes. A flash is a pair of opposite changes of a tenth of the
 * brightest there is; large is a quarter of 341 by 256 points, which is eleven
 * pads of any six rows.
 */
const LARGE = 11;
const ROWS_SEEN = 6;
const FPS = 60;

const linear = (v: number) =>
  v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const COLORS = {
  dark: { ground: 26 / 255, ink: 245 / 255 },
  light: { ground: 243 / 255, ink: 0 },
} as const;

/** Each pad's light, from 0 to 1 of the brightest there is, frame by frame. */
const shown = (
  set: DjSet,
  scheme: 'dark' | 'light',
  beatS: number,
  safe: boolean,
): number[][] => {
  const look = { ...restState(), ...set.drop, rate: 1 } as DjState;
  const from = originOf(set.id, 370, 460);
  const { ground, ink } = COLORS[scheme];
  const frames: number[][] = [];
  let calm = newCalm();
  let cues: Cue[] = [];
  let spin = 0;
  let beat = 0;
  for (let f = 0; f < 34 * beatS * FPS; f += 1) {
    if (f / FPS >= beat * beatS) {
      const steps = directShow(set.id, look, {
        arrival: false,
        atS: 0,
        beat,
        peak: true,
        rise: 0,
        strength: 1,
        sure: true,
      });
      const levels = [1, 0.9, 0.8, 0.8, 0.7, 0.7, 0.6];
      const call = { steps, loud: 1, levels, wait: 0 };
      cues = addCues(cues, cuesOf(call, look, from), false);
      beat += 1;
    }
    if (cues.length) {
      spin = moveSpin(spin, cues, 1 / FPS);
      cues = moveCues(cues, 1 / FPS);
    }
    const now = cues;
    const asked = DJ_SETS.map((_, i) =>
      now.length ? Math.min(1, litBy(now, i, spin)) : 0,
    );
    calm = keepCalm(calm, asked, now, 1 / FPS, GLOW[scheme]);
    const lit = safe ? calm.lit : asked;
    frames.push(
      DJ_SETS.map((pad, i) =>
        linear(
          mix(
            mix(ground, ink, padFill(pad.heat)),
            ink,
            lit[i] * BRIGHTEST[scheme],
          ),
        ),
      ),
    );
  }
  return frames;
};

const worstSecond = (frames: number[][]): number => {
  const pads = frames[0].map(l => ({ high: l, low: l, way: 0 }));
  // Who went up, and who down, in each frame; used up by the event they make.
  const moved: Record<1 | -1, number[][]> = { 1: [], '-1': [] };
  const events: number[] = [];
  let last = 0;
  frames.forEach((frame, f) => {
    moved[1].push([]);
    moved[-1].push([]);
    frame.forEach((l, i) => {
      const pad = pads[i];
      pad.high = Math.max(pad.high, l);
      pad.low = Math.min(pad.low, l);
      const way =
        pad.way >= 0 && pad.high - l >= 0.1
          ? -1
          : pad.way <= 0 && l - pad.low >= 0.1
            ? 1
            : 0;
      if (!way) return;
      moved[way][f].push(i);
      pads[i] = { high: l, low: l, way };
    });
    for (const way of [1, -1] as const) {
      if (way === last) continue;
      const rows = Array<number>(DJ_ROWS).fill(0);
      const recent = moved[way].slice(-4).flat();
      for (const i of new Set(recent)) rows[Math.floor(i / DJ_COLUMNS)] += 1;
      const large = rows.some(
        (_, r) =>
          r <= DJ_ROWS - ROWS_SEEN &&
          rows.slice(r, r + ROWS_SEEN).reduce((a, b) => a + b, 0) >= LARGE,
      );
      if (!large) continue;
      events.push(f / FPS);
      last = way;
      for (const list of [moved[1], moved[-1]])
        for (let k = Math.max(0, f - 3); k <= f; k += 1) list[k] = [];
      break;
    }
  });
  return Math.max(
    0,
    ...events.map(at =>
      Math.floor(events.filter(e => e >= at && e < at + 1).length / 2),
    ),
  );
};

describe('keepCalm', () => {
  // From the quickest beats that are all lit to a slow song's.
  it.each([0.376, 0.42, 0.5, 0.65])(
    'never lets a drop flash more than three times a second, at %s s a beat',
    beatS => {
      for (const set of DJ_SETS)
        for (const scheme of ['dark', 'light'] as const)
          expect(
            worstSecond(shown(set, scheme, beatS, true)),
            `set ${set.id}, ${scheme}`,
          ).toBeLessThanOrEqual(3);
    },
    60_000,
  );

  it('is needed: the show alone goes past it', () => {
    const over = DJ_SETS.filter(
      set => worstSecond(shown(set, 'dark', 0.42, false)) > 3,
    );
    expect(over.length).toBeGreaterThan(5);
  }, 30_000);

  it('leaves the beat whole, and takes little of the rest', () => {
    for (const set of DJ_SETS) {
      let asked = 0;
      let given = 0;
      const all = shown(set, 'dark', 0.5, false);
      const safe = shown(set, 'dark', 0.5, true);
      all.forEach((frame, f) =>
        frame.forEach((l, i) => {
          asked += l;
          given += safe[f][i];
        }),
      );
      expect(given / asked, `set ${set.id}`).toBeGreaterThan(0.85);
    }
  }, 30_000);

  it('is at rest with nothing asked', () => {
    const rest = Array<number>(DJ_SETS.length).fill(0);
    const calm = keepCalm(newCalm(), rest, [], 1 / 60, GLOW.dark);
    expect(calm.lit.every(lit => lit === 0)).toBe(true);
  });
});
