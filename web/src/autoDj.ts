import { useEffect, useSyncExternalStore } from 'react';

import {
  autoDjState,
  directWhileOn,
  resetAutoDj,
  subscribeAutoDj,
  type AutoDjState,
} from './djDesk';

/** DJ Juan's desk (`djDesk.ts`), for React. */
export const useAutoDj = <T>(select: (s: AutoDjState) => T): T =>
  useSyncExternalStore(subscribeAutoDj, () => select(autoDjState()));

/** Mount once in the signed-in app: the DJ runs whatever is open. */
export const useAutoDjDirector = () => {
  useEffect(() => {
    const stop = directWhileOn();
    return () => {
      stop();
      // Signing out (unmounting) leaves nothing on.
      resetAutoDj();
    };
  }, []);
};
