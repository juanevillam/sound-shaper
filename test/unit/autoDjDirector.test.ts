import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { songOf } from './autoDjSong';
import {
  runDirector,
  type Deck,
  type DeckState,
  type Director,
  type DjStage,
} from '../../src/lib/autoDj/director';
import { restState, type DjState } from '../../src/lib/autoDj/plan';
import { djSet } from '../../src/lib/autoDj/setLibrary';

// A PLAYER MADE OF A CLOCK: it plays, reports ten times a second and loads
// what it is asked to, so a whole night runs in a second.

type S = { id: string };
const TICK_MS = 100;

const makeNight = (
  mode: 'sound' | 'all',
  setId = 1,
  ids = 'abcde',
  /** Sounds that cannot be read, for as long as they are in here. */
  unreadable = new Set<string>(),
) => {
  const sounds: S[] = [...ids].map(id => ({ id }));
  const maps = new Map(
    sounds.map((s, i) => [s.id, songOf([128, 92, 140, 104, 0][i % 5])]),
  );
  const lengthOf = (id: string) => maps.get(id)!.durationS;
  let state: DeckState<S> = {
    current: sounds[0],
    playing: true,
    position: 40,
    rate: 1,
    loadNonce: 0,
  };
  const shape: DjState = restState();
  const listeners = new Set<Parameters<Deck<S>['subscribe']>[0]>();
  const set = (patch: Partial<DeckState<S>>) => {
    const previous = state;
    state = { ...state, ...patch };
    listeners.forEach(listener => listener(state, previous));
  };
  const log = {
    cues: [] as { id: string; atS: number; leftAtS: number }[],
    stages: [] as DjStage[],
    levels: [] as number[],
    applied: 0,
    looks: [] as DjState[],
    status: '',
  };
  const load = (sound: S, atS: number) =>
    set({ current: sound, loadNonce: state.loadNonce + 1, position: atS });

  const deck: Deck<S> = {
    state: () => state,
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    library: () => sounds,
    readMap: async sound =>
      unreadable.has(sound.id) ? null : (maps.get(sound.id) ?? null),
    playFromTop: () => set({ position: 0, playing: true }),
    seek: position => set({ position }),
    cue: (sound, atS) => {
      log.cues.push({ id: sound.id, atS, leftAtS: state.position });
      load(sound, atS);
    },
    apply: patch => {
      log.applied += 1;
      Object.assign(shape, patch);
      if (patch.rate !== undefined) state = { ...state, rate: patch.rate };
    },
    shape: () => shape,
    setLevelDb: db => log.levels.push(db),
    fadeInNextLoad: () => {},
    fx: { preload: () => {}, play: () => {}, stopAll: () => {} },
  };
  const director = runDirector({
    deck,
    mode,
    setId,
    report: {
      status: status => {
        log.status = status;
      },
      progress: () => {},
      stage: stage => {
        if (stage) log.stages.push(stage);
      },
      look: look => log.looks.push(look),
    },
  });
  const run = async (seconds: number) => {
    for (let t = 0; t < seconds * 1000; t += TICK_MS) {
      await vi.advanceTimersByTimeAsync(TICK_MS);
      if (!state.playing) continue;
      const position = state.position + (TICK_MS / 1000) * state.rate;
      // A song that plays right out stops there, as the player does.
      if (position >= lengthOf(state.current!.id)) set({ playing: false });
      else set({ position });
    }
  };
  return { director, load, log, run, set, shape, state: () => state };
};

describe('the director', () => {
  let director: Director | null = null;
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    director?.stop(true);
    director = null;
    vi.useRealTimers();
  });

  it('loops This Sound under one set, from the top', async () => {
    const night = makeNight('sound', 42);
    ({ director } = night);
    await night.run(900);
    expect(night.log.cues.length).toBeGreaterThan(2);
    for (const cue of night.log.cues) {
      expect(cue.id).toBe('a');
      expect(cue.atS).toBe(0);
    }
    expect(new Set(night.log.stages.map(s => s.setId))).toEqual(new Set([42]));
    expect(night.state().playing).toBe(true);
  });

  it('takes All Sounds through the library, a new set per song', async () => {
    const night = makeNight('all', 1);
    ({ director } = night);
    await night.run(1800);
    const { cues } = night.log;
    expect(cues.length).toBeGreaterThan(20);
    expect(new Set(cues.map(c => c.id)).size).toBe(5);
    cues.slice(1).forEach((c, i) => expect(c.id).not.toBe(cues[i].id));
    const sets = night.log.stages
      .map(s => s.setId)
      .filter((id, i, all) => id !== all[i - 1]);
    expect(sets.length).toBeGreaterThan(20);
    // Nothing comes back for at least fifteen songs.
    sets.forEach((id, i) =>
      expect(sets.slice(Math.max(0, i - 15), i)).not.toContain(id),
    );
    expect(night.state().playing).toBe(true);
  });

  it('never moves the playhead except to cut: no skips', async () => {
    const night = makeNight('all', 5);
    ({ director } = night);
    await night.run(5);
    let last = night.state();
    let jumps = 0;
    for (let i = 0; i < 3000; i += 1) {
      await night.run(TICK_MS / 1000);
      const now = night.state();
      if (
        now.loadNonce === last.loadNonce &&
        Math.abs(now.position - last.position) > 0.2
      )
        jumps += 1;
      last = now;
    }
    expect(jumps).toBe(0);
  });

  it('lands a picked set on the next beat, keeping the place', async () => {
    const night = makeNight('sound', 1);
    ({ director } = night);
    await night.run(80);
    const before = night.state().position;
    night.director.playSet(3);
    expect(night.log.stages.at(-1)?.setId).toBe(3);
    // What the screen prints is already the new set's, before the beat...
    const printed = night.log.looks.at(-1)!;
    expect(
      [djSet(3).verse, djSet(3).drop, djSet(3).turn].map(s => s.speed),
    ).toContain(printed.speed);
    expect(night.shape.rate).not.toBe(printed.rate);
    await night.run(1.5);
    // ...and is what the sound became on it.
    expect(night.shape.rate).toBe(printed.rate);
    expect(night.state().position).toBeGreaterThan(before);
    expect(night.state().position - before).toBeLessThan(3);
    const { speed } = night.shape;
    const own = djSet(3);
    expect(
      [own.verse, own.drop, own.turn, own.fall].map(s => s.speed),
    ).toContain(speed);
    expect(night.log.cues).toHaveLength(0);
    // And it is the set the song loops under from here on.
    await night.run(300);
    expect(night.log.stages.at(-1)?.setId).toBe(3);
  });

  it('keeps the pick when the sound is still being read', async () => {
    const night = makeNight('sound', 1);
    ({ director } = night);
    night.director.playSet(50);
    await night.run(2);
    expect(night.log.stages.at(-1)?.setId).toBe(50);
  });

  it('lands a set picked just before a pause', async () => {
    const night = makeNight('sound', 1);
    ({ director } = night);
    await night.run(10);
    night.director.playSet(2);
    night.set({ playing: false });
    const applied = night.log.applied;
    await night.run(1);
    night.set({ playing: true });
    await night.run(60);
    expect(night.log.applied).toBeGreaterThan(applied);
    expect(night.log.stages.at(-1)?.setId).toBe(2);
  });

  it('joins a sound somebody picks by hand', async () => {
    const night = makeNight('all', 1);
    ({ director } = night);
    await night.run(20);
    night.load({ id: 'c' }, 0);
    await night.run(2);
    expect(night.log.stages.at(-1)?.soundId).toBe('c');
    await night.run(200);
    expect(night.state().playing).toBe(true);
    expect(night.log.cues.length).toBeGreaterThan(0);
  });

  it('says so when the sound cannot be read, and a pick tries again', async () => {
    const unreadable = new Set(['a']);
    const night = makeNight('sound', 1, 'abcde', unreadable);
    ({ director } = night);
    await night.run(2);
    expect(night.log.status).toBe('failed');
    night.director.playSet(9);
    await night.run(1);
    expect(night.log.status).toBe('failed');
    unreadable.clear();
    night.director.playSet(9);
    await night.run(1);
    expect(night.log.status).toBe('mixing');
    expect(night.log.stages.at(-1)?.setId).toBe(9);
  });

  it('cuts to a sound it could read when the playing one fails', async () => {
    const night = makeNight('all', 1, 'abcde', new Set(['a']));
    ({ director } = night);
    await night.run(5);
    expect(night.log.status).toBe('mixing');
    expect(night.log.cues).toHaveLength(1);
    expect(night.log.cues[0].id).not.toBe('a');
    await night.run(600);
    expect(night.state().playing).toBe(true);
    expect(night.log.cues.map(c => c.id)).not.toContain('a');
  });

  it('starts nothing over a pause', async () => {
    const night = makeNight('all', 1, 'abcde', new Set(['a']));
    ({ director } = night);
    night.set({ playing: false });
    await night.run(5);
    expect(night.log.cues).toHaveLength(0);
    night.set({ playing: true });
    await night.run(5);
    expect(night.log.cues).toHaveLength(1);
  });

  it('says so when nothing in the library can be read', async () => {
    const night = makeNight('all', 1, 'abc', new Set('abc'));
    ({ director } = night);
    await night.run(5);
    expect(night.log.status).toBe('failed');
  });

  it('touches nothing after it is stopped', async () => {
    const night = makeNight('all', 1);
    await night.run(30);
    night.director.stop(true);
    const { applied } = night.log;
    const cues = night.log.cues.length;
    await night.run(120);
    expect(night.log.applied).toBe(applied);
    expect(night.log.cues).toHaveLength(cues);
    expect(night.log.levels.at(-1)).toBe(0);
  });
});
