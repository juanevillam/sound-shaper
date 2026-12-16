import type { DjState } from '@app/lib/autoDj/plan';
import { DJ_SETS, djSet, sceneRate } from '@app/lib/autoDj/setLibrary';
import { sweepPath, sweepTimes } from '@app/lib/autoDj/stage';

import type { AutoDjState } from '../djDesk';
import { t } from '../i18n';

/**
 * WHAT DJ JUAN'S SCREEN SAYS, and the light a shuffle runs over the pads. No
 * React: juanevillam.com's player says and does the same.
 */

type Effects = Pick<DjState, 'speed' | 'reverb' | 'echo' | 'bass' | 'eightD'> &
  Partial<Pick<DjState, 'nextRoom'>>;

/** "Ultra Slowed + Reverb" — everything on, by name. */
const effectsLine = ({
  bass,
  echo,
  eightD,
  nextRoom = 'off',
  reverb,
  speed,
}: Effects): string =>
  [
    speed === 'original' ? null : t(`player.style.${speed}`),
    reverb === 'off' ? null : t('player.reverb'),
    echo === 'off' ? null : t('player.echo'),
    bass === 'off' ? null : t('player.bassBoost'),
    eightD === 'off' ? null : t('player.eightD'),
    nextRoom === 'off' ? null : t('player.nextRoom'),
  ]
    .filter(Boolean)
    .join(' + ') || t('player.style.original');

/** "Set 12, Neon, Echo": a pad, said aloud. */
export const padName = (id: number): string => {
  const { family, name } = djSet(id);
  return t('player.dj.pad', {
    n: String(id),
    name,
    family: t(`player.dj.family.${family}`),
  });
};

/** How long a wait lasts before it is worth a word: the app's own. */
export const LONG_WAIT_MS = 400;

/** A hand that hovers is told so; a finger slides. */
const HOVERS = '(hover: hover) and (pointer: fine)';

/**
 * The line and the tempo belong to the set that is named, always: `shown`,
 * which is being passed over (`sweeping`) or is the one that plays.
 */
export const djReadout = (
  { look, mode, on, ready, stage, status, total }: AutoDjState,
  shown: number | null,
  sweeping: boolean,
  /** He has been reading for `LONG_WAIT_MS`. */
  slow: boolean,
): { line: string; tempo: number | null } => {
  if (shown === null || (!on && !sweeping)) {
    return {
      line: t(
        matchMedia(HOVERS).matches ? 'player.dj.idleHover' : 'player.dj.idle',
      ),
      tempo: null,
    };
  }
  const beatS = stage?.beatS ?? 0;
  const live = stage && !sweeping ? look : null;
  const { verse } = djSet(shown);
  const bpm = beatS > 0 ? 60 / beatS : 0;
  const tempo = bpm
    ? Math.round(bpm * (live?.rate ?? sceneRate(verse, bpm)))
    : null;
  if (status === 'failed' && !sweeping)
    return { line: t('player.dj.unread'), tempo };
  if (slow && !sweeping) {
    return {
      line:
        mode === 'all' && total > 0
          ? t('player.dj.readingLibrary', {
              ready: String(ready),
              total: String(total),
            })
          : t('player.dj.readingSound'),
      tempo,
    };
  }
  return { line: effectsLine(live ?? verse), tempo };
};

const SWEEP_STEPS = 14;
const SWEEP_MS = 900;
let sweep: ReturnType<typeof setTimeout>[] = [];

export const endSweep = () => {
  sweep.forEach(clearTimeout);
  sweep = [];
};

/** A shuffle's light, on its way to `id`: the pad it is over, then null. */
export const runSweep = (id: number, onPad: (id: number | null) => void) => {
  endSweep();
  const path = sweepPath(id, DJ_SETS.length, SWEEP_STEPS, Math.random);
  onPad(path[0]);
  sweep = sweepTimes(SWEEP_STEPS, SWEEP_MS).map((ms, i) =>
    setTimeout(() => onPad(i === SWEEP_STEPS - 1 ? null : path[i + 1]), ms),
  );
};
