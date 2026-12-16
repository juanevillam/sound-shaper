#!/usr/bin/env node
/**
 * LOCAL FIREBASE WITH TWO TEST PEOPLE — check the app without a real account.
 *
 *   node scripts/emulator.mjs
 *
 *   node scripts/emulator.mjs ~/some/folder   (or EMULATOR_MUSIC_DIR=…)
 *
 * Starts the Auth and Firestore emulators (`firebase-tools`, which needs
 * Java) and serves a library over HTTP: every `.mp3` in `~/Downloads/Music`
 * (or the folder given), with the title, artist, duration and cover art read
 * from each file's own tags — the same things an upload reads. With no such
 * folder it falls back to four generated test tones. It then seeds:
 *
 *   platinum — that library and every trophy, so Playback Speed is 0.5–1.5×.
 *   almost   — the same library and every trophy but First Shape: shaping a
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
import { createHash } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = 'sound-shaper';
const AUTH = 'http://127.0.0.1:9099';
const FIRESTORE = 'http://127.0.0.1:8080';
const AUDIO_PORT = 9300;
const MEDIA_DIR = join(ROOT, '.emulator', 'media');
const MUSIC_DIR =
  process.argv[2] ??
  process.env.EMULATOR_MUSIC_DIR ??
  join(homedir(), 'Downloads', 'Music');

// Four distinct test sounds, made with ffmpeg when there is no music folder:
// a chord and a pulse each, so a speed change is audible on pitch and tempo.
const TONES = [
  { name: 'Test Tone A', hz: 220, bpm: 90 },
  { name: 'Test Tone B', hz: 277, bpm: 100 },
  { name: 'Test Tone C', hz: 330, bpm: 110 },
  { name: 'Test Tone D', hz: 392, bpm: 120 },
];
const TONE_S = 60;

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

const run = (command, args) => {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.status !== 0)
    throw new Error(`${command} failed: ${result.stderr || result.error}`);
  return result.stdout;
};

/**
 * One entry per sound: `files` maps the served name (a plain id, so the URL
 * never carries a title's spaces or accents) to the file on disk.
 *
 * THE ID IS THE FILE'S OWN, NOT ITS PLACE IN THE FOLDER. It was `sound-05`, and
 * a song added in the middle gave every one after it the next one's number:
 * the covers kept here, and whatever a browser or a phone had kept by id, then
 * belonged to another song.
 */
const idOf = (folder, fileName) => {
  const { size } = statSync(join(folder, fileName));
  const hash = createHash('sha1').update(`${fileName}:${size}`).digest('hex');
  return `sound-${hash.slice(0, 12)}`;
};

const files = new Map();

const fromFolder = folder =>
  readdirSync(folder)
    .filter(name => name.toLowerCase().endsWith('.mp3'))
    .sort((a, b) => a.localeCompare(b))
    .map(fileName => {
      const id = idOf(folder, fileName);
      const path = join(folder, fileName);
      const probe = JSON.parse(
        run('ffprobe', [
          '-v',
          'error',
          '-show_entries',
          'format=duration:format_tags=title,artist:stream=codec_type',
          '-of',
          'json',
          path,
        ]),
      );
      const tags = probe.format?.tags ?? {};
      files.set(`${id}.mp3`, path);
      let art = false;
      if (probe.streams?.some(stream => stream.codec_type === 'video')) {
        const cover = join(MEDIA_DIR, `${id}.jpg`);
        if (!existsSync(cover))
          run('ffmpeg', [
            '-loglevel',
            'error',
            '-y',
            '-i',
            path,
            '-an',
            '-frames:v',
            '1',
            cover,
          ]);
        files.set(`${id}.jpg`, cover);
        art = true;
      }
      return {
        id,
        name: tags.title || fileName.replace(/\.mp3$/i, ''),
        artist: tags.artist || '',
        durationMs: Math.round(Number(probe.format?.duration ?? 0) * 1000),
        art,
      };
    });

const tones = () =>
  TONES.map((tone, index) => {
    const id = `tone-${index + 1}`;
    const file = join(MEDIA_DIR, `${id}.mp3`);
    if (!existsSync(file)) {
      const beat = 60 / tone.bpm;
      run('ffmpeg', [
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        `aevalsrc='0.25*sin(2*PI*${tone.hz}*t)+0.15*sin(2*PI*${tone.hz * 1.25}*t)+0.12*sin(2*PI*${tone.hz * 1.5}*t)*lt(mod(t,${beat}),${beat / 4})':s=44100:d=${TONE_S}`,
        '-ac',
        '2',
        '-b:a',
        '128k',
        file,
      ]);
    }
    files.set(`${id}.mp3`, file);
    return {
      id,
      name: tone.name,
      artist: 'Emulator',
      durationMs: TONE_S * 1000,
      art: false,
    };
  });

mkdirSync(MEDIA_DIR, { recursive: true });
const SOUNDS = existsSync(MUSIC_DIR) ? fromFolder(MUSIC_DIR) : tones();
if (SOUNDS.length === 0) throw new Error(`no .mp3 files in ${MUSIC_DIR}`);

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
    const file = files.get((req.url ?? '').split('?')[0].slice(1));
    if (!file) return res.writeHead(404).end();
    const size = statSync(file).size;
    const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
    res.setHeader(
      'Content-Type',
      file.endsWith('.mp3') ? 'audio/mpeg' : 'image/jpeg',
    );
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
        artUrl: sound.art
          ? `http://localhost:${AUDIO_PORT}/${sound.id}.jpg`
          : '',
        artPublicId: '',
        audioUrl: `http://localhost:${AUDIO_PORT}/${sound.id}.mp3`,
        audioPublicId: '',
        durationMs: sound.durationMs,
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
    `${SOUNDS.length} sounds each from ${existsSync(MUSIC_DIR) ? MUSIC_DIR : 'generated tones'}, ` +
    `served on :${AUDIO_PORT}. Ready.\n`,
);
