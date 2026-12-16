import { prefersReducedMotion } from '../analyser';

/** How fast an edge of the tabs goes along, and after how long a rest. */
const ALONG_PX_S = 240;
const ALONG_AFTER_MS = 150;

/**
 * A SEGMENTED CONTROL THAT SCROLLS — the app's `ShapeTilesIos`: one capsule, a
 * thumb that slides, edges that fade while there are more tabs past them, and
 * the selected one centred. This is how it moves, on plain elements: the app's
 * web and juanevillam.com each draw their own tabs (`role="tab"`) in it.
 */
export const tabRail = (
  el: HTMLElement,
  thumb: HTMLElement,
  /** Whether there is more past either edge. */
  onEdges: (edges: { left: boolean; right: boolean }) => void,
) => {
  let edges = { left: false, right: false };
  const readEdges = () => {
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft < el.scrollWidth - el.clientWidth - 4;
    if (edges.left === left && edges.right === right) return;
    edges = { left, right };
    onEdges(edges);
  };

  /** Bring the thumb, and the middle, to the selected tab. */
  const place = (smooth: boolean) => {
    const tab = el.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!tab) return;
    thumb.style.transition = smooth ? '' : 'none';
    thumb.style.width = `${tab.offsetWidth}px`;
    thumb.style.transform = `translateX(${tab.offsetLeft}px)`;
    el.scrollTo({
      left: tab.offsetLeft + tab.offsetWidth / 2 - el.clientWidth / 2,
      behavior: smooth ? 'smooth' : 'instant',
    });
    readEdges();
  };

  // ── A mouse's ways along ──

  /** Going along for as long as the pointer rests on an edge. */
  let going = 0;
  const stopGoing = () => cancelAnimationFrame(going);
  const goAlong = (by: 1 | -1) => {
    stopGoing();
    if (prefersReducedMotion()) return;
    let at = el.scrollLeft;
    let last = performance.now();
    const step = (now: number) => {
      at += by * ALONG_PX_S * Math.min(0.05, (now - last) / 1000);
      last = now;
      el.scrollLeft = at;
      // At the end its arrow goes, and nothing says the pointer has left it.
      if (at > 0 && at < el.scrollWidth - el.clientWidth)
        going = requestAnimationFrame(step);
    };
    // Not for a pointer only passing over.
    const from = performance.now();
    const wait = (now: number) => {
      last = now;
      going = requestAnimationFrame(now - from < ALONG_AFTER_MS ? wait : step);
    };
    going = requestAnimationFrame(wait);
  };
  const jumpAlong = (by: 1 | -1) => {
    stopGoing();
    el.scrollBy({
      left: by * el.clientWidth * 0.6,
      behavior: prefersReducedMotion() ? 'instant' : 'smooth',
    });
  };

  /** Held and dragged, as a finger would; let go without moving, a click. */
  let dragged = false;
  const grab = (e: PointerEvent) => {
    dragged = false;
    if (e.pointerType !== 'mouse' || e.button) return;
    const from = { x: e.clientX, left: el.scrollLeft };
    const move = (now: PointerEvent) => {
      const by = now.clientX - from.x;
      if (Math.abs(by) > 4) dragged = true;
      if (dragged) el.scrollLeft = from.left - by;
    };
    const drop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', drop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', drop);
  };

  const observer = new ResizeObserver(() => place(false));
  observer.observe(el);
  el.addEventListener('scroll', readEdges, { passive: true });
  el.addEventListener('pointerdown', grab);

  return {
    place,
    goAlong,
    stopGoing,
    jumpAlong,
    /** Whether the press that is ending was a drag, and so not a click. */
    wasDragged: () => dragged,
    stop: () => {
      stopGoing();
      observer.disconnect();
      el.removeEventListener('scroll', readEdges);
      el.removeEventListener('pointerdown', grab);
    },
  };
};
export type TabRail = ReturnType<typeof tabRail>;

/** The tab an arrow, Home or End goes to, or undefined for any other key. */
export const tabKey = (key: string, now: number, count: number) =>
  ({
    ArrowRight: now === count - 1 ? 0 : now + 1,
    ArrowLeft: now === 0 ? count - 1 : now - 1,
    Home: 0,
    End: count - 1,
  })[key];
