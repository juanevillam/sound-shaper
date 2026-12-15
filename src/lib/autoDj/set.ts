// ---------------------------------------------------------------------------
// AUTO DJ — THE SET. A DJ does not play whole songs: they play the good part
// of one, take it out with an effect, and bring the next one in where it
// counts (Juan, 2026-11-04). This file decides WHICH sound comes next, WHICH
// part of it. Pure, so it is unit-tested; `AutoDjDirector` plays it.
//
// IT IS PLANNED FROM THE SONGS' PARTS (`sections.ts`), NOT FROM A CLOCK.
//   · THE ORDER is planned up front, once the whole library is read
//     (`planOrder`): each sound near the last one's tempo, and the run as a
//     whole shaped like a night — a warm-up, a long peak, a come-down.
//   · THE ENTRY follows where the last sound left the set. When one sound's
//     best part ends, the next comes in ON its best part — straight on the
//     drop, or on the build that throws it open; when one leaves on a
//     breakdown, the next comes in on a build or a verse and climbs. A sound
//     is almost never started from its first bar: a DJ cues the good part,
//     and the best peak is chosen, not the first one.
//   · THE EXIT is where the song itself lets go — the end of the peak, or
//     the first bars of the breakdown after it — so the part you are enjoying
//     always plays out (Juan, 2026-11-04: "me gustaba como estaba pasando y
//     de repente me cambia la canción").
//   · THE MOVES are not decided here. Every segment is given one of the 70
//     sets (`setLibrary.ts`), and `choreography.ts` plays it over the part.
//
// THE CUT IS A RELOAD. The player has one source, so the next sound loads on
// the downbeat where this one ends. The way-out effect is what makes that read
// as a transition rather than a skip, and every effect may switch there: a
// rewire's mute hides inside the load.
// ---------------------------------------------------------------------------

import { snapRate } from '../player';

import { type SongMap } from './analysis';
import { choreograph, type Performance } from './choreography';
import { rng, type Mix } from './plan';
import {
  findSections,
  hotness,
  peakRuns,
  phraseBars,
  type Section,
} from './sections';
import { sceneRate, type DjSet, type Out } from './setLibrary';

/** How a segment comes in. */
export type Entry = 'drop' | 'walk-in' | 'verse' | 'cut';
/**
 * Where a segment leaves the set: at the top of a PEAK, after the song has
 * begun to FALL, or on a BUILD it never lets land — the chorus kept back for
 * when the set returns to that song, and the next record's drop landing in
 * its place.
 */
export type EndsOn = 'peak' | 'fall' | 'build';
/**
 * Which part of a song a segment plays:
 *   · PEAK    — its best part;
 *   · OPENING — how it starts, its intro or first verse, leaving before the
 *               chorus so the set can come back for it;
 *   · LATER   — a return to a song the set left earlier, from `fromBar` on.
 */
export type Part = 'peak' | 'opening' | 'later';

export type Segment = {
  soundId: string;
  /** Sound time, on a bar line (or the playhead, for a segment joined late). */
  startS: number;
  /** Sound time, on a bar line — where the next segment cuts in. */
  endS: number;
  /** The set it plays, and the tempo nudge that set is played at. */
  set: DjSet;
  base: number;
  /** Where a walk-in comes through the wall. */
  openS?: number;
  /** The tempo this segment leaves at, 0 when the song has no pulse. */
  tempo: number;
  entry: Entry;
  exit: Out;
  endsOn: EndsOn;
  part: Part;
  /**
   * Where the set can come back to this sound: the bar it left on, when a
   * peak still lies ahead of it. Undefined when the song is spent.
   */
  resumeBar?: number;
  /** The last of a run: it plays to its own end instead of leaving. */
  finale?: boolean;
  /** Every move inside the segment, sorted; the first is at `startS`. */
  mix: Mix;
};

export type PoolSound = { soundId: string; map: SongMap };

// --- Speed ----------------------------------------------------------------

/**
 * How far every speed a set plays may be nudged to keep the tempo. Beyond this
 * the tempo is let go and the cut is a hard one — a DJ dragging a record 20%
 * off its speed to beatmatch is worse than a clean cut.
 */
const MATCH_REACH = 0.1;

/**
 * THE NUDGE THAT PUTS `bpm`, ENTERING AT `entryRate`, ON THE TEMPO THE LAST
 * SONG LEFT. Half- and double-time are the same tempo to a dancer, so 89
 * against 178 is a match with no nudge at all.
 */
export function matchRate(
  setTempo: number,
  bpm: number,
  entryRate = 1,
): { base: number; matched: boolean } {
  if (setTempo <= 0 || bpm <= 0) return { base: 1, matched: false };
  let best = Infinity;
  for (const folded of [bpm / 2, bpm, bpm * 2]) {
    const r = setTempo / (folded * entryRate);
    if (Math.abs(Math.log(r)) < Math.abs(Math.log(best))) best = r;
  }
  if (Math.abs(best - 1) > MATCH_REACH) return { base: 1, matched: false };
  return { base: snapRate(best), matched: true };
}

/** How far apart two tempos are, in octaves, folding half/double time. */
export function tempoDistance(a: number, b: number): number {
  if (a <= 0 || b <= 0) return 0.5;
  const d = Math.abs(Math.log2(a / b)) % 1;
  return Math.min(d, 1 - d);
}

// --- The order ------------------------------------------------------------

/**
 * WHERE IN THE NIGHT the run is, 0…1, to how strong a sound it wants, 0…1
 * (as a rank among the library). A warm-up, a long peak, a come-down.
 */
const arcTarget = (t: number): number =>
  t < 0.25 ? 0.3 + t * 1.8 : t < 0.8 ? 0.9 : 0.55;

/**
 * THE ORDER OF A WHOLE RUN THROUGH THE LIBRARY, planned before it starts:
 * every sound in `pool` but `firstId`, each chosen for being near the last
 * one's tempo and for fitting where the run is in its arc — with a little
 * chance in it, so no two runs are the same.
 */
export function planOrder(
  pool: PoolSound[],
  firstId: string | null,
  startTempo: number,
  random: () => number,
): string[] {
  const hot = new Map(pool.map(p => [p.soundId, hotness(findSections(p.map))]));
  const ranked = [...pool].sort(
    (a, b) => (hot.get(a.soundId) ?? 0) - (hot.get(b.soundId) ?? 0),
  );
  const rank = new Map(
    ranked.map((p, i) => [
      p.soundId,
      ranked.length > 1 ? i / (ranked.length - 1) : 0.5,
    ]),
  );
  const left = pool.filter(p => p.soundId !== firstId);
  const total = left.length;
  const order: string[] = [];
  let tempo = startTempo;
  while (left.length) {
    const target = arcTarget(total > 1 ? order.length / (total - 1) : 0.5);
    let best = 0;
    let bestCost = Infinity;
    left.forEach((p, i) => {
      const bpm = p.map.bpm;
      // A sound with no pulse has no tempo to clash with.
      const apart = tempo > 0 && bpm > 0 ? tempoDistance(tempo, bpm) : 0.08;
      const cost =
        apart * 4 +
        Math.abs((rank.get(p.soundId) ?? 0.5) - target) +
        random() * 0.6;
      if (cost < bestCost) {
        bestCost = cost;
        best = i;
      }
    });
    const [next] = left.splice(best, 1);
    order.push(next.soundId);
    if (next.map.bpm > 0) tempo = next.map.bpm;
  }
  return order;
}

// --- Segments -------------------------------------------------------------

/**
 * The longest one sound stays in the set (Juan, 2026-11-07: at 210 s a track
 * with a long reggaeton peak played almost whole, reading as Shaper on one
 * song rather than a DJ cutting between records). A return (`later`) is
 * shorter still, so the second visit is a callback, never another full turn.
 */
const MAX_SEGMENT_S = 72;
const MAX_RETURN_S = 44;
/** The shortest stretch worth bringing a sound in for. */
const MIN_SEGMENT_S = 24;

const barTime = (map: SongMap, bar: number): number =>
  map.firstBarS + bar * (map.bpm > 0 ? map.beatS * 4 : map.blockS);

/** What every segment is, once its part of the song is chosen. */
function stage(
  fields: Omit<Segment, 'tempo' | 'mix'>,
  map: SongMap,
  sections: Section[],
  setTempo: number,
): Segment {
  const { mix, leaveRate }: Performance = choreograph({
    map,
    sections,
    set: fields.set,
    startS: fields.startS,
    endS: fields.endS,
    base: fields.base,
    openS: fields.openS,
    out: fields.exit,
  });
  return {
    ...fields,
    tempo: map.bpm > 0 ? map.bpm * leaveRate : setTempo,
    mix,
  };
}

/**
 * THE SAME PART OF THE SAME SONG UNDER ANOTHER SET — a pad tapped while it
 * plays. Where the segment starts and ends does not move, so what comes after
 * it still stands.
 */
export const restage = (segment: Segment, set: DjSet, map: SongMap): Segment =>
  stage(
    { ...segment, set, exit: segment.finale ? 'cut' : set.out },
    map,
    findSections(map),
    segment.tempo,
  );

/**
 * Where a segment that came in at bar `from` leaves, given the peak run it
 * was cued for: the end of that peak — or a phrase into the part after it, so
 * the set sometimes changes record on the way down instead of at the top.
 * `maxS` caps the turn (shorter when returning to a song a second time).
 */
function chooseEnd(
  map: SongMap,
  sections: Section[],
  run: [number, number],
  from: number,
  random: () => number,
  maxS = MAX_SEGMENT_S,
): { end: number; endsOn: EndsOn } {
  const n = map.bars.length;
  const size = phraseBars(map);
  const startS = barTime(map, from);
  const fits = (b: number) => barTime(map, b) - startS <= maxS;
  // One peak section by default; a contiguous second one only when both fit
  // comfortably inside `maxS`. Never chain a separate peak run across a break.
  let last = run[0];
  while (last < run[1] && fits(sections[last + 1].end)) last += 1;

  let end = sections[last].end;
  let endsOn: EndsOn = 'peak';
  const after = sections[last + 1];
  if (after && after.kind !== 'peak' && random() < 0.3) {
    const into = Math.min(after.end, after.start + size);
    if (fits(into)) {
      end = into;
      endsOn = 'fall';
    }
  }
  // The guard: a peak that runs on past the cap leaves on a phrase line.
  while (!fits(end) && end - size > from) end -= size;
  // Too short to be worth it: a phrase further.
  while (barTime(map, end) - startS < MIN_SEGMENT_S && end < n) {
    end = Math.min(n, end + size);
    endsOn = 'fall';
  }
  return { end, endsOn };
}

/** The first bar of a song's first peak — where its opening runs up to. */
export function firstPeakBar(map: SongMap): number {
  const sections = findSections(map);
  const run = peakRuns(sections).sort((x, y) => x[0] - y[0])[0];
  return run ? sections[run[0]].start : 0;
}

/** Where the set can come back to a song it leaves at bar `end`. */
function resumeFrom(
  map: SongMap,
  sections: Section[],
  end: number,
): number | undefined {
  const ahead = peakRuns(sections).some(([a]) => sections[a].start >= end);
  return ahead && end <= map.bars.length - 16 ? end : undefined;
}

/**
 * THE NEXT SEGMENT OF THE SET: a part of `next`, brought in after a segment
 * that left the set at `setTempo` and `after` — on a peak, falling, or on a
 * build the next drop should answer. `finale` plays the sound out to its end:
 * the last record of a run.
 */
export function planSegment(opts: {
  next: PoolSound;
  set: DjSet;
  seed: number;
  setTempo: number;
  after?: EndsOn;
  part?: Part;
  /** For `later`: the bar the set left this song on. */
  fromBar?: number;
  finale?: boolean;
}): Segment {
  const {
    next,
    set,
    seed,
    setTempo,
    after = 'peak',
    fromBar = 0,
    finale = false,
  } = opts;
  const random = rng(seed);
  const { map } = next;
  const sections = findSections(map);
  const n = map.bars.length;
  const size = phraseBars(map);
  let part: Part = opts.part ?? 'peak';

  const byPosition = peakRuns(sections).sort((x, y) => x[0] - y[0]);
  const firstPeak = byPosition[0] ? sections[byPosition[0][0]].start : 0;
  // An opening needs something before the chorus to play.
  if (part === 'opening' && firstPeak < 16) part = 'peak';

  let from: number;
  let end: number;
  let endsOn: EndsOn;
  let entry: Entry;
  let openBar: number | undefined;

  if (part === 'opening') {
    // HOW THE SONG STARTS: its intro now and then — a long one only from
    // its last phrase — otherwise straight in on its first verse.
    const intro = sections[0];
    const verse = sections.find(s => s.start > 0 && s.start < firstPeak);
    if (intro.kind !== 'intro' || !verse || random() < 0.3) {
      from = intro.end - intro.start >= 16 ? intro.end - size : 0;
    } else {
      from = verse.start;
    }
    entry = 'verse';
    // OUT ON THE BUILD, the chorus kept back — or, less often, through it.
    if (random() < 0.65 && firstPeak - from >= 12) {
      end = firstPeak;
      endsOn = 'build';
    } else {
      ({ end, endsOn } = chooseEnd(map, sections, byPosition[0], from, random));
    }
  } else {
    // PEAK, or LATER: a peak to aim for — the best of them, or for a return
    // the first one still ahead of where the set left the song.
    const ahead = byPosition.filter(([a]) => sections[a].start >= fromBar);
    const runs =
      part === 'later' && ahead.length
        ? [ahead[0], ...ahead.slice(1)]
        : peakRuns(sections);
    const chosen =
      part === 'peak' && runs.length > 1 && random() < 0.35
        ? runs[1 + Math.floor(random() * (runs.length - 1))]
        : runs[0];
    // A LONG PEAK — a song that stays up for minutes, as a lot of reggaeton
    // does — is cued at one of its own sections, not always its first: that
    // first one is often the song's opening bar.
    let first = chosen[0];
    if (
      part === 'peak' &&
      chosen[1] > chosen[0] &&
      (sections[chosen[0]].start === 0 || random() < 0.5)
    ) {
      first = chosen[0] + 1 + Math.floor(random() * (chosen[1] - chosen[0]));
    }
    const run: [number, number] = [first, chosen[1]];
    const peak = sections[first];
    // What leads into it, when that is a different part (not more peak).
    const lead =
      sections[first - 1]?.kind === 'peak' ? undefined : sections[first - 1];

    // WHERE IN IT: on the drop, on the build before it, or a part earlier —
    // weighted by how the last sound left. A build left hanging is answered
    // by a drop almost every time.
    const r = random();
    const dropOdds = after === 'build' ? 0.9 : after === 'peak' ? 0.6 : 0.15;
    const wantDrop = r < dropOdds;
    const wantBuild = !wantDrop && r < dropOdds + (1 - dropOdds) * 0.65;
    from = peak.start;
    entry = 'drop';
    if (part === 'later' && fromBar > 0 && lead && lead.start >= fromBar) {
      // A return picks the song up where it was left, when that is close.
      if (random() < 0.5) {
        from = Math.max(fromBar, lead.start);
        entry = 'verse';
      }
    }
    if (entry === 'drop' && !wantDrop && lead && lead.start > 0) {
      if (wantBuild || lead.kind === 'build') {
        from = Math.max(lead.start, peak.start - size);
        entry = 'walk-in';
        openBar = peak.start;
      } else {
        from = lead.start;
        entry = 'verse';
      }
    } else if (
      entry === 'drop' &&
      peak.end - peak.start >= 2 * size &&
      random() < 0.25
    ) {
      // Halfway into a long drop: the cut lands in the middle of it.
      from = peak.start + size;
    }
    ({ end, endsOn } = chooseEnd(
      map,
      sections,
      run,
      from,
      random,
      part === 'later' ? MAX_RETURN_S : MAX_SEGMENT_S,
    ));
  }

  // The scene it comes in on is the one whose tempo has to meet the last.
  const { base, matched } = matchRate(
    setTempo,
    map.bpm,
    sceneRate(entry === 'drop' ? set.drop : set.verse, map.bpm),
  );
  // A tempo that could not be matched is a hard cut, whatever was planned.
  if (!matched && entry === 'walk-in' && openBar !== undefined) {
    from = openBar;
    entry = 'drop';
    openBar = undefined;
  }
  if (n <= 16) {
    from = 0;
    entry = 'cut';
    openBar = undefined;
  } else if (from === 0 && part !== 'opening') {
    // Never the song's first bar, unless it is the song's opening on purpose.
    from = Math.min(size, n - 16);
    entry = 'cut';
  }
  if (finale) {
    end = n;
    endsOn = 'fall';
  }
  if (end <= from) end = Math.min(n, from + size);

  return stage(
    {
      soundId: next.soundId,
      startS: barTime(map, from),
      endS: Math.min(map.durationS, barTime(map, end)),
      set,
      base,
      openS: openBar === undefined ? undefined : barTime(map, openBar),
      entry,
      exit: finale ? 'cut' : set.out,
      endsOn,
      part,
      finale,
      // A song that already came back (`later`) is spent — never a third turn.
      resumeBar:
        finale || part === 'later' ? undefined : resumeFrom(map, sections, end),
    },
    map,
    sections,
    setTempo,
  );
}

/**
 * THE SEGMENT A SET STARTS WITH, or the one a sound picked by hand becomes:
 * the sound plays on from where it is, through its next peak, to where it
 * falls — at least `minS` later. No cut on the way in: it is already playing.
 */
export function joinSegment(opts: {
  sound: PoolSound;
  set: DjSet;
  seed: number;
  atS: number;
  setTempo: number;
  minS?: number;
}): Segment {
  const { sound, set, seed, atS, setTempo, minS = 40 } = opts;
  const random = rng(seed);
  const { map } = sound;
  const sections = findSections(map);
  const n = map.bars.length;
  const size = phraseBars(map);
  const barS = map.bpm > 0 ? map.beatS * 4 : map.blockS;
  const here = Math.max(0, Math.floor((atS - map.firstBarS) / barS));

  // The first peak that ends far enough ahead.
  const run = peakRuns(sections)
    .sort((x, y) => x[0] - y[0])
    .find(([, b]) => barTime(map, sections[b].end) >= atS + minS);
  let end = n;
  let endsOn: EndsOn = 'fall';
  if (run) {
    ({ end, endsOn } = chooseEnd(
      map,
      sections,
      run,
      Math.max(here, sections[run[0]].start),
      random,
    ));
  } else {
    // No peak left ahead: the next phrase line at least `minS` away.
    for (let b = here + size; b <= n; b += size) {
      if (barTime(map, b) >= atS + minS) {
        end = b;
        break;
      }
    }
  }

  return stage(
    {
      soundId: sound.soundId,
      startS: atS,
      endS: Math.min(map.durationS, barTime(map, end)),
      set,
      base: matchRate(setTempo, map.bpm, sceneRate(set.verse, map.bpm)).base,
      entry: 'cut',
      exit: set.out,
      endsOn,
      part: 'peak',
      resumeBar: resumeFrom(map, sections, end),
    },
    map,
    sections,
    setTempo,
  );
}

/**
 * ONE SOUND MIXED ON ITS OWN (`mode === 'sound'`): the whole record from `atS`
 * to its end under one set, never cutting away. When it finishes the director
 * brings it back from the top.
 */
export function planSoundSegment(opts: {
  sound: PoolSound;
  set: DjSet;
  atS: number;
}): Segment {
  const { sound, set, atS } = opts;
  const { map } = sound;
  const barS = map.bpm > 0 ? map.beatS * 4 : map.blockS;
  return stage(
    {
      soundId: sound.soundId,
      startS: atS,
      endS: Math.max(
        atS + barS,
        Math.min(map.durationS, barTime(map, map.bars.length)),
      ),
      set,
      base: 1,
      entry: 'cut',
      exit: set.out,
      endsOn: 'fall',
      part: 'peak',
    },
    map,
    findSections(map),
    0,
  );
}

// --- Between records ------------------------------------------------------

export type TransitionFx = {
  /** Rises INTO the cut, ending on it. */
  before?: 'riser' | 'reverseCymbal';
  /** How long the riser runs, in seconds of the outgoing music. */
  beforeS?: number;
  /** Lands ON the cut. */
  on?: 'downlifter' | 'zap';
  /** How long the incoming sound fades in over. */
  fadeInS: number;
};

/**
 * THE GLUE BETWEEN TWO SEGMENTS, chosen from how one leaves and the other
 * comes in: a build cut short rises into the next drop and lands on a
 * downlifter or zap; a filter sweep or the wall rises too; a verse slides in
 * on a downlifter. Every cut gets SOMETHING: a record must never simply
 * appear (Juan, 2026-11-04).
 */
export function transitionFx(
  from: Segment,
  to: Segment,
  random: () => number,
  barS: number,
): TransitionFx {
  const fx: TransitionFx = { fadeInS: 0.03 };
  const riseOdds =
    from.endsOn === 'build'
      ? 0.95
      : from.exit === 'sweep' || from.exit === 'room'
        ? 0.6
        : from.exit === 'cut'
          ? 0.35
          : 0;
  if (random() < riseOdds) {
    if (random() < 0.65) {
      fx.before = 'riser';
      fx.beforeS = (random() < 0.5 ? 2 : 4) * barS;
    } else {
      fx.before = 'reverseCymbal';
      fx.beforeS = barS / 2;
    }
  }
  if (to.entry === 'drop' || to.entry === 'cut' || from.exit === 'brake') {
    fx.on = random() < 0.65 ? 'downlifter' : 'zap';
  } else if (to.entry === 'verse') {
    fx.on = random() < 0.7 ? 'downlifter' : undefined;
    fx.fadeInS = 0.35;
  } else {
    // A walk-in: the wall is the arrival; a downlifter now and then.
    fx.on = random() < 0.3 ? 'downlifter' : undefined;
    fx.fadeInS = 0.2;
  }
  if (!fx.before && !fx.on) fx.on = 'downlifter';
  // A riser's length is the music's: never more than ~6 s, never under 1.
  if (fx.beforeS !== undefined)
    fx.beforeS = Math.max(1, Math.min(6, fx.beforeS));
  return fx;
}
