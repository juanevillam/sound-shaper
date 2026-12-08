import { useEffect, useRef } from 'react';

import { TROPHY_IDS } from '@/constants/trophies';
// The STORE, not the package root: the web loads this file too, and the root
// re-exports React Native views (`TrophyOverlay`) the web cannot parse.
// eslint-disable-next-line no-restricted-imports
import { useTrophyStore } from '@/trophies/store';

import { rateRangeFor, type RateRange } from './player';

/**
 * THE PLATINUM UNLOCKS THE WIDE SPEED RANGE (Juan, 2026-12-08) — one shared
 * answer for the iOS Shape sheet and the web's Shape panel, read off the
 * trophy engine both of them already run.
 *
 * It is read from the AWARDED cache, never from a flag of its own: the
 * platinum lives at `users/{uid}/trophies/platinum`, so the reward follows the
 * account across a reinstall and onto the web, and a sign-out (`reset`) takes
 * it away with everything else that is the account's. Before the store
 * hydrates the range is the base one; nothing persists a rate, so a launch
 * never starts outside it.
 */
type TrophySnapshot = ReturnType<typeof useTrophyStore.getState>;

const holdsPlatinum = (state: TrophySnapshot) =>
  Boolean(state.awarded[TROPHY_IDS.platinum]);

export const useRateRange = (): RateRange =>
  rateRangeFor(useTrophyStore(holdsPlatinum));

/** The same answer outside React — the web transport's clamp. */
export const currentRateRange = (): RateRange =>
  rateRangeFor(holdsPlatinum(useTrophyStore.getState()));

/**
 * Calls `notify` once, when a FRESHLY EARNED platinum's banner leaves the
 * screen — so the reward is announced after the trophy, never over it.
 *
 * Keyed on the platinum leaving the popup QUEUE, which only a fresh award
 * ever enters (hydration is silent), so an account that already held the
 * platinum is never told again. A sign-out clears the queue too, which is
 * why the adapter must be the same one on both sides of the change.
 */
export const usePlatinumRewardNotice = (notify: () => void) => {
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  useEffect(
    () =>
      useTrophyStore.subscribe((state, prev) => {
        const had = prev.queue.some(entry => entry.tier === 'platinum');
        const has = state.queue.some(entry => entry.tier === 'platinum');
        if (
          had &&
          !has &&
          state.adapter !== null &&
          state.adapter === prev.adapter
        )
          notifyRef.current();
      }),
    [],
  );
};
