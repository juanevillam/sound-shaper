import {
  AWAY,
  BRIGHTEST,
  LENS_CLOSE_MS,
  LENS_GLIDE_MS,
  LENS_SPRING,
  padAt,
  padCentre,
  swollen,
  touched,
  touchOn,
  UNDER,
  type Touch,
} from '@app/lib/autoDj/pads';
import type { DjState } from '@app/lib/autoDj/plan';
import {
  addCues,
  cuesOf,
  KICK,
  kickOf,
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

type Spot = { x: number; y: number };

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2);

const kickAt = ({ sinceS, size }: Kick): number => {
  const ms = sinceS * 1000;
  if (ms <= 0) return 0;
  if (ms < KICK.upMs) return size * easeInOut(ms / KICK.upMs);
  const down = (ms - KICK.upMs) / KICK.downMs;
  return down >= 1 ? 0 : size * (1 - easeInOut(down));
};

/**
 * THE 70 PADS, MOVED AND LIT BY ONE LOOP — the app's `DjPadGrid` reaction and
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
    scale: '',
    light: '',
    grown: false,
  }));

  let raf = 0;
  let last = 0;
  /** How long this screen's frames are. */
  let frameS = 1 / 60;

  // The lens: the pad it stands on, where it is on its way there, and how far
  // it has opened.
  let on = 0;
  let x = 0;
  let y = 0;
  let glide: { from: Spot; to: Spot; ms: number } | null = null;
  let open = 0;
  let speed = 0;
  let closing: { from: number; ms: number } | null = null;
  let wanted = false;

  // The show.
  let cues: Cue[] = [];
  let spin = 0;
  let kicks: Kick[] = [];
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
    const right = Math.round(touch.right * pixels) / pixels;
    const down = Math.round(touch.down * pixels) / pixels;
    const place = touch.near ? `translate(${right}px, ${down}px)` : '';
    if (had.place !== place) {
      had.place = place;
      cell.style.transform = place;
      cell.style.zIndex = touch.near
        ? String(2 + Math.round(touch.near * 20))
        : '';
    }
    const jump =
      i === active ? Math.max(0, ...kicks.map(kick => kickAt(kick))) : 0;
    const size = jump + swollen(touch.near);
    const scale = size === 1 ? '' : `scale(${size.toFixed(4)})`;
    if (had.scale !== scale) {
      had.scale = scale;
      plate.style.transform = scale;
    }
    const near = touched(touch.near);
    const most = BRIGHTEST[scheme];
    const opacity = Math.min(1, Math.min(most, lit * most) + near).toFixed(3);
    if (had.light !== opacity) {
      had.light = opacity;
      light.style.opacity = opacity;
    }
    // The one under the pointer shows its number drawn large.
    const grown = near > UNDER;
    if (had.grown !== grown) {
      had.grown = grown;
      cell.toggleAttribute('data-grown', grown);
    }
  };

  const draw = () => {
    for (let i = 0; i < pads.length; i += 1)
      write(
        i,
        touchOn(i, x, y, open, width, height) ?? AWAY,
        cues.length ? litBy(cues, i, spin) : 0,
      );
  };

  const moveLens = (dt: number) => {
    if (glide) {
      glide.ms += dt * 1000;
      const left = 1 - Math.min(1, glide.ms / LENS_GLIDE_MS);
      const gone = 1 - left * left;
      x = glide.from.x + (glide.to.x - glide.from.x) * gone;
      y = glide.from.y + (glide.to.y - glide.from.y) * gone;
      if (!left) glide = null;
    }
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
    draw();
    const going =
      cues.length ||
      kicks.length ||
      glide ||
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
    /** Open on the pad here, or go on to it. */
    point: (px: number, py: number) => {
      const id = padAt(px, py, width, height);
      if (wanted && id === on) return;
      // Off the grid there is no pad to stand on: it goes where the finger is.
      const to = id ? padCentre(id, width, height) : { x: px, y: py };
      if (wanted && on) glide = { from: { x, y }, to, ms: 0 };
      else {
        glide = null;
        ({ x, y } = to);
      }
      on = id;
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
      closing = { from: open, ms: 0 };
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
