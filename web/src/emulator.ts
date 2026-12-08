/**
 * LOCAL FIREBASE ON THE WEB — the app's `services/firebase/emulator.ts`, here.
 * With `VITE_FIREBASE_EMULATOR=platinum|almost` (e.g. in `web/.env.local`), the
 * DEV server talks to the Auth and Firestore emulators started by
 * `scripts/emulator.mjs`, and "Continue with Google" signs in as that seeded
 * test person with no Google involved. A production build never reads it.
 */
const choice = import.meta.env.VITE_FIREBASE_EMULATOR;

export const EMULATOR_PERSON: 'platinum' | 'almost' | null =
  import.meta.env.DEV && (choice === 'platinum' || choice === 'almost')
    ? choice
    : null;

/** Unsigned JSON in place of a Google ID token — only the emulator takes it. */
export const emulatorGoogleIdToken = (person: 'platinum' | 'almost'): string =>
  JSON.stringify({
    sub: `google-${person}`,
    email: `${person}@sound-shaper.test`,
    email_verified: true,
    name: person === 'platinum' ? 'Test Platinum' : 'Test Almost',
  });

// The emulators bind IPv4 only, and `localhost` may resolve to ::1.
export const EMULATOR_HOST = '127.0.0.1';
