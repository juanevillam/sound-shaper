import { describe, expect, it } from 'vitest';

import { switchesBetween } from '../../src/lib/autoDj/choreography';
import { rng } from '../../src/lib/autoDj/plan';
import {
  curve,
  DJ_COLUMNS,
  DJ_FAMILIES,
  DJ_ROWS,
  DJ_SETS,
  djSet,
  pickSet,
  sceneRate,
  setNumber,
  type DjFamily,
  type DjSet,
  type Scene,
  ownSet,
} from '../../src/lib/autoDj/setLibrary';
import { EQ_MAX_DB, EQ_MIN_DB } from '../../src/lib/shapeDsp';

const scenes = (s: DjSet): Scene[] => [s.verse, s.drop, s.turn, s.fall];

describe('the library', () => {
  it('is 70 sets on a 7 by 10 grid, numbered in pad order', () => {
    expect(DJ_SETS).toHaveLength(70);
    expect(DJ_COLUMNS * DJ_ROWS).toBe(70);
    DJ_SETS.forEach((s, i) => {
      expect(s.id).toBe(i + 1);
      expect(s.family).toBe(DJ_FAMILIES[i % DJ_COLUMNS]);
      expect(s.heat).toBe(Math.floor(i / DJ_COLUMNS) + 1);
    });
    expect(djSet(42).id).toBe(42);
    expect(setNumber(7)).toBe('007');
    expect(() => djSet(71)).toThrow();
  });

  it('never repeats a name or a recipe', () => {
    expect(new Set(DJ_SETS.map(s => s.name)).size).toBe(70);
    const recipes = DJ_SETS.map(s =>
      JSON.stringify([...scenes(s), s.into, s.phrase, s.out]),
    );
    expect(new Set(recipes).size).toBe(70);
  });

  it('stacks at most three add-ons in one scene', () => {
    for (const s of DJ_SETS)
      for (const scene of scenes(s)) {
        const on = [scene.reverb, scene.echo, scene.bass, scene.eightD];
        expect(on.filter(l => l !== 'off').length, s.name).toBeLessThan(4);
      }
  });

  it('switches at most two effects going from one part to the next', () => {
    for (const s of DJ_SETS)
      for (const [a, b] of [
        [s.verse, s.drop],
        [s.drop, s.turn],
        [s.drop, s.fall],
        [s.turn, s.fall],
        [s.fall, s.verse],
        [s.fall, s.drop],
      ])
        expect(switchesBetween(a, b), s.name).toBeLessThanOrEqual(2);
  });

  it('is true to each column', () => {
    const belongs: Record<DjFamily, (s: DjSet) => boolean> = {
      slowed: s => s.drop.speed === 'slowed',
      ultra: s => s.drop.speed === 'ultraSlowed',
      spedUp: s => s.drop.speed === 'spedUp' && s.turn.speed === 'spedUp',
      bass: s => s.drop.bass !== 'off' && s.turn.bass !== 'off',
      space: s => scenes(s).filter(x => x.reverb !== 'off').length >= 1,
      orbit: s => scenes(s).filter(x => x.eightD !== 'off').length >= 2,
      echo: s => scenes(s).filter(x => x.echo !== 'off').length >= 3,
    };
    for (const s of DJ_SETS) expect(belongs[s.family](s), s.name).toBe(true);
  });

  it('only uses curves the sliders can show', () => {
    for (const s of DJ_SETS)
      for (const scene of scenes(s))
        for (const g of curve(scene.eq)) {
          expect(Number.isInteger(g)).toBe(true);
          expect(g).toBeGreaterThanOrEqual(EQ_MIN_DB);
          expect(g).toBeLessThanOrEqual(EQ_MAX_DB);
        }
  });
});

describe('sceneRate', () => {
  it('keeps a slowed edit slower than the song and a sped-up one faster', () => {
    for (const bpm of [0, 62, 75, 90, 115, 140, 178])
      for (const intensity of ['low', 'medium', 'high'] as const) {
        expect(sceneRate({ speed: 'slowed', intensity }, bpm)).toBeLessThan(1);
        expect(sceneRate({ speed: 'spedUp', intensity }, bpm)).toBeGreaterThan(
          1,
        );
        expect(
          sceneRate({ speed: 'ultraSlowed', intensity }, bpm),
        ).toBeLessThan(sceneRate({ speed: 'slowed', intensity }, bpm));
        expect(sceneRate({ speed: 'original', intensity }, bpm)).toBe(1);
      }
  });
});

describe('pickSet', () => {
  it('never repeats a recent set, nor the last one’s column', () => {
    const random = rng(7);
    const recent: number[] = [];
    for (let i = 0; i < 300; i += 1) {
      const s = pickSet(random, recent);
      expect(recent.slice(-21)).not.toContain(s.id);
      if (recent.length)
        expect(s.family).not.toBe(djSet(recent[recent.length - 1]).family);
      recent.push(s.id);
    }
    // And everything in the library gets its turn.
    expect(new Set(recent).size).toBeGreaterThan(64);
  });

  it('listens to the cost it is given', () => {
    const random = rng(3);
    const cost = (s: DjSet) => (s.family === 'orbit' ? 0 : 10);
    expect(pickSet(random, [], cost).family).toBe('orbit');
  });
});

describe('ownSet', () => {
  it('knows the one song, however its name is written', () => {
    expect(ownSet('DÁKITI')).toBe(33);
    expect(ownSet('Dakiti (feat. Jhayco)')).toBe(33);
    expect(ownSet('Closed')).toBeNull();
    expect(ownSet(undefined)).toBeNull();
  });
});
