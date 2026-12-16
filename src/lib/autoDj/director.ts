// ---------------------------------------------------------------------------
// AUTO DJ — the hand on the controls and on the decks. One director for both
// platforms: the app and the web each hand it a `Deck` (their own transport,
// library and sounds) and it runs the night. It was two near-identical copies
// until 2026-12-15.
//
// WHAT IT RUNS is a SET (`lib/autoDj/set.ts`): the best parts of the
// library's sounds, cut together on downbeats. Switched on, it
//   1. reads every sound in the library, the playing one first (each
//      platform's `getSongMap`, cached after the first time), publishing how
//      far it has got;
//   2. JOINS the sound that is playing, from the playhead through its next
//      peak, so the music never stops while the rest is read;
//   3. once EVERY sound is read, PLANS THE RUN — the whole order through the
//      library, shaped like a night (`planOrder`) — and from then on takes
//      each next sound from that plan, the last one played out to its end;
//   4. plays each segment's moves against the transport, and at the segment's
//      end CUES the next one — the next sound loaded and started on its own
//      bar line (`cueSound`), with the DJ's own sounds between the two
//      (`transitionFx`, `djFx`): a riser into the cut, a hit on it.
//
// A SONG CAN BE VISITED MORE THAN ONCE. A new record often comes in on its
// OPENING and leaves before its chorus; the set then plays something else and
// COMES BACK for the rest of it later (Juan, 2026-11-04: "las primeras partes,
// después el coro de esa misma canción o de otra, y después vuelve a las
// últimas partes de la canción anterior"). Songs left with a peak still ahead
// wait in `returns` until the set picks them up again.
//
// WHICH OF THE 70 SETS PLAYS (`setLibrary.ts`) is the one thing left to chance.
// In This Sound the person's pick holds, loop after loop, until they change it;
// in All Sounds a pick is for the song that is playing, and each new record
// brings a set of its own, chosen so its way in meets the tempo the last one
// left. A pick lands on the next beat, not under the finger.
//
// A SOUND IT DID NOT CUE IS JOINED, NOT FOUGHT. Picking a sound by hand, the
// transport's next / previous, a clip, the sound running out — any load the
// set did not ask for becomes the set's current segment from where it is,
// and the set carries on from there.
//
// A JUMP IS A FOLD. A scrub inside a segment applies the whole state the
// segment's mix has reached there (`stateAt`); a scrub past its end cuts to
// the next segment.
// ---------------------------------------------------------------------------

import { type SongMap } from './analysis';
import { type FxName } from './fx';
import { djLevelDb } from './loudness';
import {
  nextMoveIndex,
  restState,
  rng,
  stateAt,
  type ActiveAutoDjMode,
  type DjState,
} from './plan';
import { findSections, type SectionKind } from './sections';
import {
  firstPeakBar,
  joinSegment,
  planOrder,
  planSegment,
  planSoundSegment,
  restage,
  tempoDistance,
  transitionFx,
  type Part,
  type PoolSound,
  type Segment,
  type TransitionFx,
} from './set';
import { djSet, pickSet, sceneRate, type DjSet } from './setLibrary';

/** How far ahead of the playhead a move is put on a timer. */
const LOOKAHEAD_S = 0.35;
/** A position report further than this from the last one is a jump. */
const JUMP_S = 1;
/**
 * How long before the segment's end the cut is fired. The next sound's load
 * takes a moment; starting it a hair early puts its downbeat nearer the beat.
 */
const CUE_LEAD_S = 0.12;
/** How long the leveller slides over: slow on the way in, then per move. */
const LEVEL_RAMP_S = 0.35;
export const LEVEL_ENTER_S = 1.5;

export type DeckState<S> = {
  current: S | null;
  playing: boolean;
  /** Seconds. */
  position: number;
  rate: number;
  /** Changes with every load. */
  loadNonce: number;
};

/** What a platform gives the DJ to play with. */
export type Deck<S extends { id: string }> = {
  state: () => DeckState<S>;
  subscribe: (
    listener: (state: DeckState<S>, previous: DeckState<S>) => void,
  ) => () => void;
  /** The whole library, in grid order. */
  library: () => S[];
  readMap: (sound: S) => Promise<SongMap | null>;
  /** Put the current sound at 0:00 and play it. */
  playFromTop: () => void;
  seek: (seconds: number) => void;
  /** Load `sound` and play it from `atS`. */
  cue: (sound: S, atS: number) => void;
  /** Move the controls; only what actually changes may reach the engine. */
  apply: (patch: Partial<DjState>) => void;
  /** The shape as it stands, for the leveller. */
  shape: () => Parameters<typeof djLevelDb>[0];
  setLevelDb: (db: number, rampS: number) => void;
  fadeInNextLoad: (seconds: number) => void;
  fx: {
    preload: () => void;
    play: (name: FxName, cutInS: number, lengthS?: number) => void;
    stopAll: () => void;
  };
};

/** The part of the song that is playing, for the screen to count bars on. */
export type DjStage = {
  setId: number;
  soundId: string;
  startS: number;
  endS: number;
  /** The beat grid; `beatS` is 0 for a sound with no pulse. */
  firstBarS: number;
  beatS: number;
  /** Per bar, whether the beat is certain there (`SongMap.sure`). */
  sure: readonly number[];
  sections: { kind: SectionKind; startS: number; endS: number }[];
  /** What the DJ cuts to at `endS`; null while it is still choosing. */
  next: { soundId: string; setId: number } | null;
};

/** What the DJ tells the platform's store. */
export type DjReport = {
  /** `failed`: nothing it can read to play. A pick tries again. */
  status: (status: 'preparing' | 'mixing' | 'failed') => void;
  progress: (ready: number, total: number) => void;
  stage: (stage: DjStage | null) => void;
  /**
   * The state the DJ's screen prints. A set picked mid-song reports where it
   * is ABOUT to land, with the pick and not with the beat, so its name, its
   * effects and its tempo change together.
   */
  look: (look: DjState) => void;
};

export type Director = {
  /** Switch to a set, on the next beat. */
  playSet: (id: number) => void;
  /** Hand everything back. `off` eases the person's own level back in. */
  stop: (off: boolean) => void;
};

const freshSeed = () => Math.floor(Math.random() * 2 ** 31);

export function runDirector<S extends { id: string }>({
  deck,
  mode,
  setId,
  report,
}: {
  deck: Deck<S>;
  mode: ActiveAutoDjMode;
  /** The set it starts on. */
  setId: number;
  report: DjReport;
}): Director {
  const singleSound = mode === 'sound';

  let cancelled = false;
  const maps = new Map<string, SongMap>();
  const failed = new Set<string>();
  const played = new Set<string>();
  const random = rng(freshSeed());

  let levelRampS = LEVEL_ENTER_S;
  let setTempo = 0;
  let firstJoin = true;

  /** The set that is playing, or will be once the sound has been read. */
  let set: DjSet = djSet(setId);
  const recent: number[] = [set.id];

  // Starting DJ Juan (or switching between This Sound and All Sounds)
  // always rewinds the playing sound to 0:00 so the mix is heard from the
  // beginning (Juan, 2026-11-09).
  if (deck.state().current) deck.playFromTop();

  /** The segment sounding now. */
  let segment: Segment | null = null;
  /** Whether the playhead has reached `segment` yet after its cue. */
  let landed = false;
  /** The segment the set cuts to next. */
  let upNext: Segment | null = null;
  /** The run through the library, planned once it is all read. */
  let order: string[] = [];
  /** Songs left with a peak still ahead: where, and how many cuts ago. */
  const returns = new Map<string, { bar: number; at: number }>();
  /** Songs that already returned once this pass — never a third play. */
  const returned = new Set<string>();
  let cuts = 0;
  let lastReturnCut = -10;
  /** The glue chosen for the cut into `upNext`, and whether it rose yet. */
  let fx: TransitionFx | null = null;
  let rose = false;
  /** A cue in flight: the segment whose sound is loading. */
  let cued: Segment | null = null;
  let next = 0;
  let lastPosition = 0;
  /** A set was picked and is waiting for the beat to land on. */
  let landingSet = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const library = deck.library;

  const clearTimers = () => {
    timers.forEach(clearTimeout);
    timers.clear();
  };

  const publishProgress = () => {
    if (singleSound) {
      report.progress(0, 0);
      return;
    }
    const sounds = library();
    const done = sounds.filter(s => maps.has(s.id) || failed.has(s.id));
    report.progress(done.length, sounds.length);
  };

  const pool = (): PoolSound[] =>
    library().flatMap(s => {
      const map = maps.get(s.id);
      return map ? [{ soundId: s.id, map }] : [];
    });

  /** Move the controls, and keep the whole night at one level. */
  /** What the moves so far add up to. */
  let look = restState();
  const applyMove = (move: Partial<DjState>) => {
    deck.apply(move);
    look = { ...look, ...move };
    report.look(look);
    // Whatever the move did to the loudness the leveller takes back —
    // gradually, so it never reads as a jump.
    deck.setLevelDb(djLevelDb(deck.shape()), levelRampS);
    levelRampS = LEVEL_RAMP_S;
  };

  const publishStage = () => {
    const map = segment ? maps.get(segment.soundId) : undefined;
    if (!segment || !map) {
      report.stage(null);
      return;
    }
    const barS = map.bpm > 0 ? map.beatS * 4 : map.blockS;
    report.stage({
      setId: segment.set.id,
      soundId: segment.soundId,
      startS: segment.startS,
      endS: segment.endS,
      firstBarS: map.firstBarS,
      beatS: map.bpm > 0 ? map.beatS : 0,
      sure: map.sure,
      sections: findSections(map).map(s => ({
        kind: s.kind,
        startS: map.firstBarS + s.start * barS,
        endS: map.firstBarS + s.end * barS,
      })),
      next: upNext ? { soundId: upNext.soundId, setId: upNext.set.id } : null,
    });
  };

  /**
   * THE NEXT RECORD'S SET, for a song at `bpm`: one that comes in near the
   * tempo the night is at. A fifth of an octave is worth about as much as
   * chance is.
   */
  const nextSet = (bpm: number): DjSet => {
    const chosen = pickSet(random, recent, s =>
      setTempo > 0 && bpm > 0
        ? 4 * tempoDistance(setTempo, bpm * sceneRate(s.drop, bpm))
        : 0,
    );
    recent.push(chosen.id);
    return chosen;
  };

  /** Bring the transport onto `segment` at `position`. */
  const foldTo = (position: number) => {
    if (!segment) return;
    clearTimers();
    landingSet = false;
    const at = Math.max(position, segment.startS);
    applyMove(stateAt(segment.mix, at));
    next = nextMoveIndex(segment.mix, at);
    lastPosition = position;
  };

  const allRead = () =>
    library().every(s => maps.has(s.id) || failed.has(s.id));

  /** Plan the run from `fromId`: what has not played yet, else everything. */
  const planRun = (fromId: string | null) => {
    const all = pool();
    const fresh = all.filter(p => !played.has(p.soundId));
    if (fresh.filter(p => p.soundId !== fromId).length === 0) {
      played.clear();
      returned.clear();
    }
    const base = fresh.filter(p => p.soundId !== fromId).length ? fresh : all;
    order = planOrder(base, fromId, setTempo, random);
  };

  const barOf = (seg: Segment): number => {
    const map = maps.get(seg.soundId);
    if (!map) return 2;
    return map.bpm > 0 ? map.beatS * 4 : map.blockS;
  };

  const setUpNext = (seg: Segment | null) => {
    upNext = seg;
    rose = false;
    // Transition sound FX only glue cuts between different songs in `all` mode.
    fx =
      !singleSound && seg && segment
        ? transitionFx(segment, seg, random, barOf(segment))
        : null;
    publishStage();
  };

  const chooseUpNext = () => {
    if (!segment || upNext || cued) return;
    if (singleSound) {
      const map = maps.get(segment.soundId);
      if (!map) return;
      // The same song from the top, under the same set: it is the person's
      // until they change it.
      setUpNext(
        planSoundSegment({
          sound: { soundId: segment.soundId, map },
          set,
          atS: 0,
        }),
      );
      return;
    }
    const all = pool();
    if (all.length < 2) return;
    const plan = (
      nextId: string | undefined,
      part: Part,
      fromBar = 0,
      finale = false,
    ) => {
      const nextSound = all.find(p => p.soundId === nextId);
      if (!nextSound || !segment) return;
      setUpNext(
        planSegment({
          next: nextSound,
          set: nextSet(nextSound.map.bpm),
          seed: Math.floor(random() * 2 ** 31),
          setTempo,
          after: segment.endsOn,
          part,
          fromBar,
          finale,
        }),
      );
    };

    if (allRead()) {
      // Drop what left the library or played since the plan was made.
      order = order.filter(
        id => id !== segment?.soundId && maps.has(id) && !played.has(id),
      );
      // A RETURN: a song the set left at least 3 cuts ago, picked up on a
      // later part for a shorter second turn — and at most once every 5
      // cuts (1–2 times in 10 songs; Juan, 2026-11-07).
      const waiting = [...returns.entries()].filter(
        ([id, r]) =>
          id !== segment?.soundId &&
          maps.has(id) &&
          !returned.has(id) &&
          cuts - r.at >= 3,
      );
      if (
        waiting.length &&
        cuts - lastReturnCut >= 5 &&
        (!order.length || random() < 0.22)
      ) {
        const [id, r] = waiting.sort((x, y) => x[1].at - y[1].at)[0];
        returns.delete(id);
        returned.add(id);
        lastReturnCut = cuts;
        const last = !order.length && returns.size === 0;
        plan(id, 'later', r.bar, last);
        return;
      }
      if (!order.length) planRun(segment.soundId);
      const nextId = order.shift();
      const map = nextId ? maps.get(nextId) : undefined;
      // A NEW SONG: in on its opening a quarter of the time, when it has
      // one worth playing; otherwise on its best part.
      const opening = !!map && firstPeakBar(map) >= 16 && random() < 0.25;
      plan(
        nextId,
        opening ? 'opening' : 'peak',
        0,
        !order.length && returns.size === 0,
      );
      return;
    } else {
      // Still reading: the best of what is read, without a plan to keep.
      const fresh = all.filter(
        p => p.soundId !== segment?.soundId && !played.has(p.soundId),
      );
      const nextId = planOrder(
        fresh.length ? fresh : all,
        segment.soundId,
        setTempo,
        random,
      )[0];
      plan(nextId, 'peak');
    }
  };

  const begin = (seg: Segment, position: number) => {
    segment = seg;
    landed = true;
    set = seg.set;
    setTempo = seg.tempo;
    played.add(seg.soundId);
    report.status('mixing');
    publishStage();
    foldTo(position);
    chooseUpNext();
  };

  /** Make the playing sound the set's segment, from the start on entry. */
  const join = () => {
    const player = deck.state();
    const { current } = player;
    if (!current) return;
    const map = maps.get(current.id);
    if (!map) return; // read first; `pump` joins when it lands
    const isEntry = firstJoin;
    const startFromTop = singleSound || isEntry;
    firstJoin = false;
    // Entry already sought to 0 above; seeking to 0 a second time while the
    // offloaded seek is in flight can stall the native decoder.
    if (!isEntry && startFromTop && player.position > 0.35) {
      deck.seek(0);
    }
    const atS = startFromTop ? 0 : player.position;
    const sound = { soundId: current.id, map };
    begin(
      singleSound
        ? planSoundSegment({ sound, set, atS: 0 })
        : joinSegment({ sound, set, seed: freshSeed(), atS, setTempo }),
      atS,
    );
  };

  /** Cut to `upNext`. */
  const cue = () => {
    if (!upNext) return;
    const target = upNext;
    upNext = null;
    const sound = library().find(s => s.id === target.soundId);
    if (!sound) {
      chooseUpNext();
      return;
    }
    clearTimers();
    // The song being left waits for the set to come back for its later
    // parts — only on its first visit, mainly after an opening (where the
    // chorus was held back), and at most two waiting at a time.
    const leaving = segment;
    if (
      leaving?.resumeBar !== undefined &&
      leaving.part !== 'later' &&
      !returned.has(leaving.soundId) &&
      (leaving.part === 'opening' || random() < 0.15)
    ) {
      returns.set(leaving.soundId, { bar: leaving.resumeBar, at: cuts });
      if (returns.size > 2) returns.delete(returns.keys().next().value!);
    }
    returns.delete(target.soundId);
    cuts += 1;
    cued = target;
    segment = null;
    // The hit lands on the cut and the next sound eases in under it.
    const { rate } = deck.state();
    if (fx?.on) deck.fx.play(fx.on, CUE_LEAD_S / rate);
    deck.fadeInNextLoad(fx?.fadeInS ?? 0.03);
    fx = null;
    // The incoming state goes on as the cut is made, so the next sound
    // starts already shaped — including Echo, whose rewire the load hides.
    applyMove(stateAt(target.mix, target.startS));
    deck.cue(sound, target.startS);
  };

  /**
   * THE PLAYING SOUND COULD NOT BE READ (no network, a file that will not
   * decode). In All Sounds he cuts to one that could; with none to play he says
   * so. It used to say "Reading the sound…" until he was switched off.
   */
  const passOver = () => {
    const { current, playing } = deck.state();
    if (segment || cued || !current || !failed.has(current.id)) return;
    const others = singleSound
      ? []
      : pool().filter(p => p.soundId !== current.id);
    const nextId = others.length
      ? planOrder(others, null, setTempo, random)[0]
      : undefined;
    const nextSound = others.find(p => p.soundId === nextId);
    if (!nextSound) {
      if (singleSound || allRead()) report.status('failed');
      return;
    }
    // Paused, the music is not his to start: on the next play.
    if (!playing) return;
    upNext = planSegment({
      next: nextSound,
      set,
      seed: Math.floor(random() * 2 ** 31),
      setTempo,
      part: 'peak',
      fromBar: 0,
      finale: false,
    });
    cue();
  };

  /** Read the library (or just the playing sound in `sound` mode), one at a time. */
  let pumping = false;
  const pump = async () => {
    if (pumping) return;
    pumping = true;
    try {
      while (!cancelled) {
        const { current } = deck.state();
        const candidates = singleSound ? [current] : [current, ...library()];
        const todo = candidates.find(
          (s): s is S => !!s && !maps.has(s.id) && !failed.has(s.id),
        );
        if (!todo) break;
        const map = await deck.readMap(todo);
        if (cancelled) return;
        if (map) maps.set(todo.id, map);
        else failed.add(todo.id);
        publishProgress();
        if (!segment && !cued) {
          join();
          passOver();
        } else if (!singleSound && allRead() && !order.length) {
          // The whole library is read: plan the run, and re-pick what
          // comes next from it unless the cut is already on its way.
          planRun(segment?.soundId ?? null);
          if (!cued) setUpNext(null);
          chooseUpNext();
        } else chooseUpNext();
      }
    } finally {
      pumping = false;
    }
  };

  const onPosition = (position: number, playing: boolean) => {
    if (!segment) return;
    // After a cue, the reports before the new sound lands belong to the
    // reset, not to the segment.
    if (!landed) {
      if (position < segment.startS - 0.3) return;
      landed = true;
      foldTo(position);
      return;
    }
    const jumped =
      position < lastPosition - 0.05 || position - lastPosition > JUMP_S;
    if (jumped) {
      deck.fx.stopAll();
      rose = false;
      foldTo(position);
    }
    lastPosition = position;
    if (!playing) return;

    if (upNext && position >= segment.endS - CUE_LEAD_S) {
      cue();
      return;
    }

    const { rate } = deck.state();
    // THE RISE INTO THE CUT, started so it ends exactly on it.
    if (upNext && fx?.before && fx.beforeS && !rose) {
      const toCut = (segment.endS - position) / rate;
      const lengthS = Math.round((fx.beforeS / rate) * 20) / 20;
      if (toCut <= lengthS + 0.2 && toCut > 0.05) {
        rose = true;
        deck.fx.play(fx.before, toCut, lengthS);
      }
    }
    const { moves } = segment.mix;
    while (next < moves.length) {
      const move = moves[next];
      const ahead = move.atS - position;
      if (ahead > LOOKAHEAD_S) break;
      next += 1;
      const delayMs = Math.max(0, (ahead / rate) * 1000);
      const timer = setTimeout(() => {
        timers.delete(timer);
        if (cancelled) return;
        applyMove(move);
      }, delayMs);
      timers.add(timer);
    }
  };

  const unsubscribe = deck.subscribe((state, previous) => {
    if (state.loadNonce !== previous.loadNonce) {
      clearTimers();
      if (cued && state.current?.id === cued.soundId) {
        // The cut the set asked for.
        const seg = cued;
        cued = null;
        segment = seg;
        landed = false;
        set = seg.set;
        setTempo = seg.tempo;
        played.add(seg.soundId);
        next = nextMoveIndex(seg.mix, seg.startS);
        lastPosition = seg.startS;
        report.status('mixing');
        publishStage();
        chooseUpNext();
        return;
      }
      if (
        singleSound &&
        !cued &&
        upNext &&
        previous.playing &&
        segment &&
        previous.position >= segment.endS - 1
      ) {
        cue();
        return;
      }
      // A load the set did not ask for: join it once it is playing, and
      // plan the rest of the run from there.
      cued = null;
      segment = null;
      setUpNext(null);
      deck.fx.stopAll();
      order = [];
      if (state.current) {
        if (maps.has(state.current.id)) {
          // Join on the next tick, once the new stream reports.
          queueMicrotask(() => {
            if (!cancelled && !segment && !cued) join();
          });
        } else if (failed.has(state.current.id)) {
          passOver();
        } else {
          void pump();
        }
      }
      return;
    }
    if (state.position !== previous.position) {
      onPosition(state.position, state.playing);
    }
    if (state.playing && !previous.playing) passOver();
    // A pause stops the clock; whatever was on a timer would land late.
    if (!state.playing && previous.playing) {
      clearTimers();
      deck.fx.stopAll();
      rose = false;
      if (landingSet) foldTo(state.position);
      else if (segment) next = nextMoveIndex(segment.mix, state.position);
    }
  });

  report.status('preparing');
  deck.fx.preload();
  publishProgress();
  void pump();

  return {
    playSet: id => {
      set = djSet(id);
      recent.push(id);
      // A cut in flight: the sound on its way in takes the pick, and is
      // shaped by it the moment it lands.
      const onItsWay = cued && maps.get(cued.soundId);
      if (cued && onItsWay) {
        cued = restage(cued, set, onItsWay);
        applyMove(stateAt(cued.mix, cued.startS));
        return;
      }
      // Nothing playing yet: `join` takes it. What could not be read gets
      // another try, since a pick is how somebody asks for one.
      const map = segment ? maps.get(segment.soundId) : undefined;
      if (!segment || !map) {
        if (failed.size) {
          failed.clear();
          report.status('preparing');
          publishProgress();
          void pump();
        }
        return;
      }
      segment = restage(segment, set, map);
      setTempo = segment.tempo;
      clearTimers();
      if (singleSound) {
        // Its next time round is under the new set too.
        upNext = null;
        chooseUpNext();
      } else {
        // The record after this one stands; only the glue into it changes.
        setUpNext(upNext);
      }
      if (!landed) return;
      const { position, playing, rate } = deck.state();
      if (!playing || map.bpm <= 0) {
        foldTo(position);
        return;
      }
      const beats = (position - map.firstBarS) / map.beatS;
      const waitS = (Math.ceil(beats + 0.1) - beats) * map.beatS;
      // Nothing of the old set's may fire in the meantime.
      next = segment.mix.moves.length;
      landingSet = true;
      report.look(stateAt(segment.mix, position + waitS));
      const timer = setTimeout(
        () => {
          timers.delete(timer);
          if (!cancelled) foldTo(deck.state().position);
        },
        (waitS / rate) * 1000,
      );
      timers.add(timer);
    },
    stop: off => {
      cancelled = true;
      clearTimers();
      deck.fx.stopAll();
      // Back to the person's own level, as gently as the DJ came in.
      if (off) deck.setLevelDb(0, LEVEL_ENTER_S);
      unsubscribe();
      report.progress(0, 0);
      report.stage(null);
    },
  };
}
