import { GLOW, keepCalm, newCalm } from '@app/lib/autoDj/calm';
import {
  AWAY,
  BRIGHTEST,
  LENS,
  LENS_CLOSE_MS,
  LENS_SPRING,
  markOn,
  touchOn,
  UNDER,
  type Touch,
} from '@app/lib/autoDj/pads';
import type { DjState } from '@app/lib/autoDj/plan';
import {
  LEVEL,
  moveHeight,
  PERSPECTIVE,
  reliefsOf,
  type Relief,
} from '@app/lib/autoDj/relief';
import { DJ_COLUMNS, DJ_ROWS } from '@app/lib/autoDj/setLibrary';
import {
  addCues,
  cuesOf,
  KICK,
  kickOf,
  liftBy,
  litBy,
  moveCues,
  moveSpin,
  type Call,
  type Cue,
  type Origin,
} from '@app/lib/autoDj/show';

import { scheme } from '../appearance';

/** What one pad is drawn with. */
type PadParts = {
  /** Moves, in whole pixels, with its number on it. */
  cell: HTMLElement;
  /** Swells: its number never does, or it would go soft. */
  plate: HTMLElement;
  light: HTMLElement;
};

/** A jump of the playing pad, on its way. */
type Kick = { sinceS: number; size: number };

/** A light this long after its beat is worse than none. */
const LATE_S = 0.04;

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2);

const kickAt = ({ sinceS, size }: Kick): number => {
  const ms = sinceS * 1000;
  if (ms <= 0) return 0;
  if (ms < KICK.upMs) return size * easeInOut(ms / KICK.upMs);
  const down = (ms - KICK.upMs) / KICK.downMs;
  return down >= 1 ? 0 : size * (1 - easeInOut(down));
};

/**
 * THE 70 PADS, MOVED, LIT AND RAISED BY ONE LOOP — the app's `DjPadGrid` reaction and
 * `usePadShow` frame callback in one. It runs only while something is going on,
 * works on the elements themselves (React renders no pad), and writes a style
 * only when it has changed: a pad that is told nothing costs nothing.
 */
export const padStage = (grid: HTMLElement) => {
  const pads: PadParts[] = [...grid.querySelectorAll('button')].map(cell => ({
    cell,
    plate: cell.querySelector('.dj-plate')!,
    light: cell.querySelector('.dj-light')!,
  }));
  const wrote = pads.map(() => ({
    place: '',
    level: '',
    shape: '',
    light: '',
    grown: false,
  }));

  let raf = 0;
  let last = 0;
  /** How long this screen's frames are. */
  let frameS = 1 / 60;

  // The lens: where the pointer is, and how far it has opened.
  let x = 0;
  let y = 0;
  let open = 0;
  let speed = 0;
  let closing: { from: number; ms: number } | null = null;
  let wanted = false;
  /** Reduce Motion: the pad under the pointer is marked, and nothing moves. */
  let flat = false;

  // The show.
  let cues: Cue[] = [];
  let spin = 0;
  /** What of it is safe to show: see `calm.ts`. */
  let calm = newCalm();
  let calmAt = 0;
  let kicks: Kick[] = [];
  /** How far each pad is lifted: see `liftAt` in `show.ts`, and `relief.ts`. */
  let heights: number[] = pads.map(() => 0);
  let reliefs: Relief[] | null = null;
  let active = -1;

  let width = 1;
  let height = 1;
  const measure = () => {
    width = grid.clientWidth || 1;
    height = grid.clientHeight || 1;
  };
  measure();

  const write = (i: number, touch: Touch, lit: number) => {
    const { cell, light, plate } = pads[i];
    const had = wrote[i];
    const pixels = window.devicePixelRatio || 1;
    const relief = reliefs?.[i] ?? LEVEL;
    const whole = (px: number) => Math.round(px * pixels) / pixels;
    const right = whole(touch.right + (relief.right * width) / DJ_COLUMNS);
    const down = whole(touch.down + (relief.down * height) / DJ_ROWS);
    const place = right || down ? `translate(${right}px, ${down}px)` : '';
    const over = touch.lit > UNDER;
    const level = touch.near
      ? String(2 + Math.round(touch.near * 20) + (over ? 20 : 0))
      : '';
    if (had.place !== place) {
      had.place = place;
      cell.style.transform = place;
    }
    if (had.level !== level) {
      had.level = level;
      cell.style.zIndex = level;
    }
    // The plate alone swells and tilts: its number would go soft.
    const more =
      (i === active ? Math.max(0, ...kicks.map(kick => kickAt(kick))) : 0) +
      LENS.grow * touch.near;
    const wide = relief.wide + more;
    const tall = relief.tall + more;
    const tilts = Math.abs(relief.tiltX) + Math.abs(relief.tiltY) > 0.2;
    const shape =
      wide === 1 && tall === 1 && !tilts
        ? ''
        : `${
            tilts
              ? `perspective(${PERSPECTIVE}px) rotateX(${relief.tiltX.toFixed(1)}deg) rotateY(${relief.tiltY.toFixed(1)}deg) `
              : ''
          }scale(${wide.toFixed(3)}, ${tall.toFixed(3)})`;
    if (had.shape !== shape) {
      had.shape = shape;
      plate.style.transform = shape;
    }
    const most = BRIGHTEST[scheme];
    const opacity = Math.min(1, Math.min(most, lit * most) + touch.lit).toFixed(
      3,
    );
    if (had.light !== opacity) {
      had.light = opacity;
      light.style.opacity = opacity;
    }
    // The one under the pointer shows its number drawn large.
    const grown = over;
    if (had.grown !== grown) {
      had.grown = grown;
      cell.toggleAttribute('data-grown', grown);
    }
  };

  /** Draw a frame, `dt` on from the last. True while the pads still move. */
  const draw = (dt: number): boolean => {
    // Timed by the clock: the loop stops while the grid rests.
    const now = performance.now();
    calm = keepCalm(
      calm,
      pads.map((_, i) => (cues.length ? Math.min(1, litBy(cues, i, spin)) : 0)),
      cues,
      (now - calmAt) / 1000,
      GLOW[scheme],
    );
    calmAt = now;
    const { lit } = calm;
    heights = heights.map((was, i) => moveHeight(was, liftBy(cues, i), dt));
    reliefs = reliefsOf(heights, active);
    for (let i = 0; i < pads.length; i += 1)
      write(
        i,
        (flat
          ? open && markOn(i, x, y, width, height)
          : touchOn(i, x, y, open, width, height)) || AWAY,
        lit[i],
      );
    return reliefs !== null;
  };

  const moveLens = (dt: number) => {
    if (closing) {
      closing.ms += dt * 1000;
      const t = Math.min(1, closing.ms / LENS_CLOSE_MS);
      open = closing.from * (1 - easeInOut(t));
      if (t === 1) closing = null;
    } else if (wanted && (open !== 1 || speed)) {
      // In small steps: a late frame must not throw the spring.
      const { damping, mass, stiffness } = LENS_SPRING;
      const steps = Math.max(1, Math.ceil(dt / 0.004));
      for (let i = 0; i < steps; i += 1) {
        speed +=
          ((stiffness * (1 - open) - damping * speed) / mass) * (dt / steps);
        open += speed * (dt / steps);
      }
      if (Math.abs(1 - open) < 0.001 && Math.abs(speed) < 0.01) {
        open = 1;
        speed = 0;
      }
    }
  };

  const loop = (now: number) => {
    const passed = Math.max(0, (now - last) / 1000);
    last = now;
    if (passed > 0.004 && passed < 0.02) frameS += (passed - frameS) * 0.1;
    moveLens(Math.min(passed, 0.05));
    // DARK RATHER THAN LATE: a page that froze over a beat lets it go.
    const missed = (waitS: number) => waitS > 0 && waitS - passed < -LATE_S;
    cues = cues.filter(cue => !missed(cue.wait));
    kicks = kicks.filter(kick => !missed(-kick.sinceS));
    if (cues.length) {
      spin = moveSpin(spin, cues, passed);
      cues = moveCues(cues, passed);
    }
    for (const kick of kicks) kick.sinceS += passed;
    kicks = kicks.filter(k => k.sinceS * 1000 < KICK.upMs + KICK.downMs);
    const moving = draw(passed);
    const going =
      moving ||
      cues.length ||
      kicks.length ||
      closing ||
      (wanted && (open !== 1 || speed));
    raf = going ? requestAnimationFrame(loop) : 0;
  };
  const wake = () => {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(loop);
  };

  return {
    measure,
    /**
     * HOW LONG A LIGHT TAKES TO BE SEEN: a frame drawn now is on the screen at
     * the next one, and a beat falls anywhere within the one it is drawn in.
     */
    leadS: () => frameS * 1.5,
    /** Open over this place, or follow it there. */
    point: (px: number, py: number, still = false) => {
      x = px;
      y = py;
      flat = still;
      if (still) open = 1;
      if (!wanted) {
        wanted = true;
        closing = null;
        speed = 0;
      }
      wake();
    },
    leave: () => {
      if (!wanted) return;
      wanted = false;
      speed = 0;
      if (flat) open = 0;
      else closing = { from: open, ms: 0 };
      wake();
    },
    /** The playing pad, the one that jumps. */
    setActive: (id: number | null) => {
      active = id === null ? -1 : id - 1;
    },
    send: (
      call: Call,
      look: DjState | null,
      origin: Origin,
      picked = false,
    ) => {
      wake();
      // The next frame counts from the last one, some of which is already gone.
      const wait = call.wait && call.wait + (performance.now() - last) / 1000;
      const add = cuesOf({ ...call, wait }, look, origin);
      cues = addCues(cues, add, picked);
      kicks.push({ sinceS: -wait, size: kickOf(add) });
    },
    /** The song slipped against the wall clock: what waits, waits that longer. */
    slip: (byS: number) => {
      cues = cues.map(cue =>
        cue.wait > 0 ? { ...cue, wait: cue.wait + byS } : cue,
      );
      for (const kick of kicks) if (kick.sinceS < 0) kick.sinceS -= byS;
    },
    /** What waits was timed from another place, or at another speed. */
    forget: () => {
      cues = cues.filter(cue => cue.wait <= 0);
      kicks = kicks.filter(kick => kick.sinceS >= 0);
    },
    dark: () => {
      cues = [];
      kicks = [];
      wake();
    },
    stop: () => cancelAnimationFrame(raf),
  };
};

export type PadStage = ReturnType<typeof padStage>;
