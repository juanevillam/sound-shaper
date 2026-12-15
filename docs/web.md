# Sound Shaper on the web

**Decided 2026-11-04 (Juan).** The Play Store is paused for good, and Sound
Shaper gets a web version that does everything the iOS app does — library,
uploads, the player, Shape, DJ Juan, clips, trophies, settings and the account — at
`soundshaper.juanevillam.com`. **It is an installable PWA** (`public/manifest.webmanifest`
and `public/sw.js` paired with `web/src/offline.ts` `registerServiceWorker()`,
matching `book-highlighter` so both web products install cleanly as standalone
apps). The iOS app stays on the App Store. Book Highlighter lives in its own
standalone web repository (`juanevillam/book-highlighter` at
`bookhighlighter.juanevillam.com`).

## The rule: one product, two front ends, always at parity

The web app lives in THIS repo, in `web/`, so one change lands in both and one
version and one tag cover both. A second repo was turned down for exactly the
reason the portfolio's standards keep repeating: the twin that arrives second
drifts.

- `web/` is its own Vite + React + TypeScript app with its own `package.json`.
  It is NOT React Native Web (Juan: too heavy to make a browser imitate native
  controls). It draws the web's own controls, in juanevillam.com's language.
- It IMPORTS the app's platform-free modules straight from `src/` (path
  aliases in `web/vite.config.ts` and `web/tsconfig.json`), never a copy:
  the translations, `shapeDsp` and `eqResponse` (the Shape's numbers and
  curve), `gridOrder`, `clipQueue`, the Firestore collection shapes, the
  trophy config. A module that reaches into React Native, Expo or a native
  module stays the app's, and the web writes its own twin beside it.
- **The audio engine is shared too.** `src/lib/audioEngine.ts` is Web Audio
  already — `react-native-audio-api` copies the browser's API node for node
  (`createMediaElementSource`, biquads, a convolver). The web build aliases
  that package to `web/src/shims/audio-api.ts`, which hands back the
  browser's own classes, so the graph, its ramps and its headroom trim are
  the SAME code on both sides.
- A version bump is `package.json`'s `version`, read by both. A release
  tag covers the iOS build sent to review AND the web deploy of that commit.
- **A change on both platforms ships as ONE version, the same day** (Juan,
  2026-12-09): the push deploys the web, the iOS build goes to review, and
  the tag and one `App Store · Web` Release are made then.
- **A web-only change a visitor can see gets its own patch version** (Juan,
  2026-11-05): bump, tag, push and a `Web` Release the same day. The App
  Store simply skips that number. Docs- and tooling-only pushes take none.

## What differs, and is allowed to

- **Preserve Pitch.** The app runs its own phase vocoder (`patches/`); the
  browser stretches with its own `preservesPitch`. At rates other than 1× the
  two sound different. Closing it means Signalsmith Stretch compiled to WASM
  in an AudioWorklet — later, as its own step.
- **Background playback on iPhone.** Safari suspends Web Audio when the page
  leaves the screen; the Media Session API gives lock-screen controls but not
  a reliable background. On an iPhone the native app is the answer; the web
  is for desktops and for Android, which is how Sound Shaper reaches Android
  without the Play Store.
- **No widgets and no Live Activity.** Native surfaces. DJ Juan's pads vibrate
  where the browser can (Android's; Safari cannot).
- **The place in a song is measured, not read.** See AGENTS.md → "DJ Juan".
- **A speed change in Safari drops about 0.2 s of sound.** The browser's own,
  measured in WebKit 27.2; nothing here causes it or can hide it.
- **Offline & PWA shell.** The native iOS app mirrors MP3 files to the phone's
  disk. The web app installs as a standalone PWA (`manifest.webmanifest` +
  `sw.js`), caching the app shell, hashed JS/CSS chunks, icons, and Cloudinary
  cover artwork while leaving Cloudinary audio streams (`Range` / `audio`) and
  Firebase Auth/Firestore untouched (Firestore caches library metadata in
  IndexedDB via `persistentLocalCache`).

## Matching iOS: corners, type and controls

**Corners are Apple's continuous curve, never a plain arc**: write Apple's own
radius times the scale, always with the curve —
`border-radius: calc(1.625rem * var(--corner-scale)); corner-shape: var(--corner-curve);`.
The pair (1.44, `superellipse(1.64)`) was fitted to CoreGraphics' `.continuous`
path (within 0.6% of the radius); the `squircle` keyword at the same radius is
far too square. Browsers without `corner-shape` (Safari before 27.3) get the
plain arc at the plain radius. Circles, pills and corners under 8px stay round.
A one-row `.card` or a lone `.action-group` button stays a round capsule, as
iOS draws it.

**Controls are iOS 26's, measured on a real `Form` (iOS 27.2, 2026-12-15):**
row dividers are 1px in `separatorColor` and inset to the content on both
sides; the switch is 63 × 28 with a 37 × 24 capsule knob; a slider is a 6px
track with the same capsule, in a 61px row; a segmented control is a capsule
with a lighter selected pill and both labels in full ink. A grouped row is 52
high with its content 20 in, and cards stand 35 apart, or 58 with a header
between. A section header is 17/22 semibold in `--muted`; only a header that
carries its control's value (`.has-value`, Shape's Equalizer and Playback
Speed) stays 13 regular, as `shaper.tsx` draws it.
System colors are iOS 26's: blue `#0091FF` dark / `#0088FF` light, red
`#FF4245` / `#FF383C`. **Titles take no `letter-spacing`**: `system-ui` already draws SF's own
tracking in the browser (within 0.2% of UIKit's widths), so any extra makes the
web tighter than the app.

## Security in a public repo

The same model as the app: nothing secret is in the client.

- The Firebase web config is public by design. What protects the data is
  `firestore.rules` (owner-only, the path is the ownership) and App Check.
- **App Check on the web is reCAPTCHA Enterprise.** The media Worker already
  ENFORCES App Check for Sound Shaper (portfolio commit `2f64f32a`), and its
  calls are best-effort, so a web app without App Check would fail to delete
  media SILENTLY. Registering the web app's App Check comes before the first
  upload from the web.
- Uploads go to Cloudinary under `{root}/{uid}/` exactly as the app's do.

## Console setup

Done 2026-11-04, from Juan's browser:

1. Firebase web app "Sound Shaper Web" registered (no Firebase Hosting); its
   config is `web/src/firebaseConfig.ts`, committed — it is public.
2. Authentication → Authorized domains: `soundshaper.juanevillam.com`
   (`localhost` was already there).
3. App Check: the web app is registered with Fraud Defense (reCAPTCHA
   Enterprise) — key "Sound Shaper Web" in Google Cloud, bound to
   `soundshaper.juanevillam.com` only, TTL 1 hour. The reCAPTCHA Enterprise
   API is enabled; on Spark it has no billing account to charge.
4. App Check debug token "Mac localhost", generated in the console and kept
   in `web/.env.local` as `VITE_APPCHECK_DEBUG_TOKEN` (gitignored; restart
   `npm run dev` after editing it). Never commit it.
5. The web API key (Browser key created 2026-11-04) accepts only
   `https://soundshaper.juanevillam.com/*`, `http://localhost:5173/*` and
   `https://sound-shaper.firebaseapp.com/*` — the last is Firebase Auth's
   sign-in handler. A new origin (a preview URL, another port) must be added
   there or Firebase calls from it fail.

Production status:

- ✅ **Media Worker CORS DEPLOYED 2026-11-05** (`npm run deploy:sound-shaper`
  in portfolio `services/media-worker`; this repo's `media-worker/` copy is
  older). Preflights from `https://soundshaper.juanevillam.com` and
  `http://localhost:5173` answer 204 with their origin; any other origin
  405; a token-less POST still answers 401 `missing-token`, as before.
- **Sign in with Apple is NOT offered on the web** (Juan, 2026-11-05):
  Google only. It would need a Services ID and domain verification in
  Grostify's Apple Developer account, and it was declined rather than left
  pending. The cost: an account created with Apple on an iPhone (often a
  private-relay email) cannot sign in on the web; the same person signing in
  with Google there gets a separate, empty library. Firebase links neither.
  Google sign-in needs nothing extra.
- ✅ **Cloudflare Pages project `soundshaper` CREATED 2026-11-05** (via the
  API, git-connected to this repo, deploys every push to `main`, no preview
  deployments — the API key and reCAPTCHA would refuse their origins anyway).
  It builds from the REPO ROOT, not `web/`: the web app typechecks the
  shared `../src`, which needs the root's packages, so
  `npm ci --ignore-scripts && cd web && npm ci && npm run build`, output
  `web/dist`, `NODE_VERSION=22`, `SKIP_DEPENDENCY_INSTALL=1` (the command
  installs; Pages' own install would run the root's postinstall and husky).
  About 20 s. First build green; `soundshaper.pages.dev` serves it, but sign-in
  only works on the custom domain (API key and reCAPTCHA are bound to it).
- ✅ **Custom domain `soundshaper.juanevillam.com` LIVE** (proxied CNAME
  `soundshaper` → `soundshaper.pages.dev`, certificate active).
- Cloudinary needs nothing: uploads are signed by the Worker and delivery is
  open to any origin.

## Build milestones (all complete)

1. Scaffold `web/` with the shared imports and the audio shim, proven by
   playing a file through the shared engine. Done 2026-11-04.
2. Firebase web: sign in (Google), read the library, App Check. Built
   2026-11-04 (Welcome, Google popup, live library, tap to play).
3. Library grid and the player (mini and expanded), streaming from Cloudinary.
   Built 2026-11-04: on a desk three columns (now playing, grid, Shape), the
   site's full-screen Songs player as the whole window; on a phone the app's
   grid, mini player, full-screen player and Shape sheet. Signing out stops
   the sound and forgets the shape (`resetPlayer`).
4. Shape: the app's inspector (Style, speed and pitch, Equalizer, Echo, Reverb,
   Bass Boost, 8D Audio, Next Room) and DJ Juan's own sheet over it. Rebuilt
   to match iOS 2026-12-15.
5. Clips, uploads, and Edit Sound (tags, artwork): list, play to the end and
   park, Repeat (all four modes, via the app's `clipQueue`), delete, and the
   app's clip editor (zoomed waveform under a fixed playhead, ruler, overview
   with the selection frame, timecode, ±15 and a play-once preview) for new
   and existing clips.
6. Trophies, Settings, Manage Account, delete account.
7. Installable PWA & Media Session parity (`web/src/offline.ts`, `web/public/sw.js`,
   `web/public/manifest.webmanifest`, `web/src/player.ts`): registers `/sw.js`
   in production to cache the app shell, icons, and Cloudinary cover artwork
   without intercepting audio streams, and publishes full `navigator.mediaSession`
   metadata, artwork, playback state, position state, and remote action handlers
   (`play`, `pause`, `previoustrack`, `nexttrack`, `seekto`). `npm run brand-art`
   writes `web/public/` (`favicon.svg`, `apple-touch-icon.png`, `icon-192.png`,
   and `icon-512.png`).
8. Deployed to `soundshaper.juanevillam.com` (2026-11-05), with the website's
   "Powered by Sound Shaper" mini player synced to this repo's engine and Auto
   DJ planner.
