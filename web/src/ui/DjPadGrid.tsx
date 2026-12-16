import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { DjStage } from '@app/lib/autoDj/director';
import { padFill } from '@app/lib/autoDj/pads';
import {
  DJ_COLUMNS,
  DJ_FAMILIES,
  DJ_ROWS,
  DJ_SETS,
  setNumber,
} from '@app/lib/autoDj/setLibrary';
import { originOf, PICKED } from '@app/lib/autoDj/show';
import { useDjHoverStore } from '@app/store/djHover';

import { prefersReducedMotion } from '../analyser';
import { autoDjState } from '../djDesk';

import { locale, t, useLocale } from '../i18n';

import { handPads } from './padHand';
import { lightPads } from './padLights';
import { padStage, type PadStage } from './padStage';

/**
 * DJ JUAN'S 70 PADS — the app's `DjPadGrid` and `usePadShow`, whose numbers,
 * lens, figures and timing these are (`lib/autoDj/pads.ts`, `show.ts`). Those
 * files have the why.
 * `padHand.ts` has the touch and `padLights.ts` the beat.
 */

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
    if (!el || !stage.current) return;
    return handPads(el, {
      onClose: () => latest.current.onClose(),
      onFocus: setFocused,
      onHover: id => useDjHoverStore.setState({ id }),
      onPick: id => latest.current.onPick(id),
      scrolls,
      sheet: el.closest<HTMLElement>('.side'),
      stage: stage.current,
      still,
    });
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

  useEffect(() => {
    if (!part || !shown || !playing || choosing || !stage.current) return;
    return lightPads(stage.current, part, () => from.current());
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
