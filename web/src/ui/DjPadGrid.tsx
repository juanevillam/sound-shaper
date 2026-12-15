import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { DjStage } from '@app/lib/autoDj/director';
import { padAt, padFill, REST_MS, SET_OFF } from '@app/lib/autoDj/pads';
import {
  DJ_COLUMNS,
  DJ_FAMILIES,
  DJ_ROWS,
  DJ_SETS,
  setNumber,
} from '@app/lib/autoDj/setLibrary';
import { LOOK_MS, originOf, PICKED, watchBeats } from '@app/lib/autoDj/show';
import { useDjHoverStore } from '@app/store/djHover';

import { prefersReducedMotion, sampleAudio } from '../analyser';
import { autoDjState } from '../autoDj';
import { haptics } from '../haptics';
import { heardPosition } from '../heard';
import { locale, t, useLocale } from '../i18n';
import { playerState, subscribePlayer } from '../player';

import { padStage, type PadStage } from './padStage';
import { pullSheet } from './sheetPull';

/**
 * DJ JUAN'S 70 PADS — the app's `DjPadGrid` and `usePadShow`, whose numbers,
 * lens, figures and timing these are (`lib/autoDj/pads.ts`, `show.ts`). Those
 * files have the why; this one says how a browser is touched.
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
 */

/** A pointer, or a focus, this long still is not choosing. */
const STILL_MS = 1800;
/** How far a mouse moves after a pick before it is choosing again. */
const STIR = 4;
/** Two clocks further apart than this have slipped; under it, it is noise. */
const SLIP_S = 0.005;

/** What each column is built on. Stays put while the pads scroll. */
export function DjFamilyHeads({ shown }: { shown: number | null }) {
  const active = useDjHoverStore(s => s.id) ?? shown;
  const row = useRef<HTMLDivElement>(null);
  const language = useLocale();
  // A long name steps down until it fits its column, as the app's does.
  useLayoutEffect(() => {
    const fit = () =>
      row.current?.querySelectorAll('span').forEach(head => {
        head.style.fontSize = '';
        const over = head.scrollWidth / head.clientWidth;
        if (over > 1) head.style.fontSize = `${0.625 / over}rem`;
      });
    fit();
    const observer = new ResizeObserver(fit);
    if (row.current) observer.observe(row.current);
    return () => observer.disconnect();
  }, [language]);
  return (
    <div ref={row} key={language} className="dj-families" aria-hidden="true">
      {DJ_FAMILIES.map((family, column) => (
        <span
          key={family}
          className={
            active === null || (active - 1) % DJ_COLUMNS === column
              ? 'is-on'
              : undefined
          }
        >
          {t(`player.dj.family.${family}`)}
        </span>
      ))}
    </div>
  );
}

/** The pads themselves. Rendered for a new set or a new language only. */
const Pads = memo(function Pads({
  choosing,
  lit,
  next,
  tabStop,
}: {
  /** The playing pad steps back meanwhile: only the chosen one is lit. */
  choosing: boolean;
  lit: number | null;
  next: number | null;
  tabStop: number;
  locale: string;
}) {
  return Array.from({ length: DJ_ROWS }, (_, row) => (
    <div key={row} role="row">
      {DJ_SETS.slice(row * DJ_COLUMNS, (row + 1) * DJ_COLUMNS).map(set => {
        const state =
          set.id === lit
            ? choosing
              ? ' is-kept'
              : ' is-on'
            : set.id === next
              ? ' is-next'
              : '';
        return (
          <div key={set.id} role="gridcell" aria-selected={set.id === lit}>
            <button
              type="button"
              className={`dj-pad${state}`}
              data-id={set.id}
              tabIndex={set.id === tabStop ? 0 : -1}
              aria-pressed={set.id === lit}
              aria-label={t('player.dj.pad', {
                n: String(set.id),
                name: set.name,
                family: t(`player.dj.family.${set.family}`),
              })}
              style={
                {
                  left: `${((set.id - 1) % DJ_COLUMNS) * (100 / DJ_COLUMNS)}%`,
                  top: `${row * (100 / DJ_ROWS)}%`,
                  '--fill': padFill(set.heat),
                } as React.CSSProperties
              }
            >
              <span className="dj-plate">
                <span className="dj-light" />
              </span>
              <span className="dj-digits">{setNumber(set.id)}</span>
              <span className="dj-digits is-large" aria-hidden="true">
                {setNumber(set.id)}
              </span>
            </button>
          </div>
        );
      })}
    </div>
  ));
});

export function DjPadGrid({
  active,
  cursor,
  next,
  onClose,
  onPick,
  picks,
  playing,
  scrolls,
  stage: part,
}: {
  /** The set that is playing. */
  active: number | null;
  /** Where a shuffle's light is, while it runs. */
  cursor: number | null;
  /** The set the next song brings, in All Sounds. */
  next: number | null;
  onClose: () => void;
  onPick: (id: number) => void;
  /** How many times a pad has been picked. */
  picks: number;
  playing: boolean;
  /** Whether the grid is taller than its room, and scrolls in it. */
  scrolls: boolean;
  /** The part of the song he is on. */
  stage: DjStage | null;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const stage = useRef<PadStage | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const still = prefersReducedMotion();
  /** The show waits while somebody chooses: one thing moves at a time. */
  const choosing = useDjHoverStore(s => s.id !== null);
  const shown = active !== null && cursor === null && !still;

  const latest = useRef({ onClose, onPick });
  latest.current = { onClose, onPick };

  useLayoutEffect(() => {
    const el = grid.current;
    if (!el) return;
    const made = padStage(el);
    stage.current = made;
    const observer = new ResizeObserver(made.measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      made.stop();
      stage.current = null;
    };
  }, []);

  // ── Choosing ────────────────────────────────────────────────────────────

  useEffect(() => {
    const el = grid.current;
    if (!el) return;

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
        useDjHoverStore.setState({ id: under || null });
      });
    };
    const point = (x: number, y: number) => {
      name(idAt(x, y));
      if (!still) stage.current?.point(x, y);
    };
    const leave = () => {
      name(0);
      stage.current?.leave();
    };
    const pick = (id: number) => {
      if (id) latest.current.onPick(id);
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
    const letGo = () => {
      clearTimeout(held?.rest);
      held?.sheet?.cancel();
      if (held?.kind === 'lens') leave();
      held = null;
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
          held.sheet = pullSheet(el, () => latest.current.onClose(), {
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
    let pullFrom = 0;
    const pulled = (clientY: number) => {
      if (!pullFrom) pullFrom = clientY;
      held?.sheet?.move(clientY - pullFrom);
    };
    const onEnd = (e: TouchEvent) => {
      if (!held) return;
      const { kind, sheet, x, y } = held;
      const id =
        kind === 'lens' ? under : kind === 'undecided' ? idAt(x, y) : 0;
      clearTimeout(held.rest);
      held.sheet = undefined;
      letGo();
      pullFrom = 0;
      sheet?.end();
      if (kind !== 'theirs') e.preventDefault(); // no click of its own after it
      if (id) haptics.pick();
      pick(id);
    };
    const onCancel = () => {
      letGo();
      pullFrom = 0;
    };

    // A mouse, and whatever else hovers.
    let idle: ReturnType<typeof setTimeout> | undefined;
    let rested: { x: number; y: number } | null = null;
    const giveBack = (x: number, y: number) => {
      clearTimeout(idle);
      rested = { x, y };
      leave();
    };
    const onHover = (e: PointerEvent) => {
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
    const onFocus = (e: FocusEvent) => {
      const pad = e.target as HTMLElement;
      if (!pad.matches(':focus-visible')) return;
      setFocused(Number(pad.dataset.id));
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
    el.addEventListener('touchcancel', onCancel);
    el.addEventListener('pointermove', onHover);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('click', onClick);
    el.addEventListener('focusin', onFocus);
    el.addEventListener('focusout', onBlur);
    el.addEventListener('keydown', onKey);
    return () => {
      letGo();
      clearTimeout(idle);
      cancelAnimationFrame(named);
      useDjHoverStore.setState({ id: null });
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onCancel);
      el.removeEventListener('pointermove', onHover);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('click', onClick);
      el.removeEventListener('focusin', onFocus);
      el.removeEventListener('focusout', onBlur);
      el.removeEventListener('keydown', onKey);
    };
  }, [scrolls, still]);

  // ── The show ────────────────────────────────────────────────────────────

  useEffect(() => stage.current?.setActive(active), [active]);
  useEffect(() => {
    if (!shown) stage.current?.dark();
  }, [shown]);

  /** Where the light leaves from. */
  const origin = () =>
    originOf(
      active ?? 1,
      grid.current?.clientWidth || 1,
      grid.current?.clientHeight || 1,
    );
  const from = useRef(origin);
  from.current = origin;

  // EVERY BEAT, sent a little ahead of itself to wait for it, and only where
  // the page is certain what the speaker is playing (`heard.ts`).
  useEffect(() => {
    if (!part || !shown || !playing || choosing) return;
    const beats = watchBeats(part, sampleAudio);
    // A browser's sound can hiccup after a light has been sent to wait for it,
    // so the two clocks are compared every time, and what waits is put right.
    let before: { seen: number; ms: number } | null = null;
    const look = () => {
      const at = heardPosition();
      if (at === null) {
        before = null;
        return;
      }
      const { rate } = playerState();
      const { look: now } = autoDjState();
      const seen = at + (stage.current?.leadS() ?? 0) * rate;
      const ms = performance.now();
      if (before) {
        const due = before.seen + ((ms - before.ms) / 1000) * rate;
        const slipS = (due - seen) / rate;
        if (Math.abs(slipS) > SLIP_S) stage.current?.slip(slipS);
      }
      before = { seen, ms };
      const call = beats.next(seen, rate, now);
      if (call) stage.current?.send(call, now, from.current());
    };
    const forget = () => {
      before = null;
      beats.forget();
      stage.current?.forget();
    };
    look();
    const timer = setInterval(look, LOOK_MS);
    let was = playerState();
    const unsubscribe = subscribePlayer(() => {
      const now = playerState();
      if (now.seekNonce !== was.seekNonce || now.rate !== was.rate) forget();
      was = now;
    });
    return () => {
      clearInterval(timer);
      forget();
      unsubscribe();
    };
  }, [choosing, part, playing, shown]);

  // A pad just picked, or that a shuffle or a cut landed on.
  const answered = useRef('');
  useEffect(() => {
    if (!shown) return;
    const pick = `${active}:${picks}`;
    if (answered.current === pick) return;
    answered.current = pick;
    stage.current?.send(PICKED, autoDjState().look, from.current(), true);
  }, [active, picks, shown]);

  return (
    <div
      ref={grid}
      className={scrolls ? 'dj-grid scrolls' : 'dj-grid'}
      role="grid"
      aria-label={t('player.dj.choose')}
    >
      <Pads
        choosing={choosing}
        lit={cursor ?? active}
        next={cursor === null ? next : null}
        tabStop={focused ?? active ?? 1}
        locale={locale}
      />
    </div>
  );
}
