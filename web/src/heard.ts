import { audioEngine } from '@app/lib/audioEngine';
import { ANALYSIS_SAMPLE_RATE } from '@app/lib/autoDj/analysis';

import type { Sound } from './library';
import { playerState, playheadS, subscribePlayer } from './player';
import { placeIn, songSound, type SongSound } from './songMatch';
import tapUrl from './worklets/loudnessTap.js?url&no-inline';

/**
 * WHERE IN THE SOUND THE MUSIC REALLY IS, while DJ Juan mixes: for his lights,
 * and for his own hand on the controls. The app's answer is
 * `audioEngine.heardPosition`; its numbers belong to its native stretcher, and
 * a browser has none of those delays and others of its own.
 *
 * `currentTime` IS NOT TO BE TRUSTED. Measured (2026-12-15) with a click track
 * through this engine, recorded at the end of the graph, and with the 33 songs
 * of Juan's library:
 *
 * - CHROMIUM is right to 2 ms from the top of a sound, at any speed and across
 *   speed changes. But A SEEK IN AN MP3 LANDS 20 TO 600 ms FROM WHERE IT SAYS,
 *   another amount for every file and place, and stays wrong until the next.
 * - SAFARI keeps about a third of a second of sound ready, and EVERY SPEED
 *   CHANGE adds to how wrong it is, by up to a third of a second each way.
 *
 * There is no number to write down for either, so the page LISTENS: the sound
 * coming out of the element is matched against the song's own file
 * (`songMatch.ts`). Over 1,320 places in those songs it was never wrong and
 * answered 93 times in 100 from 0.6 s of sound. Until it is certain the
 * answer is null, and where there is no answer there is no light.
 */

/** Each soft limiter resamples: Bass Boost's, and Reverb's. */
const LIMITER_S = 0.003;
/** From the element to the graph, in Chromium. */
const ELEMENT_S = 0.003;

const CHROMIUM = /Chrome\//.test(navigator.userAgent);

/** A block of the tap, in frames. */
const BLOCK = 256;
/** How much is matched at once, at least and at most, in seconds. */
const ENOUGH_S = 0.6;
const WINDOW_S = 1.6;
/** Right after a change the sound is still the one from before it. */
const SETTLE_S = 0.1;
/** The power of no sound at all, which no quiet part of a song is. */
const SILENT = 1e-12;
/**
 * How far to look around where the song should be, in seconds of it, and how
 * far after a whole window with no answer.
 */
const REACH_S = 0.7;
const REACH_WIDE_S = 1.5;
/** The same, once the place is known. */
const REACH_KNOWN_S = 0.03;
/**
 * How well a place must fit, and how far ahead of any other place. The second
 * is the judge: a loop fits itself well in several.
 */
const FITS = 0.8;
const AHEAD = 0.08;
/** How closely two answers in a row must agree to be believed. */
const AGREE_S = 0.006;
/** Under this fit, this many times in a row, a place is lost. */
const LOST = 0.6;
const LOST_AFTER = 5;
/** How many of the tap's messages between two searches of the whole reach. */
const SEARCH_EVERY = 2;
/** How many answers make up Chromium's one error, before it stops asking. */
const ASKED = 8;

/** A place in the song at a moment of the audio clock. */
type Place = { atS: number; ctxS: number };

// ── The song's own side of the match ───────────────────────────────────────

/** The last few songs read, a third of a megabyte each. */
const songs = new Map<string, Promise<SongSound | null>>();
const KEPT = 4;

const readSong = ({ id, audioUrl }: Sound): Promise<SongSound | null> => {
  const have = songs.get(id);
  if (have) return have;
  const read = fetch(audioUrl, { mode: 'cors', credentials: 'omit' })
    .then(response => response.arrayBuffer())
    .then(bytes =>
      new OfflineAudioContext(1, 1, ANALYSIS_SAMPLE_RATE).decodeAudioData(
        bytes,
      ),
    )
    .then(buffer =>
      songSound(
        Array.from({ length: buffer.numberOfChannels }, (_, i) =>
          buffer.getChannelData(i),
        ),
        buffer.sampleRate,
      ),
    )
    .catch(() => {
      songs.delete(id);
      return null;
    });
  songs.set(id, read);
  if (songs.size > KEPT) songs.delete(songs.keys().next().value as string);
  return read;
};

// ── Listening ──────────────────────────────────────────────────────────────

let tapReady: Promise<void> | null = null;

export type Ear = {
  /** Where the song is as it enters the graph, or null while not certain. */
  playing: () => number | null;
  /** Where the SPEAKER is in it, or null while not certain. */
  heard: () => number | null;
  stop: () => void;
};

const listen = (): Ear => {
  const ctx = audioEngine.getContext();
  let stopped = false;
  let tap: AudioWorkletNode | null = null;
  let tapped: AudioNode | null = null;
  let song: SongSound | null = null;
  let blocks: number[] = [];
  /** The frame the first of `blocks` started on. */
  let from = 0;
  let notBefore = 0;
  let messages = 0;
  let place: Place | null = null;
  /** One answer, waiting for another to agree. */
  let maybe: Place | null = null;
  let lost = 0;
  /** How far the song was from `currentTime` when last known: it adds up. */
  let drift = 0;
  /** Chromium: how far `currentTime` is ahead of the truth, and how sure. */
  let error: { s: number; asked: number } | null = null;

  const { rate: firstRate, keepPitch: firstKeep } = playerState();
  let rate = firstRate;
  let keepPitch = firstKeep;

  const at = ({ atS, ctxS }: Place, when: number) => atS + (when - ctxS) * rate;

  const forget = () => {
    blocks = [];
    place = null;
    maybe = null;
    lost = 0;
    notBefore = ctx.currentTime + SETTLE_S;
  };
  /** A new load or a seek. From the very top, Chromium is exact. */
  const moved = () => {
    forget();
    drift = 0;
    error =
      CHROMIUM && playerState().position === 0 ? { s: 0, asked: ASKED } : null;
  };

  /** Chromium slows a sound down, its pitch kept, late by more than this. */
  const exact = () => CHROMIUM && !(keepPitch && rate < 1);

  const found = (next: Place) => {
    place = next;
    if (!exact()) return;
    const head = playheadS();
    if (head === null) return;
    const s = head - at(next, ctx.currentTime) - ELEMENT_S * rate;
    const asked = (error?.asked ?? 0) + 1;
    error = { s: (error?.s ?? s) + (s - (error?.s ?? s)) / asked, asked };
  };

  const match = () => {
    const blockS = BLOCK / ctx.sampleRate;
    const head = playheadS();
    if (!song || head === null || blocks.length * blockS < ENOUGH_S) return;
    const ctxS = from / ctx.sampleRate;
    const said = head - (ctx.currentTime - ctxS) * rate;
    const full = blocks.length * blockS > WINDOW_S - 0.1;
    const { atS, fit, next } = placeIn(
      song,
      blocks,
      blockS,
      rate,
      place ? at(place, ctxS) : said + drift,
      place ? REACH_KNOWN_S : full ? REACH_WIDE_S : REACH_S,
    );
    const answer = { atS, ctxS };
    if (place) {
      lost = fit < LOST ? lost + 1 : 0;
      if (lost >= LOST_AFTER) forget();
      else if (fit > FITS) {
        found(answer);
        drift = atS - said;
      }
      return;
    }
    const sure = fit > FITS && fit - next > AHEAD;
    if (sure && maybe && Math.abs(at(maybe, ctxS) - atS) < AGREE_S)
      found(answer);
    maybe = sure ? answer : null;
  };

  const hear = ({
    data,
  }: MessageEvent<{ from: number; loudness: number[] }>) => {
    if (!playerState().playing) return;
    if (exact() && error && error.asked >= ASKED) return;
    if (data.from / ctx.sampleRate < notBefore) return;
    // Safari goes silent for a moment at every speed change, and a window with
    // a hole in it fits nowhere: it starts again after the hole.
    const hole = data.loudness.findLastIndex(power => power < SILENT);
    if (hole >= 0) blocks = [];
    if (!blocks.length) from = data.from + (hole + 1) * BLOCK;
    blocks.push(...data.loudness.slice(hole + 1));
    const over =
      blocks.length - Math.floor((WINDOW_S * ctx.sampleRate) / BLOCK);
    if (over > 0) {
      blocks.splice(0, over);
      from += over * BLOCK;
    }
    messages += 1;
    if (place || messages % SEARCH_EVERY === 0) match();
  };

  const unplug = () => {
    try {
      if (tap && tapped) tapped.disconnect(tap);
    } catch {
      // The last sound's graph is already gone.
    }
    tapped = null;
  };
  /** Onto whatever is playing: every load has an element of its own. */
  const plug = () => {
    const source = audioEngine.getSource();
    const { current } = playerState();
    if (stopped || !tap || source === tapped) return;
    unplug();
    song = null;
    if (!source || !current) return;
    tapped = source;
    source.connect(tap);
    void readSong(current).then(read => {
      if (tapped === source) song = read;
    });
  };

  tapReady ??= ctx.audioWorklet.addModule(tapUrl);
  void tapReady.then(
    () => {
      if (stopped) return;
      tap = new AudioWorkletNode(ctx, 'loudness-tap', { numberOfOutputs: 0 });
      tap.port.onmessage = hear;
      plug();
    },
    () => {
      // No worklet: no answer, and so no light, rather than a guess.
      tapReady = null;
    },
  );

  let before = playerState();
  // Already under way: a place nobody has checked.
  forget();
  const unsubscribe = subscribePlayer(() => {
    const now = playerState();
    if (now === before) return;
    if (now.loadNonce !== before.loadNonce) {
      moved();
      plug();
    } else if (now.seekNonce !== before.seekNonce) moved();
    else if (
      now.rate !== before.rate ||
      now.keepPitch !== before.keepPitch ||
      now.playing !== before.playing
    )
      forget();
    ({ rate, keepPitch } = now);
    before = now;
  });

  const playing = () => {
    if (!playerState().playing) return null;
    if (error && exact()) {
      const head = playheadS();
      return head === null ? null : head - error.s - ELEMENT_S * rate;
    }
    return place && at(place, ctx.currentTime);
  };

  return {
    playing,
    heard: () => {
      const entering = playing();
      if (entering === null) return null;
      const { bass, reverb } = playerState();
      const restS =
        (ctx.outputLatency ?? ctx.baseLatency ?? 0) +
        LIMITER_S * ((bass === 'off' ? 0 : 1) + (reverb === 'off' ? 0 : 1));
      return entering - restS * rate;
    },
    stop: () => {
      stopped = true;
      unsubscribe();
      unplug();
      if (tap) tap.port.onmessage = null;
    },
  };
};

let ear: Ear | null = null;

/** Listen while he mixes: `useAutoDjDirector` opens it and closes it. */
export const openEar = () => {
  ear?.stop();
  const mine = listen();
  ear = mine;
  return () => {
    mine.stop();
    if (ear === mine) ear = null;
  };
};

/** Where the speaker is in the sound, or null where that is not certain. */
export const heardPosition = (): number | null => ear?.heard() ?? null;

/** Where the sound entering the graph is, or null where that is not certain. */
export const playingPosition = (): number | null => ear?.playing() ?? null;
