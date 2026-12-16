import { create } from 'zustand';

import { type DjReport, type DjStage } from '@/lib/autoDj/director';
import { type ActiveAutoDjMode, type DjState } from '@/lib/autoDj/plan';
import { ownSet, pickSet } from '@/lib/autoDj/setLibrary';
import { type StyleId } from '@/lib/styles';
import { usePlayerStore } from '@/store/player';
import { useShaperStore } from '@/store/shaper';

// ---------------------------------------------------------------------------
// AUTO DJ (DJ JUAN) — whether he is on, which of his 70 sets is playing, and
// what he is doing with it. `AutoDjDirector` does the moving; this is its
// state, and what his screen (`app/(app)/dj-juan.tsx`) reads.
//
// TWO WAYS TO PLAY:
//   - `sound` (This Sound): the playing sound, start to end and round again,
//     under one set until somebody picks another.
//   - `all` (All Sounds): stretches of every sound in the library cut together
//     on downbeats, each with a set of its own. See `lib/autoDj/set.ts`.
//
// THERE IS NOTHING TO CONFIGURE (Juan, 2026-12-15). He had a settings form —
// pace, vibe, how much of each effect, skips — and it is gone: the sets are
// the choices. The `autoDjProfile` some accounts still carry in Firestore is
// left alone and read by nothing.
//
// NOTHING HERE IS PERSISTED, same as the shaper store.
//
// THE DJ BORROWS THE SHAPE AND GIVES IT BACK. Starting him snapshots the
// person's own shape; stopping him restores it. The Shape sheet shows that
// snapshot while he mixes, so moving a control there restores it too, with the
// move made on top (`hooks/useShapeHand.ts`).
// ---------------------------------------------------------------------------

type Snapshot = Omit<DjState, 'speed'> & { style: StyleId | 'custom' | null };

/**
 * `preparing` — the first sound is being read and nothing is mixed yet.
 * `mixing` — a set is playing. Reading carries on in the background while it
 * does (`ready` of `total`).
 * `failed` — nothing could be read, so nothing plays. A pick tries again.
 */
export type AutoDjStatus = 'idle' | 'preparing' | 'mixing' | 'failed';

type AutoDjState = {
  on: boolean;
  /** Kept while he is off, so the next start plays the way the last one did. */
  mode: ActiveAutoDjMode;
  status: AutoDjStatus;
  /** The set that is playing (or about to), null until the first one. */
  setId: number | null;
  /** The part of the song it is being played over. */
  stage: DjStage | null;
  /** What the set is doing, or is about to: what his screen prints. */
  look: DjState | null;
  /** Sounds read so far, out of `total` in the library. */
  ready: number;
  total: number;
  /** The person's own shape, from before he took over. */
  snapshot: Snapshot | null;
  /** Play this set: now, if he is mixing; from the top if he is off. */
  playSet: (id: number) => void;
  /** Play one he has not played lately, and say which. */
  shuffle: () => number;
  setMode: (mode: ActiveAutoDjMode) => void;
  stop: (options: { restore: boolean }) => void;
  report: DjReport;
  /** Sign-out: forget everything. The shape stores reset themselves. */
  reset: () => void;
};

const IDLE = {
  on: false,
  status: 'idle' as const,
  stage: null,
  look: null,
  ready: 0,
  total: 0,
  snapshot: null,
};

/** The running director, told of every set picked while it plays. */
const pickListeners = new Set<(id: number) => void>();
export const onDjSetPicked = (listener: (id: number) => void) => {
  pickListeners.add(listener);
  return () => {
    pickListeners.delete(listener);
  };
};

/** The sets that have played, newest last, so a shuffle finds another. */
let recent: number[] = [];
const remember = (id: number) => {
  if (recent[recent.length - 1] !== id) recent = [...recent.slice(-40), id];
};

const takeSnapshot = (): Snapshot => {
  const { gains, nextRoom, echo, reverb, bass, eightD, style } =
    useShaperStore.getState();
  const { rate, keepPitch } = usePlayerStore.getState();
  return {
    gains: [...gains],
    nextRoom,
    echo,
    reverb,
    bass,
    eightD,
    rate,
    keepPitch,
    style,
  };
};

const giveBack = (snapshot: Snapshot) => {
  const shaper = useShaperStore.getState();
  const player = usePlayerStore.getState();
  shaper.applyGains(snapshot.gains);
  if (shaper.nextRoom !== snapshot.nextRoom)
    shaper.setNextRoom(snapshot.nextRoom);
  if (shaper.echo !== snapshot.echo) shaper.setEcho(snapshot.echo);
  if (shaper.reverb !== snapshot.reverb) shaper.setReverb(snapshot.reverb);
  if (shaper.bass !== snapshot.bass) shaper.setBass(snapshot.bass);
  if (shaper.eightD !== snapshot.eightD) shaper.setEightD(snapshot.eightD);
  if (player.rate !== snapshot.rate) player.setRate(snapshot.rate);
  if (player.keepPitch !== snapshot.keepPitch)
    player.setKeepPitch(snapshot.keepPitch);
  // The rate and pitch are the Style's own again, so its name comes back.
  if (useShaperStore.getState().style !== snapshot.style)
    useShaperStore.setState({ style: snapshot.style });
};

export const useAutoDjStore = create<AutoDjState>()((set, get) => ({
  ...IDLE,
  mode: 'sound',
  setId: null,

  playSet: id => {
    remember(id);
    if (get().on) {
      set({ setId: id });
      pickListeners.forEach(listener => listener(id));
      return;
    }
    set({ on: true, setId: id, status: 'preparing', snapshot: takeSnapshot() });
    // The DJ moves the speed and the pitch from here on, so the sound is no
    // longer the Style's recipe. Restoring the snapshot gives it back.
    useShaperStore.getState().leaveStyle();
  },

  shuffle: () => {
    const own = get().on
      ? null
      : ownSet(usePlayerStore.getState().current?.name);
    const id = own ?? pickSet(Math.random, recent).id;
    get().playSet(id);
    return id;
  },

  setMode: mode => set({ mode }),

  stop: ({ restore }) => {
    const { snapshot } = get();
    set(IDLE);
    if (restore && snapshot) giveBack(snapshot);
  },

  report: {
    status: status => set({ status }),
    progress: (ready, total) => set({ ready, total }),
    look: look => set({ look }),
    stage: stage => {
      if (stage) {
        remember(stage.setId);
        set({ stage, setId: stage.setId });
      } else set({ stage });
    },
  },

  reset: () => {
    recent = [];
    set({ ...IDLE, mode: 'sound', setId: null });
  },
}));
