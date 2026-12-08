#!/usr/bin/env node
/**
 * LOCAL FIREBASE WITH TWO TEST PEOPLE — check the app without a real account.
 *
 *   node scripts/emulator.mjs
 *
 * Starts the Auth and Firestore emulators (`firebase-tools`, which needs
 * Java), serves a few generated test sounds over HTTP, and seeds:
 *
 *   platinum — four sounds and every trophy, so Playback Speed is 0.5–1.5×.
 *   almost   — the same sounds and every trophy but First Shape: shaping a
 *              sound earns it, the platinum follows, and its reward toast
 *              says the slider just widened.
 *
 * Then point a DEBUG build at it and press "Continue with Google", which signs
 * in as that person from a fake token — no Google, no password:
 *
 *   iOS:  EXPO_PUBLIC_FIREBASE_EMULATOR=platinum npx expo start --dev-client --clear
 *   web:  VITE_FIREBASE_EMULATOR=platinum in web/.env.local, then the dev server
 *
 * Everything lives in memory and is re-seeded on every start; nothing here
 * can reach the real project — the emulators answer for `sound-shaper`
 * locally, and both switches are dev-build-only (`services/firebase/emulator`,
 * `web/src/emulator.ts`). Uploading a NEW sound does not work in this mode:
 * the media Worker verifies real ID tokens.
 *
 * Ctrl-C stops everything.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = 'sound-shaper';
const AUTH = 'http://127.0.0.1:9099';
const FIRESTORE = 'http://127.0.0.1:8080';
const AUDIO_PORT = 9300;
const AUDIO_DIR = join(ROOT, '.emulator', 'audio');

// Four distinct test sounds, made once with ffmpeg: a chord and a pulse each,
// so a speed change is audible on both pitch and tempo.
const SOUNDS = [
  { id: 'test-a', name: 'Test Tone A', artist: 'Emulator', hz: 220, bpm: 90 },
  { id: 'test-b', name: 'Test Tone B', artist: 'Emulator', hz: 277, bpm: 100 },
  { id: 'test-c', name: 'Test Tone C', artist: 'Emulator', hz: 330, bpm: 110 },
  { id: 'test-d', name: 'Test Tone D', artist: 'Emulator', hz: 392, bpm: 120 },
];
const DURATION_S = 60;

const PEOPLE = {
  platinum: { uid: 'test-platinum', name: 'Test Platinum', skip: [] },
  almost: {
    uid: 'test-almost',
    name: 'Test Almost',
    skip: ['first-shape', 'platinum'],
  },
};
const TROPHIES = [
  'first-sound',
  'first-shape',
  'first-clip',
  'library',
  'listening',
  'saved-clips',
  'platinum',
];

const makeAudio = () => {
  mkdirSync(AUDIO_DIR, { recursive: true });
  for (const sound of SOUNDS) {
    const file = join(AUDIO_DIR, `${sound.id}.mp3`);
    if (existsSync(file)) continue;
    const beat = 60 / sound.bpm;
    const result = spawnSync(
      'ffmpeg',
      [
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        `aevalsrc='0.25*sin(2*PI*${sound.hz}*t)+0.15*sin(2*PI*${sound.hz * 1.25}*t)+0.12*sin(2*PI*${sound.hz * 1.5}*t)*lt(mod(t,${beat}),${beat / 4})':s=44100:d=${DURATION_S}`,
        '-ac',
        '2',
        '-b:a',
        '128k',
        file,
      ],
      { stdio: 'inherit' },
    );
    if (result.status !== 0) throw new Error(`ffmpeg failed for ${sound.id}`);
  }
};

// Range requests included: both the web's <audio> and the app's decoder seek.
const serveAudio = () =>
  createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Range');
    res.setHeader(
      'Access-Control-Expose-Headers',
      'Content-Length, Content-Range',
    );
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    const name = decodeURIComponent((req.url ?? '').split('?')[0]).slice(1);
    const file = join(AUDIO_DIR, name);
    if (!/^[\w-]+\.mp3$/.test(name) || !existsSync(file))
      return res.writeHead(404).end();
    const size = statSync(file).size;
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Accept-Ranges', 'bytes');
    if (!range) {
      res.writeHead(200, { 'Content-Length': size });
      return createReadStream(file).pipe(res);
    }
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Number(range[2]) : size - 1;
    res.writeHead(206, {
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${size}`,
    });
    createReadStream(file, { start, end }).pipe(res);
  }).listen(AUDIO_PORT);

const waitFor = async url => {
  for (let i = 0; i < 120; i++) {
    try {
      await fetch(url);
      return;
    } catch {
      await new Promise(r => setTimeout(r, 1000));
    }
  }
  throw new Error(`timed out waiting for ${url}`);
};

const call = async (url, method, body) => {
  const response = await fetch(url, {
    method,
    headers: {
      // The emulators' admin bypass: rules do not apply to `owner`.
      Authorization: 'Bearer owner',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw new Error(
      `${method} ${url}: ${response.status} ${await response.text()}`,
    );
};

const value = v => {
  if (v === null) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'number')
    return Number.isInteger(v)
      ? { integerValue: String(v) }
      : { doubleValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  return { stringValue: String(v) };
};
const fields = data =>
  Object.fromEntries(Object.entries(data).map(([k, v]) => [k, value(v)]));
const put = (path, data) =>
  call(
    `${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`,
    'PATCH',
    { fields: fields(data) },
  );

const seed = async () => {
  await call(
    `${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:batchCreate`,
    'POST',
    {
      users: Object.entries(PEOPLE).map(([key, person]) => ({
        localId: person.uid,
        email: `${key}@sound-shaper.test`,
        emailVerified: true,
        displayName: person.name,
        providerUserInfo: [
          {
            providerId: 'google.com',
            rawId: `google-${key}`,
            email: `${key}@sound-shaper.test`,
            displayName: person.name,
          },
        ],
      })),
    },
  );

  const now = Date.now();
  for (const person of Object.values(PEOPLE)) {
    const base = `users/${person.uid}`;
    await put(base, {
      displayName: person.name,
      photoURL: null,
      createdAt: new Date(now),
      updatedAt: new Date(now),
      // Past the Listener and Splicer thresholds, matching their trophies.
      listenedSeconds: 130 * 60,
      clipsSaved: 10,
    });
    for (const [index, sound] of SOUNDS.entries())
      await put(`${base}/songs/${sound.id}`, {
        name: sound.name,
        artist: sound.artist,
        album: '',
        artUrl: '',
        artPublicId: '',
        audioUrl: `http://localhost:${AUDIO_PORT}/${sound.id}.mp3`,
        audioPublicId: '',
        durationMs: DURATION_S * 1000,
        position: index + 1,
        releaseYear: null,
        createdAt: new Date(now - index * 60_000),
        updatedAt: new Date(now - index * 60_000),
      });
    for (const trophy of TROPHIES)
      if (!person.skip.includes(trophy))
        await put(`${base}/trophies/${trophy}`, { achievedAt: new Date(now) });
  }
};

makeAudio();
const audioServer = serveAudio();
const emulators = spawn(
  'firebase',
  ['emulators:start', '--only', 'auth,firestore', '--project', PROJECT],
  { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] },
);
emulators.stdout.on('data', chunk => process.stdout.write(chunk));
const stop = () => {
  audioServer.close();
  emulators.kill('SIGINT');
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
emulators.on('exit', code => {
  audioServer.close();
  process.exit(code ?? 0);
});

await waitFor(`${AUTH}/`);
await waitFor(`${FIRESTORE}/`);
await seed();
console.log(
  `\nSeeded: platinum (every trophy) and almost (all but First Shape), ` +
    `${SOUNDS.length} sounds each, audio on :${AUDIO_PORT}. Ready.\n`,
);
