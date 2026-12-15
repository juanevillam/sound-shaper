// ---------------------------------------------------------------------------
// AUTO DJ — PLAYING A SET OVER A SONG. `setLibrary.ts` says what each part of
// a song should sound like and which skill gets from one to the next; this
// lays that over a real song's sections (`sections.ts`) as a timeline of moves
// on bars and beats. Pure and DETERMINISTIC: nothing in here is random, so a
// set is the same performance every time it meets the same song.
//
// WHERE EACH KIND OF MOVE IS ALLOWED TO LAND:
//   · the curve, the wall and the speed only ever ramp, so they land on the
//     downbeat itself;
//   · Reverb, Echo, and switching Bass Boost or 8D on or off REWIRE the audio
//     graph under a mute of up to ~200 ms (`audioEngine.ts`). On a downbeat
//     that is a hole in the music. A breath before one it is the drop-out a
//     DJ makes on purpose, and the new sound arrives exactly on the beat. So
//     every switch lands `breathS` early, and never anywhere else.
//
// A SPEED CHANGE IS A SLIDE, EXCEPT ON THE DROP. Going from slowed to ultra
// slowed walks down a slider stop a beat, the way a hand would; a drop throws
// the new speed on at once, because that jump is what makes it a drop.
// ---------------------------------------------------------------------------

import { snapRate, RATE_STEP } from '../player';
import { EQ_MAX_DB, EQ_MIN_DB, type EffectLevel } from '../shapeDsp';

import { type SongMap } from './analysis';
import {
  restState,
  stateAt,
  type DjMove,
  type DjSpeed,
  type DjState,
  type Mix,
} from './plan';
import { phraseBars, type Section } from './sections';
import {
  curve,
  sceneRate,
  type DjSet,
  type Into,
  type Out,
  type Phrase,
  type Scene,
} from './setLibrary';

/** Where a filter closes TO: the bottom kept, the top pulled right down. */
const CLOSED: number[] = [2, 0, -4, -9, -12];
/**
 * What a wall stands on. The wall is already the filter, and a shaped curve
 * under it pays a second trim the leveller cannot win back (`loudness.ts`).
 */
const FLAT: number[] = [0, 0, 0, 0, 0];

/** The longest a rewire mutes for, in seconds of real time. */
const REWIRE_S = 0.24;
const EPS = 1e-6;

const clampDb = (g: number) =>
  Math.max(EQ_MIN_DB, Math.min(EQ_MAX_DB, Math.round(g)));
const towards = (from: number[], to: number[], k: number): number[] =>
  from.map((g, i) => clampDb(g + (to[i] - g) * k));
const sameCurve = (a: readonly number[], b: readonly number[]) =>
  a.every((g, i) => g === b[i]);

/** How many bars each way in and way out takes. */
const INTO_BARS: Record<Into, number> = {
  filter: 4,
  wall: 4,
  sink: 4,
  climb: 4,
  brake: 1,
  chop: 2,
  hush: 4,
  launch: 4,
  dive: 4,
};
const outBars = (out: Out, heat: number): number =>
  out === 'cut' ? 0 : out === 'brake' ? 1 : heat <= 3 ? 4 : 2;

/** A vinyl brake: the platter slowing under the hand, beat by beat. */
const BRAKE = [0.9, 0.8, 0.7, 0.6];

/** A phrase gesture is four bars, its return included. */
const GESTURE_BARS = 4;

const SLOWER: Record<DjSpeed, DjSpeed> = {
  spedUp: 'original',
  original: 'slowed',
  slowed: 'ultraSlowed',
  ultraSlowed: 'ultraSlowed',
};
const FASTER: Record<DjSpeed, DjSpeed> = {
  ultraSlowed: 'slowed',
  slowed: 'original',
  original: 'spedUp',
  spedUp: 'spedUp',
};

const SWITCHES = ['reverb', 'echo', 'bass', 'eightD'] as const;
/** Whether going from `a` to `b` rewires the graph, rather than ramps. */
const rewires = (
  key: (typeof SWITCHES)[number],
  a: EffectLevel,
  b: EffectLevel,
): boolean =>
  key === 'reverb' || key === 'echo'
    ? a !== b
    : (a === 'off') !== (b === 'off');

/** How many effects switch between two scenes — a set is held to two. */
export const switchesBetween = (
  a: Pick<Scene, (typeof SWITCHES)[number]>,
  b: Pick<Scene, (typeof SWITCHES)[number]>,
): number => SWITCHES.filter(k => rewires(k, a[k], b[k])).length;

export type Performance = {
  mix: Mix;
  /** The speed the song is at as it starts to leave. */
  leaveRate: number;
};

export function choreograph(opts: {
  map: SongMap;
  sections: Section[];
  set: DjSet;
  startS: number;
  endS: number;
  /** Tempo matching: a nudge on every speed the set plays, near 1. */
  base: number;
  /** Comes in behind the wall and opens here — the drop it was cued for. */
  openS?: number;
  /** How it leaves; the set's own way out unless the caller knows better. */
  out?: Out;
}): Performance {
  const { map, sections, set, startS, endS, base, openS } = opts;
  const out = opts.out ?? set.out;

  const pulse = map.bpm > 0;
  const barS = pulse ? map.beatS * 4 : map.blockS;
  const beatS = barS / 4;
  const barAt = (b: number) => map.firstBarS + b * barS;

  // ---- States --------------------------------------------------------------

  const stateOf = (s: Scene): DjState => {
    const rate = snapRate(base * sceneRate(s, map.bpm));
    return {
      gains: curve(s.eq),
      nextRoom: 'off',
      echo: s.echo,
      reverb: s.reverb,
      bass: s.bass,
      eightD: s.eightD,
      rate,
      // An edit's lowered or lifted voice IS the pitch moving with the speed;
      // a tempo nudge on the original keeps it, unless it is far enough under
      // 1× for the stretcher to start sounding metallic.
      keepPitch: s.speed === 'original' && rate >= 0.95 - EPS,
      speed: s.speed,
    };
  };
  const verse = stateOf(set.verse);
  const drop = stateOf(set.drop);
  const turn = stateOf(set.turn);
  const fall = stateOf(set.fall);

  // ---- The timeline --------------------------------------------------------

  const exitS = Math.max(startS + barS, endS - outBars(out, set.heat) * barS);
  const moves: { move: DjMove; order: number }[] = [];
  const at = (atS: number, move: Partial<DjState>) => {
    if (atS >= endS - EPS) return;
    moves.push({
      move: { atS: Math.max(startS, atS), ...move },
      order: moves.length,
    });
  };

  /** How far ahead of a line a switch lands, so its mute ends on the line. */
  const breathS = (rate: number) =>
    beatS / 2 >= REWIRE_S * rate ? beatS / 2 : beatS;

  /** Walk the speed a stop a beat from `from` to `to`, starting on `atS`. */
  const slide = (from: DjState, to: DjState, atS: number, untilS: number) => {
    const dir = Math.sign(to.rate - from.rate);
    const steps = Math.round(Math.abs(to.rate - from.rate) / RATE_STEP);
    for (let k = 1; k <= steps; k += 1) {
      const t = atS + (k - 1) * beatS;
      const last = k === steps || t + beatS >= untilS - EPS;
      at(t, {
        rate: last ? to.rate : snapRate(from.rate + dir * k * RATE_STEP),
        keepPitch: last ? to.keepPitch : false,
        speed: to.speed,
      });
      if (last) return;
    }
    if (!steps) at(atS, { keepPitch: to.keepPitch, speed: to.speed });
  };

  /** The effects that switch between two states, a breath before `lineS`. */
  const switchTo = (from: DjState, to: Partial<DjState>, lineS: number) => {
    const early: Partial<DjState> = {};
    const onLine: Partial<DjState> = {};
    for (const key of SWITCHES) {
      const level = to[key];
      if (level === undefined || level === from[key]) continue;
      (rewires(key, from[key], level) ? early : onLine)[key] = level;
    }
    if (Object.keys(early).length) at(lineS - breathS(from.rate), early);
    if (Object.keys(onLine).length) at(lineS, onLine);
  };

  /** What the song sounds like now — every line is played from here. */
  let now = restState();
  const enter = (
    next: DjState,
    lineS: number,
    untilS: number,
    how: 'throw' | 'slide',
  ) => {
    switchTo(now, next, lineS);
    if (how === 'slide' && pulse) {
      at(lineS, { gains: next.gains, nextRoom: 'off' });
      slide(now, next, lineS, untilS);
    } else {
      at(lineS, {
        gains: next.gains,
        nextRoom: 'off',
        rate: next.rate,
        keepPitch: next.keepPitch,
        speed: next.speed,
      });
    }
    now = next;
  };

  /** Next door, no deeper than a state's own reverb or echo leaves room for. */
  const wall = (level: 'low' | 'medium'): EffectLevel =>
    now.reverb !== 'off' || now.echo !== 'off' || now.bass !== 'off'
      ? 'low'
      : level;

  const close = (fromS: number, toS: number, full = 1) => {
    const steps = Math.max(1, Math.round((toS - fromS) / beatS));
    for (let k = 0; k < steps; k += 1) {
      at(fromS + k * beatS, {
        gains: towards(now.gains, CLOSED, (full * (k + 1)) / steps),
      });
    }
  };
  const chop = (fromS: number, toS: number) => {
    const beats = Math.round((toS - fromS) / beatS);
    for (let k = 0; k < beats; k += 1) {
      at(fromS + k * beatS, {
        gains: k % 2 === 0 ? towards(now.gains, CLOSED, 0.85) : now.gains,
      });
    }
  };
  const brake = (fromS: number) => {
    BRAKE.forEach((f, k) =>
      at(fromS + k * beatS, {
        rate: snapRate(now.rate * f),
        keepPitch: false,
      }),
    );
  };

  // ---- Into a drop ---------------------------------------------------------

  const into = (skill: Into, fromS: number, dropS: number) => {
    const bars = Math.max(1, Math.round((dropS - fromS) / barS));
    const step = (dir: 1 | -1) => {
      for (let k = 0; k < bars; k += 1) {
        at(fromS + k * barS, {
          rate: snapRate(now.rate + dir * (k + 1) * RATE_STEP),
          keepPitch: false,
        });
      }
    };
    switch (pulse ? skill : skill === 'wall' ? 'wall' : 'filter') {
      case 'filter':
        close(fromS, dropS);
        break;
      case 'wall':
        at(fromS, { gains: FLAT, nextRoom: 'low' });
        at(fromS + (dropS - fromS) / 2, { nextRoom: wall('medium') });
        break;
      case 'sink':
        step(-1);
        break;
      case 'climb':
        step(1);
        break;
      case 'brake':
        brake(dropS - barS);
        break;
      case 'chop':
        chop(fromS, dropS);
        break;
      case 'hush':
        at(fromS, { gains: curve('thin') });
        close(dropS - 2 * beatS, dropS);
        break;
      case 'launch':
        close(fromS, dropS);
        step(1);
        break;
      case 'dive':
        close(fromS, dropS, 0.8);
        brake(dropS - barS);
        break;
    }
  };

  // ---- On a phrase line ----------------------------------------------------

  const gesture = (phrase: Phrase, lineS: number) => {
    const backS = lineS + GESTURE_BARS * barS;
    const home = now;
    const other =
      [turn.gains, drop.gains, verse.gains, curve('bright')].find(
        g => !sameCurve(g, home.gains),
      ) ?? home.gains;
    const swap = () => {
      at(lineS, { gains: other });
      at(backS, { gains: home.gains });
    };
    const speed = (to: DjSpeed) => {
      const target = snapRate(
        base * sceneRate({ speed: to, intensity: 'medium' }, map.bpm),
      );
      const dir = phrase === 'plunge' ? -1 : 1;
      // Already at that edit, or the tempo lean put them side by side: two
      // stops further the same way.
      const rate =
        (target - home.rate) * dir >= RATE_STEP - EPS
          ? target
          : snapRate(home.rate + dir * 2 * RATE_STEP);
      if (rate === home.rate) return swap();
      const away: DjState = {
        ...home,
        rate,
        keepPitch: to === 'original' && rate >= 0.95 - EPS,
        speed: to,
      };
      const beats = Math.round(Math.abs(rate - home.rate) / RATE_STEP);
      // The way back is over a beat before the line, which may belong to the
      // next part and its own speed.
      const returnS = backS - beats * beatS;
      slide(home, away, lineS, returnS);
      slide(away, home, returnS, backS + barS);
    };
    switch (phrase) {
      case 'swap':
        return swap();
      case 'duck':
        at(lineS, { gains: FLAT, nextRoom: wall('medium') });
        at(lineS + barS, { nextRoom: 'low' });
        at(lineS + 2 * barS, { gains: home.gains, nextRoom: 'off' });
        return;
      case 'plunge':
        return pulse ? speed(SLOWER[home.speed]) : swap();
      case 'lift':
        return pulse ? speed(FASTER[home.speed]) : swap();
      case 'flick':
        chop(backS - barS, backS);
        at(backS, { gains: home.gains });
        return;
      case 'tease':
        close(backS - 2 * beatS, backS, 0.9);
        at(backS, { gains: home.gains });
        return;
      case 'lap': {
        const away: Partial<DjState> = {
          eightD: home.eightD === 'off' ? 'medium' : 'high',
        };
        switchTo(home, away, lineS);
        // A breath early whether or not it rewires: ON the line it would
        // land over whatever the next part switches there.
        at(backS - breathS(home.rate), { eightD: home.eightD });
        return;
      }
      case 'bloom': {
        // A large room costs level, and so does a boosted bottom: together
        // they only get the smallest one.
        if (home.reverb !== 'off') return swap();
        const away: Partial<DjState> = {
          reverb: home.bass === 'off' ? 'medium' : 'low',
        };
        switchTo(home, away, lineS);
        switchTo({ ...home, ...away }, { reverb: 'off' }, backS);
        return;
      }
    }
  };

  // ---- The song, part by part ----------------------------------------------

  const sceneFor = (s: Section): DjState =>
    s.kind === 'peak'
      ? drop
      : s.kind === 'break' || s.kind === 'outro'
        ? fall
        : verse;

  const first =
    sections.find(s => barAt(s.end) > startS + EPS) ??
    sections[sections.length - 1];
  now = first ? sceneFor(first) : verse;
  at(startS, now);
  if (openS !== undefined && openS > startS + EPS && openS < exitS) {
    // WALKING IN: next door first, and through the wall on the drop.
    at(startS, { gains: FLAT, nextRoom: wall('medium') });
    at(startS + (openS - startS) / 2, { nextRoom: 'low' });
  }

  const size = phraseBars(map);
  /** Which half of the drop is playing; a run of peaks keeps counting. */
  let half = 0;
  let played = 0;
  sections.forEach((s, i) => {
    const sS = barAt(s.start);
    const eS = barAt(s.end);
    if (eS <= startS + EPS || sS >= exitS - EPS) return;
    const next = sections[i + 1];
    const peak = s.kind === 'peak';
    if (peak && sections[i - 1]?.kind !== 'peak') half = 0;

    // The bars this part gives up to the way into the next drop.
    const dropS = next?.kind === 'peak' && !peak ? barAt(next.start) : -1;
    const builds = dropS > startS + barS - EPS && dropS < exitS - EPS;
    const buildS = builds
      ? Math.max(
          startS,
          dropS - Math.min(s.end - s.start, INTO_BARS[set.into]) * barS,
        )
      : eS;
    const untilS = Math.min(eS, exitS, buildS);

    if (sS > startS + EPS) {
      const landing = peak && half % 2 ? turn : sceneFor(s);
      enter(landing, sS, untilS, peak ? 'throw' : 'slide');
    } else if (peak && half % 2) {
      now = turn;
    }

    // WHERE THE GESTURES GO: the calm sets leave the first half of every
    // eight bars alone and play on alternate phrases; the rest play in the
    // second half of each one.
    // Alternate phrases take the set's own gesture and a lighter one, so a
    // long verse is never the same trick four times over.
    const calm = set.heat <= 3;
    const lighter: Phrase = set.phrase === 'swap' ? 'tease' : 'swap';
    for (let b = s.start; b < s.end; b += size) {
      const lineS = barAt(b);
      if (lineS >= untilS - EPS) break;
      if (peak && b > s.start && lineS > startS + EPS) {
        // THE DROP CHANGES FACE every phrase, with a fill into the change.
        half += 1;
        const face = half % 2 ? turn : drop;
        if (set.heat >= 8) chop(lineS - barS, lineS);
        else if (set.heat >= 4) close(lineS - 2 * beatS, lineS, 0.9);
        enter(face, lineS, untilS, 'throw');
      }
      const gestureS = lineS + (size - GESTURE_BARS) * barS;
      const fits =
        gestureS > startS + EPS &&
        gestureS + GESTURE_BARS * barS <= untilS + EPS;
      const turnOf = calm ? ((b - s.start) / size) % 2 === 1 : true;
      if (fits && turnOf && (!peak || set.heat >= 6)) {
        gesture(calm || played % 2 === 0 ? set.phrase : lighter, gestureS);
        played += 1;
      }
    }
    if (peak) half += 1;

    // A walk-in is already behind the wall all the way to its drop.
    if (builds && !(openS !== undefined && Math.abs(openS - dropS) < EPS)) {
      into(set.into, buildS, dropS);
    }
  });

  // ---- The way out ---------------------------------------------------------

  const leaveRate = stateAt(
    { setId: set.id, moves: merge(moves) },
    exitS - EPS,
  ).rate;
  if (out === 'room') {
    at(exitS, { gains: FLAT, nextRoom: 'low' });
    at(exitS + (endS - exitS) / 2, { nextRoom: wall('medium') });
  } else if (out === 'sweep') {
    close(exitS, endS);
  } else if (out === 'brake') {
    if (pulse) brake(exitS);
    else close(exitS, endS);
  }

  return { mix: { setId: set.id, moves: merge(moves) }, leaveRate };
}

/** In time order, with everything on one instant folded into one move. */
function merge(moves: { move: DjMove; order: number }[]): DjMove[] {
  const sorted = [...moves].sort(
    (a, b) => a.move.atS - b.move.atS || a.order - b.order,
  );
  const merged: DjMove[] = [];
  for (const { move } of sorted) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(move.atS - last.atS) < EPS) {
      Object.assign(last, move, { atS: last.atS });
    } else {
      merged.push({ ...move });
    }
  }
  return merged;
}
