import { useEffect, useRef, type ReactElement } from 'react';

import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { RNHostView, VStack } from '@expo/ui/swift-ui';
import { frame, offset } from '@expo/ui/swift-ui/modifiers';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';

import { useAppTheme, withAlpha } from '@/core';
import type { ShapeEffect } from '@/lib/shapeEffects';
import { SquashPressable } from '@/ui';

import { SCOPE_BLEED_X, SCOPE_HEIGHT } from './ShapeScopesIos';

// ---------------------------------------------------------------------------
// THE SHAPE SHEET'S INSPECTOR (Juan picked it, 2026-12-14): a row of five
// tiles — Equalizer, Echo, Reverb, Bass Boost, Next Room — over ONE card that
// shows whichever tile is selected, at a height that never changes. It
// replaced three rejected layouts: one long Form of every control (too much
// scrolling), a sheet per effect (too many sheets, each too big for one
// control) and accordions (opened and closed constantly, and every fold
// shifted the layout under the finger). Photos' Adjust strip is the model:
// many adjustments, one surface, one control at a time.
// ---------------------------------------------------------------------------

/**
 * iOS 26 inset-grouped Form card margin (16pt below 414pt wide, 20pt at and
 * above) and the cell's own content inset (20pt).
 */
const formCardInsetForWidth = (winW: number) => (winW >= 414 ? 20 : 16);
const FORM_CELL_INSET = 20;

/** The width of a grouped card on this screen — what a scope spans. */
export function useScopeWidth(): number {
  const { width: winW } = useWindowDimensions();
  return Math.max(1, Math.round(winW - formCardInsetForWidth(winW) * 2));
}

/** A card's content width — the card less its two cell insets. */
export const cellWidthOf = (scopeWidth: number): number =>
  Math.max(1, scopeWidth - FORM_CELL_INSET * 2);

/**
 * A hosted scope at the top of a grouped cell, bled into the cell's 15pt top
 * and 20pt side insets so it spans the whole card at its exact 48pt height.
 * Paired with the control under it in one `VStack(spacing: 15)` cell: a
 * standalone scope cell would be clamped to iOS 26's 52pt minimum row height.
 */
export function ScopeRowIos({
  width,
  swapKey,
  children,
}: {
  width: number;
  /** Changes when a different scope is shown; the new one fades in. */
  swapKey?: string;
  children: ReactElement;
}) {
  const hostWidth = width + SCOPE_BLEED_X * 2;
  const reduceMotion = useReducedMotion();
  return (
    <VStack
      modifiers={[
        frame({ width: cellWidthOf(width), height: SCOPE_HEIGHT - 15 }),
      ]}
    >
      <VStack
        modifiers={[
          frame({ width: hostWidth, height: SCOPE_HEIGHT }),
          offset({ x: 0, y: -7.5 }),
        ]}
      >
        <RNHostView>
          {/* ONE STABLE CHILD. In a sheet the host binds its touch handler to
            its first child view once, on appear (`RNHostView.swift`), so
            swapping that child — switching tiles — left it bound to a view
            that was gone: the EQ drag died and the new scope stopped
            drawing. The wrapper stays; only what is inside it changes.
            `collapsable` keeps Fabric from flattening it away. */}
          <View
            collapsable={false}
            style={{ width: hostWidth, height: SCOPE_HEIGHT }}
          >
            {/* A tile switch fades the new scope in, in step with the
              native card's own animation — the cut read as "blocks". */}
            <Animated.View
              key={swapKey}
              entering={reduceMotion ? undefined : FadeIn.duration(250)}
            >
              {children}
            </Animated.View>
          </View>
        </RNHostView>
      </VStack>
    </VStack>
  );
}

// ── The tiles ─────────────────────────────────────────────────────────────

export type InspectorKey = 'eq' | ShapeEffect;

export const INSPECTOR_KEYS: readonly InspectorKey[] = [
  'eq',
  'echo',
  'reverb',
  'bassBoost',
  'eightD',
  'nextRoom',
];

/** The strip's box — stated, so the native row never waits on a measurement. */
export const TILE_STRIP_HEIGHT = 54;
/**
 * A TILE IS A FIXED WIDTH AND THE STRIP SCROLLS (Juan, 2026-12-15). Six tiles
 * divided the card between them, 49pt each on a 393pt iPhone, so "Medium"
 * filled its tile edge to edge and a seventh effect would have had nowhere to
 * go. At this width the strip shows four and a half on that screen, and the
 * half is what says it scrolls — Photos' Adjust strip does the same.
 */
const TILE_WIDTH = 68;
const TILE_GAP = 8;
const TILE_RADIUS = 10;

/**
 * A TILE SAYS ITS STATE IN WORDS — its name, and under it the value the card
 * would show: an effect's level, the Equalizer's preset (or its peak in dB
 * when shaped by hand). Words, not a drawn gauge: level bars and a sparkline
 * read as decoration and the sparkline repeated the curve the card already
 * draws (Juan, 2026-12-14). The value is muted at the tile's default and in
 * ink otherwise, so the tiles that are doing something stand out.
 */
export type Tile = {
  key: InspectorKey;
  label: string;
  value: string;
  /** Away from its default: an effect on, a curve that is not flat. */
  on: boolean;
  /** Spoken: the full name and its state ("Reverb, Medium"). */
  a11yLabel: string;
};

/**
 * THE TILES IN ONE HOST — one bridged view per native row is the ceiling
 * (docs/standards.md), so the strip is a single RN sub-layout: a horizontal
 * `ScrollView` that bleeds to the card's edges and starts its tiles at the
 * cell's inset, so a scrolled tile passes under the edge rather than being
 * cut 20pt inside it. Tiles SQUASH, the house press for tiles; the selected
 * one takes a filled ground, the way a segmented control's thumb does, in
 * ink rather than accent. A selection made elsewhere (DJ Juan) scrolls its
 * tile into view.
 */
export function ShapeTilesIos({
  tiles,
  selected,
  onSelect,
  width,
}: {
  tiles: readonly Tile[];
  selected: InspectorKey;
  onSelect: (key: InspectorKey) => void;
  /** The CARD's width — the strip bleeds through the cell's insets. */
  width: number;
}) {
  const { colors, scheme } = useAppTheme();
  const isDark = scheme === 'dark';
  const ink = colors.onSurface;
  const scroller = useRef<ScrollView>(null);
  const offsetX = useRef(0);

  useEffect(() => {
    const index = tiles.findIndex(tile => tile.key === selected);
    if (index < 0) return;
    const left = index * (TILE_WIDTH + TILE_GAP);
    const right = left + TILE_WIDTH + SCOPE_BLEED_X * 2;
    const visible = offsetX.current;
    if (left < visible) {
      scroller.current?.scrollTo({ x: left, animated: true });
    } else if (right > visible + width) {
      scroller.current?.scrollTo({ x: right - width, animated: true });
    }
    // Tiles change their values constantly; only a new selection scrolls.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, width]);

  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      onScroll={event => {
        offsetX.current = event.nativeEvent.contentOffset.x;
      }}
      scrollEventThrottle={32}
      style={{ width, height: TILE_STRIP_HEIGHT }}
      contentContainerStyle={styles.strip}
    >
      {tiles.map(tile => {
        const on = tile.key === selected;
        return (
          <SquashPressable
            key={tile.key}
            onPress={() => onSelect(tile.key)}
            accessibilityLabel={tile.a11yLabel}
            accessibilityState={{ selected: on }}
            style={{ width: TILE_WIDTH }}
          >
            <View
              style={[
                styles.tile,
                {
                  height: TILE_STRIP_HEIGHT,
                  backgroundColor: withAlpha(
                    colors.onSurface,
                    on ? (isDark ? 0.2 : 0.12) : isDark ? 0.07 : 0.045,
                  ),
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.tileLabel,
                  { color: ink, fontWeight: on ? '600' : '400' },
                ]}
              >
                {tile.label}
              </Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.tileValue,
                  { color: tile.on ? ink : colors.onSurfaceMuted },
                ]}
              >
                {tile.value}
              </Text>
            </View>
          </SquashPressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: 'row',
    gap: TILE_GAP,
    paddingHorizontal: SCOPE_BLEED_X,
  },
  tile: {
    borderRadius: TILE_RADIUS,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 4,
  },
  tileLabel: { fontSize: 13, lineHeight: 18 },
  // Footnote over Caption 1 — named rungs (13/18, 12/16). Caption 2 was
  // forced by six tiles sharing the card; a fixed tile has room again.
  tileValue: { fontSize: 12, lineHeight: 16 },
});
