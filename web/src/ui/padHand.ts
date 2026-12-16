import { padAt, REST_MS, SET_OFF } from '@app/lib/autoDj/pads';
import { DJ_COLUMNS, DJ_ROWS } from '@app/lib/autoDj/setLibrary';

import { haptics } from '../haptics';

import type { PadStage } from './padStage';
import { pullSheet } from './sheetPull';

/** A pointer, or a focus, this long still is not choosing. */
const STILL_MS = 1800;
/** How far a mouse moves after a pick before it is choosing again. */
const STIR = 4;

/**
 * HOW THE PADS ARE TOUCHED in a browser. `pads.ts` has the app's numbers.
 *
 * A FINGER works as it does in the app: straight down is the sheet's, from any
 * pad; resting, or setting off any other way, opens the lens; a tap picks.
 *
 * A MOUSE has no letting go, so the lens follows it and a click picks. It is
 * over the grid most of the time without choosing anything, and the show waits
 * while somebody chooses, so a pick, or a moment of stillness, gives the grid
 * back to the lights until it moves again.
 *
 * THE KEYBOARD is one tab stop: the arrows move over the pads, with the lens,
 * and Return or Space picks. It gives the grid back the same way.
 *
 * Plain DOM: the app's web and juanevillam.com hang it on their own pads, each
 * a `.dj-pad` button with its set's number in `data-id`. The answer lets go.
 */
export const handPads = (
  el: HTMLElement,
  {
    onClose,
    onFocus,
    onHover,
    onPick,
    scrolls,
    sheet,
    stage,
    still,
  }: {
    onClose: () => void;
    /** The keyboard is on this pad: the tab stop. */
    onFocus: (id: number) => void;
    /** The pad being chosen, or null for none. */
    onHover: (id: number | null) => void;
    onPick: (id: number) => void;
    /** Whether the grid is taller than its room, and scrolls in it. */
    scrolls: boolean;
    /** What a pull straight down takes with it. */
    sheet: HTMLElement | null;
    stage: PadStage;
    /** Reduced motion: the pad is marked, and nothing swells. */
    still: boolean;
  },
) => {
  const at = (touch: { clientX: number; clientY: number }) => {
    const box = el.getBoundingClientRect();
    return { x: touch.clientX - box.left, y: touch.clientY - box.top };
  };
  const idAt = (x: number, y: number) =>
    padAt(x, y, el.clientWidth, el.clientHeight);

  let under = 0;
  let named = 0;
  // The last pad only, once a frame: a fast pointer crosses several in one.
  const name = (id: number) => {
    if (id === under) return;
    under = id;
    if (named) return;
    named = requestAnimationFrame(() => {
      named = 0;
      onHover(under || null);
    });
  };
  const point = (x: number, y: number) => {
    name(idAt(x, y));
    stage.point(x, y, still);
  };
  const leave = () => {
    name(0);
    stage.leave();
  };
  const pick = (id: number) => {
    if (id) onPick(id);
  };

  // A finger. Touch events, because a page may still say no to the browser's
  // own scrolling after the finger has landed.
  type Held = {
    kind: 'undecided' | 'lens' | 'sheet' | 'theirs';
    x: number;
    y: number;
    ms: number;
    rest?: ReturnType<typeof setTimeout>;
    sheet?: ReturnType<typeof pullSheet>;
  };
  let held: Held | null = null;
  /** Where on the screen a pull of the sheet began. */
  let pullFrom = 0;
  const letGo = () => {
    clearTimeout(held?.rest);
    held?.sheet?.cancel();
    if (held?.kind === 'lens') leave();
    held = null;
    pullFrom = 0;
  };
  const openLens = (x: number, y: number) => {
    if (!held) return;
    clearTimeout(held.rest);
    held.kind = 'lens';
    point(x, y);
  };
  const scroller = el.closest<HTMLElement>('.dj-scroll');

  const onStart = (e: TouchEvent) => {
    letGo();
    if (e.touches.length > 1) return;
    const { x, y } = at(e.touches[0]);
    held = { kind: 'undecided', x, y, ms: performance.now() };
    held.rest = setTimeout(
      () => held?.kind === 'undecided' && openLens(held.x, held.y),
      scrolls ? REST_MS.scrolling : REST_MS.still,
    );
  };
  const onMove = (e: TouchEvent) => {
    if (!held) return;
    const { x, y } = at(e.touches[0]);
    if (held.kind === 'undecided') {
      const right = x - held.x;
      const down = y - held.y;
      if (Math.hypot(right, down) < SET_OFF) {
        // Moved, but not far enough to say: it opens where it rests.
        return;
      }
      // THE FIRST MOVE SAYS WHOSE TOUCH IT IS. Down is the sheet's, and where
      // the pads scroll, up and down are the scroll's.
      const along = Math.abs(down) >= Math.abs(right);
      if (along && down > 0 && (!scrolls || !scroller?.scrollTop)) {
        clearTimeout(held.rest);
        held.kind = 'sheet';
        held.sheet = pullSheet(sheet, onClose, {
          sinceMs: held.ms,
          already: down,
        });
      } else if (along && scrolls) {
        clearTimeout(held.rest);
        held.kind = 'theirs';
      } else openLens(x, y);
    }
    if (held.kind === 'theirs') return;
    e.preventDefault();
    if (held.kind === 'lens') {
      const before = under;
      point(x, y);
      if (under && under !== before) haptics.slide();
    }
    // Against the screen: the grid is going down with the finger.
    if (held.kind === 'sheet') pulled(e.touches[0].clientY);
  };
  const pulled = (clientY: number) => {
    if (!pullFrom) pullFrom = clientY;
    held?.sheet?.move(clientY - pullFrom);
  };
  const onEnd = (e: TouchEvent) => {
    if (!held) return;
    const { kind, sheet, x, y } = held;
    const id = kind === 'lens' ? under : kind === 'undecided' ? idAt(x, y) : 0;
    clearTimeout(held.rest);
    held.sheet = undefined;
    letGo();
    sheet?.end();
    if (kind !== 'theirs') e.preventDefault(); // no click of its own after it
    if (id) haptics.pick();
    pick(id);
  };
  // A mouse, and whatever else hovers.
  let idle: ReturnType<typeof setTimeout> | undefined;
  let rested: { x: number; y: number } | null = null;
  const giveBack = (x: number, y: number) => {
    clearTimeout(idle);
    rested = { x, y };
    leave();
  };
  const onMouse = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const { x, y } = at(e);
    if (rested && Math.hypot(x - rested.x, y - rested.y) < STIR) return;
    rested = null;
    point(x, y);
    clearTimeout(idle);
    idle = setTimeout(() => giveBack(x, y), STILL_MS);
  };
  const onLeave = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    clearTimeout(idle);
    rested = null;
    leave();
  };
  /** A click is at a place; a key's, or a screen reader's, is on a pad. */
  const onClick = (e: MouseEvent) => {
    const pad = (e.target as HTMLElement).closest<HTMLElement>('.dj-pad');
    const { x, y } = at(e);
    const id = e.detail ? idAt(x, y) : Number(pad?.dataset.id ?? 0);
    giveBack(x, y);
    pick(id);
  };

  // The keyboard.
  const pads = [...el.querySelectorAll<HTMLElement>('.dj-pad')];
  const onFocusIn = (e: FocusEvent) => {
    const pad = e.target as HTMLElement;
    if (!pad.matches(':focus-visible')) return;
    onFocus(Number(pad.dataset.id));
    const x = pad.offsetLeft + pad.offsetWidth / 2;
    const y = pad.offsetTop + pad.offsetHeight / 2;
    point(x, y);
    clearTimeout(idle);
    idle = setTimeout(leave, STILL_MS);
  };
  const onBlur = () => {
    clearTimeout(idle);
    leave();
  };
  const onKey = (e: KeyboardEvent) => {
    const from = pads.indexOf(e.target as HTMLElement);
    if (from < 0) return;
    const column = from % DJ_COLUMNS;
    const to = {
      ArrowRight: column < DJ_COLUMNS - 1 ? from + 1 : from,
      ArrowLeft: column > 0 ? from - 1 : from,
      ArrowDown: from + DJ_COLUMNS,
      ArrowUp: from - DJ_COLUMNS,
      Home: from - column,
      End: from - column + DJ_COLUMNS - 1,
      PageUp: column,
      PageDown: (DJ_ROWS - 1) * DJ_COLUMNS + column,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    pads[to]?.focus();
  };

  const options = { passive: false };
  el.addEventListener('touchstart', onStart, { passive: true });
  el.addEventListener('touchmove', onMove, options);
  el.addEventListener('touchend', onEnd, options);
  el.addEventListener('touchcancel', letGo);
  el.addEventListener('pointermove', onMouse);
  el.addEventListener('pointerleave', onLeave);
  el.addEventListener('click', onClick);
  el.addEventListener('focusin', onFocusIn);
  el.addEventListener('focusout', onBlur);
  el.addEventListener('keydown', onKey);
  return () => {
    letGo();
    clearTimeout(idle);
    cancelAnimationFrame(named);
    onHover(null);
    el.removeEventListener('touchstart', onStart);
    el.removeEventListener('touchmove', onMove);
    el.removeEventListener('touchend', onEnd);
    el.removeEventListener('touchcancel', letGo);
    el.removeEventListener('pointermove', onMouse);
    el.removeEventListener('pointerleave', onLeave);
    el.removeEventListener('click', onClick);
    el.removeEventListener('focusin', onFocusIn);
    el.removeEventListener('focusout', onBlur);
    el.removeEventListener('keydown', onKey);
  };
};
