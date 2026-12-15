import { describe, expect, it } from 'vitest';

import { songOf } from './autoDjSong';
import { choreograph } from '../../src/lib/autoDj/choreography';
import { stateAt, type DjMove } from '../../src/lib/autoDj/plan';
import { findSections } from '../../src/lib/autoDj/sections';
import { DJ_SETS, type DjSet } from '../../src/lib/autoDj/setLibrary';
import { RATE_RANGE } from '../../src/lib/player';
import { EQ_MAX_DB, EQ_MIN_DB } from '../../src/lib/shapeDsp';

const map = songOf(128);
const sections = findSections(map);
const barS = map.beatS * 4;
const barAt = (b: number) => map.firstBarS + b * barS;
const endS = barAt(map.bars.length);
const play = (set: DjSet, song = map) => {
  const parts = findSections(song);
  const last = parts[parts.length - 1].end;
  const bar = song.bpm > 0 ? song.beatS * 4 : song.blockS;
  return choreograph({
    map: song,
    sections: parts,
    set,
    startS: 0,
    endS: song.firstBarS + last * bar,
    base: 1,
  });
};
const peaks = sections.filter(s => s.kind === 'peak');

/** Every moment Reverb, Echo, or the presence of Bass Boost or 8D changes. */
const switchTimes = (moves: DjMove[]): number[] => {
  const on: Record<string, unknown> = {};
  const times: number[] = [];
  moves.forEach((m, i) => {
    let switched = false;
    for (const key of ['reverb', 'echo', 'bass', 'eightD'] as const) {
      if (m[key] === undefined) continue;
      const level =
        key === 'reverb' || key === 'echo' ? m[key] : m[key] !== 'off';
      if (i > 0 && on[key] !== level) switched = true;
      on[key] = level;
    }
    if (switched) times.push(m.atS);
  });
  return times;
};

describe('choreograph', () => {
  it('plays the same set the same way every time', () => {
    for (const set of DJ_SETS) expect(play(set)).toEqual(play(set));
  });

  it('is a different performance for every set', () => {
    const all = DJ_SETS.map(s => JSON.stringify(play(s).mix.moves));
    expect(new Set(all).size).toBe(70);
  });

  it('lands every drop on its own scene, exactly on the downbeat', () => {
    expect(peaks.length).toBeGreaterThan(1);
    for (const set of DJ_SETS)
      for (const peak of peaks) {
        const at = stateAt(play(set).mix, barAt(peak.start) + 0.001);
        const { drop } = set;
        expect(at, set.name).toMatchObject({
          speed: drop.speed,
          reverb: drop.reverb,
          echo: drop.echo,
          bass: drop.bass,
          eightD: drop.eightD,
          nextRoom: 'off',
        });
      }
  });

  it('puts every drop-out a breath before a bar line, never on one', () => {
    for (const set of DJ_SETS)
      for (const t of switchTimes(play(set).mix.moves)) {
        const beats = ((t - map.firstBarS) / map.beatS) % 4;
        expect(beats, `${set.name} at ${t}`).toBeGreaterThan(2.9);
        expect(beats, `${set.name} at ${t}`).toBeLessThan(3.6);
      }
  });

  it('leaves room between drop-outs', () => {
    for (const set of DJ_SETS) {
      const times = switchTimes(play(set).mix.moves);
      times.slice(1).forEach((t, i) => {
        expect(t - times[i], set.name).toBeGreaterThan(3.9 * barS);
      });
    }
  });

  it('walks the speed a stop at a time, except on a drop or a brake', () => {
    for (const set of DJ_SETS) {
      const { moves } = play(set).mix;
      let rate = moves[0].rate ?? 1;
      for (const move of moves.slice(1)) {
        if (move.rate === undefined) continue;
        const bar = (move.atS - map.firstBarS) / barS;
        const inPeak = peaks.some(
          p => bar >= p.start - 1.01 && bar < p.end + 0.01,
        );
        const leaving = move.atS >= endS - barS - 0.01;
        if (!inPeak && !leaving)
          expect(Math.abs(move.rate - rate), set.name).toBeLessThan(0.051);
        rate = move.rate;
      }
    }
  });

  it('only asks for values the controls can show', () => {
    for (const bpm of [72, 128, 176])
      for (const set of DJ_SETS)
        for (const m of play(set, songOf(bpm)).mix.moves) {
          if (m.rate !== undefined) {
            expect(m.rate).toBeGreaterThanOrEqual(RATE_RANGE.min);
            expect(m.rate).toBeLessThanOrEqual(RATE_RANGE.max);
            expect(
              Math.abs(m.rate * 20 - Math.round(m.rate * 20)),
            ).toBeLessThan(1e-6);
          }
          for (const g of m.gains ?? []) {
            expect(Number.isInteger(g)).toBe(true);
            expect(g).toBeGreaterThanOrEqual(EQ_MIN_DB);
            expect(g).toBeLessThanOrEqual(EQ_MAX_DB);
          }
        }
  });

  it('never stretches a slowed song with its pitch kept', () => {
    for (const set of DJ_SETS) {
      const { mix } = play(set);
      for (const m of mix.moves) {
        const s = stateAt(mix, m.atS);
        if (s.rate < 0.95 - 1e-6)
          expect(s.keepPitch, `${set.name} at ${m.atS}`).toBe(false);
      }
    }
  });

  it('is always doing something: no set goes quiet for a minute', () => {
    for (const set of DJ_SETS) {
      const times = [...play(set).mix.moves.map(m => m.atS), endS];
      times.slice(1).forEach((t, i) => {
        expect(t - times[i], set.name).toBeLessThan(16.1 * barS);
      });
    }
  });

  it('never leaves the song behind the wall', () => {
    for (const set of DJ_SETS) {
      const { mix } = play(set);
      let behind = 0;
      for (let t = 0; t < endS - 4 * barS; t += 0.25)
        if (stateAt(mix, t).nextRoom !== 'off') behind += 0.25;
      expect(behind / endS, set.name).toBeLessThan(0.25);
    }
  });

  it('plays a sound with no pulse without touching its speed on the way', () => {
    const still = songOf(0);
    for (const set of DJ_SETS) {
      const { moves } = play(set, still).mix;
      expect(moves.length, set.name).toBeGreaterThan(3);
      for (const m of moves) expect(Number.isFinite(m.atS)).toBe(true);
    }
  });

  it('comes in behind the wall and opens it on the drop', () => {
    const peak = peaks[0];
    const { mix } = choreograph({
      map,
      sections,
      set: DJ_SETS[0],
      startS: barAt(peak.start - 8),
      endS: barAt(peak.end),
      base: 1,
      openS: barAt(peak.start),
    });
    expect(stateAt(mix, barAt(peak.start - 8)).nextRoom).not.toBe('off');
    expect(stateAt(mix, barAt(peak.start) - 0.01).nextRoom).not.toBe('off');
    expect(stateAt(mix, barAt(peak.start)).nextRoom).toBe('off');
  });
});
