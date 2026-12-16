import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// THE ENGINE OVER NODES THAT ONLY WRITE DOWN WHAT IS DONE TO THEM. What it
// sounds like is measured elsewhere (`docs/`); this holds what it asks for
// while the context sleeps, where nothing it asked was ever spent.

type Param = {
  value: number;
  /** Moves waiting in the native queue, which holds 64. */
  queue: { at: number; value: number }[];
};

const world = vi.hoisted(() => ({
  now: 0,
  state: 'running' as 'running' | 'suspended',
  made: [] as string[],
  params: [] as Param[],
  resumeFails: false,
}));

vi.mock('react-native-audio-api', () => {
  const param = (value: number) => {
    const own: Param = { value, queue: [] };
    world.params.push(own);
    const add = (v: number, at: number) => {
      own.queue.push({ at, value: v });
      own.value = v;
    };
    return Object.assign(own, {
      cancelScheduledValues: (at: number) => {
        own.queue = own.queue.filter(e => e.at < at);
      },
      setValueAtTime: add,
      linearRampToValueAtTime: add,
      setTargetAtTime: add,
    });
  };
  const node = (kind: string) => {
    world.made.push(kind);
    return {
      connect: () => {},
      disconnect: () => {},
      start: () => {},
      stop: () => {},
      gain: param(1),
      pan: param(0),
      frequency: param(0),
      Q: param(1),
    };
  };
  class AudioContext {
    sampleRate = 44100;
    destination = {};
    get currentTime() {
      return world.now;
    }
    get state() {
      return world.state;
    }
    createGain = () => node('gain');
    createBiquadFilter = () => node('biquad');
    createConvolver = () => node('convolver');
    createWaveShaper = () => node('shaper');
    createStereoPanner = () => node('panner');
    createOscillator = () => node('oscillator');
    createAnalyser = () => node('analyser');
    createMediaElementSource = () => node('source');
    createBuffer = () => ({ copyToChannel: () => {} });
    suspend = async () => {
      world.state = 'suspended';
    };
    resume = async () => {
      if (world.resumeFails) throw new Error('taken');
      world.state = 'running';
    };
  }
  return {
    AudioContext,
    AudioManager: { setAudioSessionActivity: async () => {} },
    GainNode: class {
      constructor() {
        Object.assign(this, node('gain'));
      }
    },
  };
});

const load = async () => {
  vi.resetModules();
  Object.assign(world, {
    now: 1,
    state: 'running',
    made: [],
    params: [],
    resumeFails: false,
  });
  const { audioEngine } = await import('../../src/lib/audioEngine');
  const tag = { play: vi.fn(), pause: vi.fn(), seekToTime: vi.fn() };
  audioEngine.registerHandle(tag as never);
  audioEngine.buildGraph(tag as never);
  return { audioEngine, tag };
};

const made = (kind: string) => world.made.filter(k => k === kind).length;

describe('the engine asleep', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sleeps a second after a pause, and wakes for a play', async () => {
    const { audioEngine, tag } = await load();
    audioEngine.pause();
    await vi.advanceTimersByTimeAsync(1100);
    expect(world.state).toBe('suspended');
    audioEngine.play();
    await vi.advanceTimersByTimeAsync(10);
    expect(world.state).toBe('running');
    expect(tag.play).toHaveBeenCalledOnce();
  });

  it('builds nothing while it sleeps, and each effect once as it wakes', async () => {
    const { audioEngine } = await load();
    audioEngine.pause();
    await vi.advanceTimersByTimeAsync(1100);
    const before = world.made.length;
    for (const level of ['low', 'medium', 'high'] as const) {
      audioEngine.setReverb(level);
      audioEngine.setBass(level);
      audioEngine.setEightD(level);
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(world.made).toHaveLength(before);
    audioEngine.play();
    await vi.advanceTimersByTimeAsync(1000);
    expect(made('convolver')).toBe(1);
    expect(made('panner')).toBe(1);
    expect(made('oscillator')).toBe(1);
  });

  it('never fills a queue, however long a slider is dragged', async () => {
    const { audioEngine } = await load();
    const drag = () => {
      for (let i = 0; i < 300; i += 1) audioEngine.setBandGain(2, i % 12);
    };
    drag();
    audioEngine.pause();
    await vi.advanceTimersByTimeAsync(1100);
    drag();
    expect(Math.max(...world.params.map(p => p.queue.length))).toBeLessThan(16);
    audioEngine.play();
    await vi.advanceTimersByTimeAsync(10);
    // The last one is the one that stands.
    expect(world.params.some(p => p.value === 299 % 12)).toBe(true);
  });

  it('wakes for a chime and goes back to sleep', async () => {
    const { audioEngine, tag } = await load();
    audioEngine.pause();
    await vi.advanceTimersByTimeAsync(1100);
    await expect(audioEngine.wake()).resolves.toBe(true);
    expect(world.state).toBe('running');
    audioEngine.rest();
    await vi.advanceTimersByTimeAsync(1100);
    expect(world.state).toBe('suspended');
    audioEngine.play();
    await vi.advanceTimersByTimeAsync(10);
    expect(tag.play).toHaveBeenCalledOnce();
  });

  it('says when it could not wake', async () => {
    const { audioEngine, tag } = await load();
    const failed = vi.fn();
    audioEngine.onWakeFailed(failed);
    audioEngine.interrupted();
    await vi.advanceTimersByTimeAsync(10);
    world.resumeFails = true;
    audioEngine.play();
    await vi.advanceTimersByTimeAsync(10);
    expect(failed).toHaveBeenCalledOnce();
    expect(tag.play).not.toHaveBeenCalled();
  });
});
