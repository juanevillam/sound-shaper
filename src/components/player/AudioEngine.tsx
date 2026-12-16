import { useCallback, useEffect, useRef } from 'react';

import {
  Audio,
  AudioManager,
  useAudioTagContext,
  type AudioTagHandle,
} from 'react-native-audio-api';

import { audioEngine } from '@/lib/audioEngine';
import { prioritizeMirror } from '@/lib/offlineAudio';
import { bankSoundDuration } from '@/services/firebase/sounds';
import { useAutoDjStore } from '@/store/autoDj';
import { useOfflineStore } from '@/store/offline';
import { usePlayerStore } from '@/store/player';

// ---------------------------------------------------------------------------
// The playback engine. Mounts ONE streaming <Audio> element (keyed by sound so
// each track loads fresh) and routes it through the shaping graph on load.
// Transport state flows back into the player store; all control goes the other
// way through the store's actions. Rate/pitch ride the declarative props (the
// <Audio> applies them live).
// ---------------------------------------------------------------------------

// Bridges the <Audio> element's live state into the store. Must be a CHILD of
// <Audio> — it reads the element's context.
function AudioStateBridge() {
  const { currentTime, duration, playbackState } = useAudioTagContext();

  useEffect(() => {
    usePlayerStore.getState().setDuration(duration);
    /**
     * BANK IT — a sound's duration never changes, so the first engine report
     * writes it onto the document (`Sound.durationMs`) and every later load
     * seeds the scrubber from there instead of flashing `-:--`. The 1s
     * tolerance keeps a once-banked value from being re-written over
     * container-metadata jitter; a genuinely wrong banked value (a replaced
     * upload) still corrects itself on the next play.
     */
    const current = usePlayerStore.getState().current;
    if (
      duration > 0 &&
      current &&
      Math.abs((current.durationMs ?? 0) / 1000 - duration) > 1
    )
      void bankSoundDuration(current.id, Math.round(duration * 1000));
  }, [duration]);

  useEffect(() => {
    usePlayerStore.getState().onPosition(currentTime);
  }, [currentTime]);

  useEffect(() => {
    // 'idle' is transient (loading / ended) — ignore it so it can't clobber the
    // store's play intent before onLoad gets to start playback. Only the real
    // playing↔paused transitions sync back.
    if (playbackState === 'idle') return;
    usePlayerStore.getState().setPlaying(playbackState === 'playing');
  }, [playbackState]);

  return null;
}

/**
 * WHERE THIS LOAD'S AUDIO COMES FROM — the phone if the mirror has it, the
 * network otherwise. `useOfflineMirror` keeps the map; this only reads it.
 *
 * PINNED PER LOAD, and that is the whole subtlety. The mirror finishes a
 * download whenever it finishes, and swapping `source` under a playing element
 * re-mounts it — so a sound that started streaming would restart from 0:00 the
 * moment its own file landed. The uri is therefore resolved once per
 * `id#loadNonce`, i.e. exactly when the element is being rebuilt anyway, and
 * the local copy is picked up by the NEXT load.
 */
const usePinnedSource = (
  soundId: string | undefined,
  remoteUrl: string | undefined,
  loadNonce: number,
): string => {
  const local = useOfflineStore(s => (soundId ? s.local[soundId] : undefined));
  const pinned = useRef<{ key: string; uri: string } | null>(null);

  if (!soundId || !remoteUrl) return '';

  const key = `${soundId}#${loadNonce}`;
  if (pinned.current?.key !== key) {
    pinned.current = { key, uri: local ?? remoteUrl };
  }

  return pinned.current.uri;
};

/**
 * WHAT IS PLAYING IS WHAT IS HEARD — the audio session's events, answered.
 *
 * The `<Audio>` element's play state is plain JS: only our own `play()` and
 * `pause()` move it. So when a call, Siri or another app took the audio, the
 * store went on saying "playing" over silence — the in-app glyph lied, the
 * Lock Screen kept counting, and its play button did nothing because the
 * store thought it was already playing (2026-12-14).
 *
 * - BEGAN: pause for real (`audioEngine.interrupted`) and remember whether
 *   we were playing.
 * - ENDED: resume only if we were, and only if the system says we may
 *   (`shouldResume`). `activelyReclaimSession` adds an ENDED when another
 *   app's audio goes quiet, which is the only signal there is when that app
 *   never tells the system it has finished.
 * - THE HEADPHONES CAME OUT: pause, as every iOS player does, so a song
 *   meant for your ears never plays out of the speaker.
 *
 * Observing interruptions also stops the library restarting the engine by
 * itself on ENDED, which it did whether or not anything should play.
 */
function useAudioSessionEvents() {
  useEffect(() => {
    let resumeOnEnd = false;
    AudioManager.observeAudioInterruptions(true);
    AudioManager.activelyReclaimSession(true);
    audioEngine.onWakeFailed(() => usePlayerStore.getState().setPlaying(false));

    const interruption = AudioManager.addSystemEventListener(
      'interruption',
      event => {
        const store = usePlayerStore.getState();
        if (event.type === 'began') {
          if (store.playing) resumeOnEnd = true;
          audioEngine.interrupted();
          store.setPlaying(false);
          return;
        }
        const resume = resumeOnEnd && event.shouldResume;
        resumeOnEnd = false;
        if (resume && store.current && !store.playing) store.toggle();
      },
    );
    // A play in the middle of it is the person's own answer.
    const pressed = usePlayerStore.subscribe((now, before) => {
      if (now.playing && !before.playing) resumeOnEnd = false;
    });
    const route = AudioManager.addSystemEventListener('routeChange', event => {
      if (event.reason !== 'OldDeviceUnavailable') return;
      resumeOnEnd = false;
      // At once: a fade-out would be heard by the whole room.
      audioEngine.pause();
      usePlayerStore.getState().setPlaying(false);
    });

    return () => {
      interruption.remove();
      pressed();
      route.remove();
      audioEngine.onWakeFailed(null);
      AudioManager.activelyReclaimSession(false);
      AudioManager.observeAudioInterruptions(false);
    };
  }, []);
}

export function AudioEngine() {
  useAudioSessionEvents();
  const current = usePlayerStore(s => s.current);
  const loadNonce = usePlayerStore(s => s.loadNonce);
  const rate = usePlayerStore(s => s.rate);
  const keepPitch = usePlayerStore(s => s.keepPitch);
  const djOn = useAutoDjStore(s => s.on);
  const ref = useRef<AudioTagHandle>(null);
  const sourceUri = usePinnedSource(current?.id, current?.audioUrl, loadNonce);

  // A STREAMED LOAD JUMPS THE MIRROR'S LINE: its bytes are crossing the
  // network anyway, and its download would otherwise compete with this very
  // stream whenever grid order reached it.
  useEffect(() => {
    if (current && sourceUri && sourceUri === current.audioUrl) {
      prioritizeMirror(current.id);
    }
  }, [current, sourceUri]);

  const loadKey = current ? `${current.id}#${loadNonce}` : '';
  /**
   * THE ELEMENT THAT IS PLAYING, NOT ONE ON ITS WAY OUT. An element rebuilds
   * its source the moment it ends, and says it has loaded before the next
   * song's has replaced it: the song that was over started again under the new.
   */
  const isCurrent = useCallback(() => {
    const now = usePlayerStore.getState();
    return `${now.current?.id}#${now.loadNonce}` === loadKey;
  }, [loadKey]);

  const onLoad = useCallback(() => {
    const tag = ref.current;
    if (!tag || !isCurrent()) return;

    // Wire the freshly-loaded stream through the EQ graph, then play only if
    // the store wants playback (a track reloaded at the end of the queue is
    // parked paused, ready to replay).
    audioEngine.registerHandle(tag);
    audioEngine.buildGraph(tag);
    void audioEngine.activateSession();
    // A repeat that crossed to this sound seeks to its clip here, before the
    // play below — see the store's `onLoaded`.
    usePlayerStore.getState().onLoaded();
    // Through the engine, not the tag: the context may be asleep after a
    // pause, and a play on a sleeping context is silent — see `sleepContext`.
    // A sound parked paused lets the context sleep, as any pause does.
    if (usePlayerStore.getState().playing) audioEngine.play();
    else audioEngine.pause();
  }, [isCurrent]);

  const onEnded = useCallback(() => {
    usePlayerStore.getState().onEnded();
  }, []);

  /**
   * IT WOULD NOT LOAD (no network, a file that is gone): stop saying it plays.
   * The next press of play loads it again.
   */
  const failed = useRef('');
  const onError = useCallback(() => {
    if (!isCurrent()) return;
    failed.current = loadKey;
    audioEngine.pause();
    usePlayerStore.getState().setPlaying(false);
  }, [isCurrent, loadKey]);
  useEffect(
    () =>
      usePlayerStore.subscribe((now, before) => {
        if (!failed.current || !now.playing || before.playing) return;
        const again = failed.current === `${now.current?.id}#${now.loadNonce}`;
        failed.current = '';
        if (again) now.reload();
      }),
    [],
  );

  if (!current) return null;

  return (
    <Audio
      key={loadKey}
      ref={ref}
      source={{ uri: sourceUri }}
      context={audioEngine.getContext()}
      preload="auto"
      // AUTO DJ PLAYS THROUGH THE STRETCHER FROM THE FIRST QUANTUM. Any rate
      // other than exactly 1 engages it (the patched `AudioFileSourceNode`),
      // and once engaged it stays for the load, so the DJ's speed and pitch
      // moves never switch paths mid-song — each switch used to skip audio.
      // 1.0001 is a 0.36 s drift per hour, under any ear.
      playbackRate={djOn && rate === 1 ? 1.0001 : rate}
      preservesPitch={keepPitch}
      onLoad={onLoad}
      onEnded={onEnded}
      onError={onError}
    >
      <AudioStateBridge />
    </Audio>
  );
}
