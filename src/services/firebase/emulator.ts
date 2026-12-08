import { connectAuthEmulator, getAuth } from '@react-native-firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
} from '@react-native-firebase/firestore';

/**
 * LOCAL FIREBASE, FOR CHECKING THE APP WITHOUT A REAL ACCOUNT (2026-12-08).
 *
 * Sign-in is Apple or Google only, so nothing could be looked at on a
 * simulator without someone's real account on it. With
 * `EXPO_PUBLIC_FIREBASE_EMULATOR` set, a DEBUG build talks to the Auth and
 * Firestore emulators on this Mac instead, and the Google button signs in as
 * a seeded test person with no Google involved at all. `scripts/emulator.mjs`
 * starts the emulators and seeds them; its header has the whole recipe.
 *
 * The value picks the person: `platinum` holds every trophy; `almost` holds
 * all but First Shape, so shaping a sound earns the platinum on the spot. Metro inlines it at bundle time, so changing it needs a restart with
 * `--clear`.
 *
 * `__DEV__`-gated on top of the variable, so a Release build can never reach
 * it, whatever its environment says. Imported FIRST by the root layout,
 * because both SDKs must be pointed before anything reads or writes.
 */
const choice = process.env.EXPO_PUBLIC_FIREBASE_EMULATOR;

export const EMULATOR_PERSON: 'platinum' | 'almost' | null =
  __DEV__ && (choice === 'platinum' || choice === 'almost') ? choice : null;

if (EMULATOR_PERSON) {
  // The simulator shares the Mac's network; the emulators bind IPv4 only.
  connectAuthEmulator(getAuth(), 'http://127.0.0.1:9099');
  connectFirestoreEmulator(getFirestore(), '127.0.0.1', 8080);
}

/**
 * The emulator's stand-in for a Google ID token: unsigned JSON, which only
 * the Auth emulator accepts. `sub` matches the `rawId` the seed script links
 * to each test person, so signing in lands on the seeded uid.
 */
export const emulatorGoogleIdToken = (person: 'platinum' | 'almost'): string =>
  JSON.stringify({
    sub: `google-${person}`,
    email: `${person}@sound-shaper.test`,
    email_verified: true,
    name: person === 'platinum' ? 'Test Platinum' : 'Test Almost',
  });
