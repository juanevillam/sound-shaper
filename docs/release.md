# Release — what the first submission needs

> **iOS AND THE WEB ONLY since 2026-11-04 — there is no Android.** Every
> Android passage in this file is history, never a task. See `AGENTS.md`.

Sound Shaper ships first on iOS, then Android, published under Grostify LLC's
Apple Developer membership (team `PHLR7X3FGN`).

| gate | what                                                                 | state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | privacy policy, support and account-deletion pages                   | ✅ 2026-10-17 — live at juanevillam.com (site v1.0.0), all three languages                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2a   | Sign in with Apple                                                   | ✅ 2026-10-16, verified on device                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2b   | media deleted with its sound, its cover and its account (the Worker) | ✅ 2026-09-12, E2E                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2d   | trophy totals server-side (`increment`, boundaries, one-time adopt)  | ✅ 2026-10-16, verified in Firestore                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 2e   | iOS submit profile in `eas.json`                                     | ✅ `ascAppId` 6823850995 + `appleTeamId` PHLR7X3FGN                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 2f   | the SDK 57 drift survives a Release build                            | ✅ EAS production `.ipa` (build 2): zero unresolved imports                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2g   | the intermittent SIGSEGV                                             | ✅ root cause found and fixed (`NowPlayingBridge`'s publish queue)                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 2h   | account deletion end to end, Apple and Google providers              | ✅ Apple 2026-10-16; Google 2026-10-17 (Release build, see below)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2i   | console hardening before the repo is public                          | ✅ 2026-10-17 for iOS; the Android key waits for the first Android build                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 3    | the engineering quality audit                                        | ✅ 2026-10-17 — all five audits, fixes landed (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 4    | submit                                                               | ✅ 1.0.0 live 2026-10-30; ✅ 1.0.1 (build 6, tag `v1.0.1`) live 2026-11-02; ✅ 1.1.0 approved 2026-11-06; ✅ 1.1.2 (build 8, tag `v1.1.2`) approved 2026-11-07; ✅ 1.1.3 (build 9, tag `v1.1.3`) approved 2026-11-10; ✅ 1.1.4 (tag `v1.1.4`, web live 2026-11-14); ✅ 1.1.5 (tag `v1.1.5`, web live 2026-11-16; iOS ready for next build); ✅ 1.1.6 (build 17, Release `v1.1.6` made 2026-12-09); ✅ 1.1.7 (build 26, tag `v1.1.7`, web live 2026-12-09, one `App Store · Web` Release); 1.2.0 (2026-12-16, see below) |

**1.0.0 is LIVE on the App Store (approved and released 2026-10-30):**
https://apps.apple.com/app/id6823850995. **1.0.1 is LIVE too (approved 2026-11-01, on the store 2026-11-02, GitHub
Release `v1.0.1`); it went to EAS on 2026-10-30**
(build 6, tag `v1.0.1`, `eas build --auto-submit`): App Check, Analytics and
signed uploads with per-person caps. The first build attempt was refused by
Apple until Grostify's Account Holder accepted the updated Program License
Agreement — an expired PLA blocks every signing call, so check it first when
EAS reports an Apple 403. Its checklist — App Privacy changes included — is
the "1.0.1" section below.

## 1.2.0 — Styles, effects and the new DJ Juan (2026-12-16)

**Nothing waits for App Store review any more** (Juan, 2026-12-16): the push
(the web deploys), the tag and the one `App Store · Web` GitHub Release are all
made the day the iOS build goes to App Store Connect, whether or not Apple has
approved it. A rejection moves the tag and edits the Release, as before.

What `1.2.0` brings: Styles (Slowed, Ultra Slowed, Sped Up, three intensities,
fitted to the song's tempo), Reverb, Bass Boost and 8D Audio that stack, DJ
Juan remade as 70 sets on a grid of pads with a light show, 0.5×–1.5× for
everyone, one Shape screen with each effect drawn live, and the accessibility
and engine fixes of the pre-release audits.

In App Store Connect, beside the build: the texts of both languages and the
review notes from [`store-listing.md`](store-listing.md), and the pictures in
`store/screenshots/` (five a language) and `store/creative/` (header and search
results, both languages). **App Privacy does not change**: no new data is
collected.

The build is **28**. Build 27 is not to be sent: in it, a Shuffle over DÁKITI
always landed DJ Juan on set 033, which was only ever meant for a recording.

Not tested anywhere but by ear on an iPhone, so listen there: a phone call or
Siri interrupting a song, unplugging headphones, and the new effects stacked.

## 1.1.7 — live on the web (2026-12-09)

**Live on the web on 2026-12-09 (tag `v1.1.7`, one GitHub Release `v1.1.7`, `App Store · Web`); iOS build 26 (iOS 27.2 SDK) goes to App Store Connect through Transporter, after build 24 (iOS 26.5 SDK) was replaced.**

What `1.1.7` brings: earning the platinum widens Playback Speed to 0.5×–1.5× on iOS and the web, announced once by a toast after the platinum's banner, and Home's first-load skeleton no longer draws under the large title when the app reopens signed in after a reinstall.

## 1.1.5 — live on the web (2026-11-16)

**Live on the web on 2026-11-16 (tag `v1.1.5`, GitHub Release `v1.1.5`); iOS ready for next store submission.**

What `1.1.5` brings: refined DJ Juan choreography (`This Sound` and `All Sounds` with `DJ_TARGET_DB = -9.5 dB` loudness leveling, sustained slowed passages below `0.95×` without pitch-lock, and smoother Shape sheet focus holds), installable PWA support (`manifest.webmanifest` + `sw.js`) and full `navigator.mediaSession` lock-screen / keyboard transport on the web, and shared UI primitive synchronization (`check:web-ui`).

## 1.1.4 — live on the web (2026-11-14)

**Live on the web on 2026-11-14 (tag `v1.1.4`, GitHub Release `v1.1.4`); iOS pending next store submission.**

What `1.1.4` brings on the web: standardized global modal sheets (`Settings`, `Trophies`, `New Sound`, `Edit Sound`), the `Clips` management sheet with trim waveform and drag reorder, library drag-to-reorder and hold-to-edit parity with iOS, refined desktop stage proportions, iOS-matched action sheet and confirmation dialog styling, and stricter row label priority (`layoutPriority(1)` on iOS / `68%` value cap on web) so row titles never truncate before values.

## 1.1.3 — approved (2026-11-10)

**Approved by App Store review on 2026-11-10 (build 9, tag `v1.1.3`, also live on the web); GitHub Release `v1.1.3`.**

What `1.1.3` brings: Auto DJ renamed to DJ Juan with a three-mode picker (`Off`, `This Sound`, `All Sounds`) to remix either the playing sound continuously from start to finish or the entire library as a set, smooth automatic scrolling of the Shape sheet (`scrollSheetSection`) following whichever control DJ Juan moves on the beat, and refined mix ordering and transition timing.

## 1.1.2 — approved (2026-11-07)

**Approved by App Store review on 2026-11-07 (build 8, tag `v1.1.2`, also live on the web); GitHub Release `v1.1.2`.**

The App Store skipped `1.1.1` (web-only, 2026-11-05). What `1.1.2` brings: Auto DJ transitions and sound effects free up audio nodes immediately during long sessions, reliable local storage pruning while analyzing songs for Auto DJ, VoiceOver improvements across alerts and error screens, and a faster web sign-in load with improved contrast and keyboard focus.

## 1.1.0 — approved (2026-11-06)

**Approved by App Store review on 2026-11-06; GitHub Release `v1.1.0`.**

Tag `v1.1.0` sits on the version-bump commit; build and submit THAT commit
(`eas build --platform ios --profile production --auto-submit`). What it
brings over 1.0.1: Auto DJ (sections, matched loudness, filter and echo
transitions), the cover's colours flowing behind the expanded player, and
speed or Preserve Pitch changes that no longer drop audio. No new data is
collected, so App Privacy does not change. Release notes via `/store-notes`.
**Store screenshots are refreshed AFTER this release**, not as part of it
(Juan, 2026-11-04). If the build needs a fix, move the tag to the commit
actually sent to review.

## 1.0.1 — what to do, in order (steps 1–5 done 2026-10-30; 6–8 done 2026-11-03)

Juan's call (2026-10-18): 1.0.0 ships as reviewed; 1.0.1 is the next version
and is already on `main`.

**Release 1.0.0 the moment it is approved — do NOT hold it for 1.0.1** (Juan,
2026-10-19). Holding an approved 1.0.0 and shipping 1.0.1 as the first public
version would let enforcement start on day one, and it was considered and
declined: being in the store fast is worth the short window. What covers that
window: owner-only `firestore.rules`, sign-in limited to Apple and Google, the
unsigned preset restricted to `mp3,jpg,jpeg,png,heic,webp`, and Spark having
no card on file (abuse can exhaust a day's quota, never bill). Keep the window
short: submit 1.0.1 the same day 1.0.0 goes live. **Never enforce App Check or
delete the preset while 1.0.0 is in review or is what people run** — 1.0.0 has
no App Check, so either change breaks it (and a reviewer would reject it). The why and the numbers are in
[`telemetry-and-abuse.md`](telemetry-and-abuse.md).

**Before submitting 1.0.1**

1. `expo.version` → `1.0.1` in `app.json`; EAS `production` build;
   `eas submit`; tag `v1.0.1` on that commit.
2. **App Store Connect → App Privacy** (the table in
   [`store-listing.md`](store-listing.md) is the source):
   - Usage Data → Product Interaction: add the purpose **Analytics** (it stays
     linked to the user, because the trophy totals are).
   - Identifiers → Device ID: add the purpose **Analytics** (stays not
     linked).
   - "Used for tracking": still **No** everywhere.
3. **Privacy policy**: already updated in the website repo (`64ede6f`) — make
   sure it is DEPLOYED (pushed) before 1.0.1 goes to review, since review
   reads the live page.
4. Store listing text: nothing changes; release notes via `/store-notes`.
5. Review notes: nothing new — App Check and Analytics need no reviewer
   action, and there is no ATT prompt to explain.

**After 1.0.1 is what people run** (App Check console shows ~100% verified
requests) — **done 2026-11-03**, Juan's call to not wait longer: Firestore
showed 21/21 verified, 0 outdated, 0 unknown origin over the past 7 days. A
1.0.0 install that has not updated can no longer read Firestore or upload;
updating fixes it. Android is not registered in App Check, so an Android
build cannot reach Firestore until it is (Play Integrity) — register it
before Android's first release.

6. Firebase console → App Check → Cloud Firestore → **Enforce**.
7. `services/media-worker/wrangler.jsonc`, `sound-shaper` →
   `"APP_CHECK": "enforce"`; `npm run deploy:sound-shaper`.
8. Cloudinary console → Settings → Upload → delete the
   **`sound_shaper_unsigned`** preset (1.0.0 is the only thing using it).
9. Optional, still open: delete the test orphan `sound-shaper/<uid>/c43c60be…` (6.4 MB).

**30 sounds a day stays** (Juan, 2026-10-18): someone importing more waits
for the next day. Closed — do not re-open it as an onboarding problem.

## 2h — the Google delete (2026-10-17)

Juan deleted his main Google account from a Release build on his iPhone (he
re-uploads his library once the app is live). Checked over REST afterwards:
the Auth user is gone, and Firestore holds only the one live Apple account's
documents — no orphan under any other uid. Cloudinary's `sound-shaper/` still
lists four folders named for uids that no longer exist (this one plus earlier
test accounts), all **empty**: the Worker deletes every asset under the
prefix, and Cloudinary never removes a folder on its own. An empty folder
holds no content, only a random id. Juan deleted the four by hand the same day; the
Worker was left alone. The stop-on-media-failure path (airplane
mode before confirming) was not exercised, and the CDN purge was not probed
on this delete — the deleted URLs were not captured first.

## Open — the intermittent player glitch (reported 2026-10-17)

On Juan's iPhone (Release build of the 1.0.0 code), sometimes: playing a
sound makes the player glitch (the animation, as far as he can tell), the
song stops before its end, and home's title bar goes empty — which is what
home draws while `sheetExpanded` is true, so the sheet likely believes it is
open while it is not on screen. Not reproduced on the iPhone 17 Pro Max
simulator. Next step: Juan screen-records it the next time it happens.

## 2i — console hardening

- ✅ **DONE 2026-10-16** — allowed formats `mp3,jpg,jpeg,png,webp,heic,heif,gif`,
  Folder empty, no transformation; verified on device by uploading an mp3 with
  embedded art, replacing its cover from the photo library, and deleting it.
  **Cloudinary** `sound_shaper_unsigned`: anyone holding the preset name can
  upload into the account. Restrict its allowed formats (mp3 and images) and
  cap the file size. **Leave its Folder EMPTY**: the app sends
  `sound-shaper/{uid}` as the `folder` param, the Worker deletes only inside
  that prefix, and a preset that pins its own folder may win over the param —
  which is how Topper's assets once landed outside any `{uid}`. Empty is the
  configuration proven end to end. Never add an incoming transformation
  either: the preset carries audio too, and `q_auto` on a `video` resource
  re-encodes it.
- ✅ **Firebase API keys, DONE 2026-10-16 for iOS and the browser key.** The
  iOS key is restricted to the bundle `com.juanevillam.soundshaper` (sign-in,
  upload and playback verified on device after it took effect); the browser
  key, which neither app ships, to `sound-shaper.firebaseapp.com/*` and
  `sound-shaper.web.app/*`, Firebase's own domains. Both keep the API list
  Firebase set. **Left: the Android key**, by package plus the SHA-1 of the EAS
  release keystore (and the debug one while the A54 runs dev builds) — at the
  first Android build, not before, or the Android app stops signing in.
- ✅ **`firestore.rules`, DEPLOYED 2026-10-16**: `users/{uid}` is owner-only
  (it was readable by any signed-in account). Before the deploy the live
  ruleset differed from the repo by one comment only; after it, the live
  source (read back through the Firebase Rules API) is byte-identical to
  `firestore.rules`. Deploy with
  `firebase deploy --only firestore:rules --project sound-shaper`.
- ✅ **GitHub, DONE 2026-10-17** (Juan, by hand): secret scanning and push
  protection on; Dependabot and malware alerts on, Dependabot security UPDATES
  off (a bump breaks the `patches/` pins); private vulnerability reporting on;
  CodeQL default (JS/TS) on; a `main` ruleset blocks deletion and force-pushes
  and requires signed commits. A full-history gitleaks scan (788 commits) is
  clean; its one allowlisted hit is the Firebase Android client key in
  `google-services.json`, public by design and restricted at the first Android
  build (above). The local net is the
  gitleaks pre-commit hook (`brew install gitleaks`).

## 2f — CLOSED 2026-10-16 on the EAS build

The first EAS production build (id `556ed58c…`, build number 2, commit
`bb18f4e`) passed the same check on the real `.ipa`: 14 binaries (the app,
12 frameworks, the widget), **zero unresolved imports**. Also verified on
that artifact: signed `iPhone Distribution: Grostify LLC (PHLR7X3FGN)` with
App Store profiles for the app and the widget, entitlements carrying Sign in
with Apple and `group.com.grostify.soundshaper`, `get-task-allow` false — and
the build log shows `apply-patches` running on EAS's `npm ci` (`patched
@expo/ui@57.0.7`, `patched react-native-audio-api@0.13.2`), so the phase
vocoder and the now-playing fixes ship. EAS logs are brotli-compressed:
`zlib.brotliDecompressSync` in Node reads them.

## 2f — how the drift was checked

`expo` 57.0.8 runs against `expo-modules-core` 57.0.7, worked around by
source-building the one pod that breaks (`buildFromSource: ["ExpoImage"]` in
`package.json`). A mismatch shows up as a dyld abort at launch, so the check is
every dynamic import against the exports of the framework it names:
`xcrun dyld_info -imports` on the binary, each embedded framework and the
widget extension, against `xcrun dyld_info -exports` of each framework —
following `[re-export]` entries (ffmpeg's `libavcodec` re-exports
`libavutil`). Run it on the EAS `.ipa` once one exists.

## 3 — the audits, run 2026-10-17

All five audit commands (`docs/audit-playbook.md`) ran in order on this repo
after the extraction — craft (iOS, then Android), data, cache, the parity
closing pass, quality — each report-first, with the fixes Juan approved
landed on `main`. What they left, deliberately:

- **Not taken (Juan's calls, recorded):** Firebase App Check, signed uploads
  through the Worker, authenticated Cloudinary delivery, a Worker rate limit,
  field validation in `firestore.rules`, and iOS's second delete-account
  confirm (Android asks once).
- **Cloudinary, checked in the console 2026-10-17:** "Resource list" is
  already restricted (Settings → Security → Restricted image types, beside
  Fetched URL and Sprite). A preset has NO max-file-size setting, so the
  only size cap is the free plan's own — 10 MB per image, 100 MB per
  video/audio file — which is what bounds an abuser of the unsigned preset.
- **Firebase Auth: only Apple and Google are enabled** (Juan, 2026-10-17).
- **Juan, outside the code:** App Privacy in App Store
  Connect filled from `docs/store-listing.md`. (The Worker change — memoised
  signing keys and the CDN purge on every delete — was DEPLOYED 2026-10-17,
  version `eb189dc8`, and probed failing closed: 405 / 401 / 401 / 404.)
- **Android, at its own release:** a device walk of every Android change since
  2026-09-11 (none has run on the A54 since the extraction), the Android API
  key restriction, and the Play Data safety form.

## 3 — `npm audit`: cleared to the floor, blocking at critical (2026-10-17)

`npm audit --omit=dev` was 1 critical and 39 high, all transitive through
Expo, React Native and Firebase, and all of it NODE TOOLING — the Expo CLI,
Metro, config plugins, the Firebase JS SDK's grpc — none compiled into the
app. `overrides` in `package.json` moved every one that has a fixed release
within its own major (`shell-quote`, `nanoid`, `js-yaml`, `brace-expansion`,
`@xmldom/xmldom` 0.8 and 0.9, `@grpc/grpc-js`, `compression`, `postcss`,
`source-map-js`, `browserslist`) without moving Expo, React Native or Firebase,
so the `patches/` pins and the `ExpoImage` drift workaround stand; `npm ci`,
both overlays, typecheck, the tests and a Metro export were re-run after.
That leaves 0 critical, and highs with NO fix to move to:

- `node-forge` (≤1.4.0, the latest) — `@expo/cli`'s code signing;
- `braces` (≤3.0.3, the latest) — Metro's file map, through `micromatch`;
- `image-size` 1.x — Metro 0.84; the fix is 2.x, a major under Metro;
- `@xmldom/xmldom` 0.7 — `@bacons/xcode`'s plist parser for the widget target,
  run at prebuild over the project's own files; 0.8 is a major.

CI blocks at `--audit-level=critical` and still prints the full advisory
report. Re-run this at every Expo SDK bump: drop any override the new SDK
already satisfies, and raise the gate to `high` the day it can pass.

The lockfile is written by **npm 10 on Linux** (`node:22`, what CI runs).
npm 11 on macOS leaves out `@emnapi/*`, the peers of the wasm-only
`@napi-rs/wasm-runtime`, and `npm ci` on Linux then refuses the lock. After a
dependency change, regenerate it in a `node:22` container with
`npm install --package-lock-only`.

## Grostify's role

Agreed between Juan and Grostify (Abraham), verbally, 2026-10-17: the app is
Juan's; Grostify LLC only publishes it on its Apple membership, sees no data
and is paid nothing; Juan answers every complaint and every contact; Grostify
transfers the app (App Store "App Transfer") whenever Juan asks. The legal
pages say the same in public — Grostify named as the publisher that only
distributes the app — and that line must stay on every page.

## App Store Connect

Created 2026-10-16 under Grostify LLC: Apple ID **6823850995**, SKU
`sound-shaper-ios`, bundle `com.juanevillam.soundshaper`. The store NAME is
**Sound Shaper: Shape Your Music** (30 characters, the limit) because plain
"Sound Shaper" is taken on the App Store; the Home Screen name stays "Sound
Shaper". "EQ" and "speed" belong in the subtitle and keywords, which carry
search weight too.

## Versions and tags

One version line for both stores: `expo.version` in `app.json` (`1.0.0` for the
first submission). The build number (iOS) and `versionCode` (Android) are
EAS-remote-managed — never edit them.

- **Getting the build to App Store Connect.** `eas submit --platform ios
--profile production --id <buildId>` is the default (or
  `eas build … --auto-submit`). A build queued without either never reaches
  App Store Connect. **When EAS Submit stalls** (2026-12-09: two submissions
  sat in the free queue for 1.5h with EAS reporting no incident), cancel it
  on expo.dev and run `scripts/transporter-upload.sh [buildId]`: it downloads
  the `.ipa`, checks it is an App Store build of this app for Grostify, and
  opens it in Apple's Transporter, where Deliver is pressed by hand. Never
  send one build both ways — Apple rejects a repeated build number.
- **Production builds use the iOS 27 SDK** (2026-12-09). Build 24 came from
  EAS's SDK 57 default (Xcode 26.6) and its upload warned (ITMS 90725) that
  from April 2027 only iOS 27 SDK builds are accepted. `eas.json` now pins
  `ios.image: macos-tahoe-26.6-xcode-27.2`, the Xcode the device builds use.
  That needed the Expo SDK 57 patches: `expo-modules-jsi` 57.0.4 cannot build
  its framework on Xcode 27 (build 25 failed there), 57.1.3 can. Moving to a
  newer Xcode later means picking its image here and re-checking that phase.
- **TestFlight before review.** Either route lands the build in TestFlight
  after Apple's processing (10–30 min). Install it from the TestFlight app as
  an internal tester, check it on the iPhone, and only then pick it in the
  version's Build field and send it to review.
- **A tag per version, at submit.** When a build goes to review (`eas submit`),
  tag the exact commit it was built from: `v1.0.0`. TestFlight and internal
  builds get no tag.
- **The GitHub Release the same day, not on approval** (Juan, 2026-12-09).
  The web deploys on push and the iOS build goes to review that day, so the
  tag and ONE Release (`App Store · Web`) are made together then. A version is
  `Web` or `App Store` alone only when its change is one-platform (a web-only
  or iOS-only fix). If review rejects, move the tag to the resubmitted commit
  and edit the Release; never a second Release, never two to merge later.
  Notes: `•` bullets, the same text as the store's What's New.
- **Format — identical in every portfolio repo (Juan, 2026-11-13):**
  - Tag name: `vX.Y.Z`, always with the `v`.
  - Tag message: just `vX.Y.Z` — `git tag -m "vX.Y.Z" vX.Y.Z` (annotated and
    signed, nothing else). The story goes in the Release, never the tag.
  - Release title: `vX.Y.Z`, exactly the tag name — no channel, no subtitle.
    `gh release create vX.Y.Z --title vX.Y.Z --notes-file …`.
  - Release body: first line the channel, a blank line, then `•` bullets.
    One Release per version: if the second store approves the same version
    later, edit that Release's first line to name it — never a second Release.
- **Each store ships the versions it wants and skips the rest.** A fix for one
  platform is the next version, sent to that store only. Android's first
  release is NOT a second "1.0.0": it is the next version, sent to both
  stores. No per-platform tags.
