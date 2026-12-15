import { useEffect, useRef, useState, type ReactElement } from 'react';

import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { RNHostView, VStack } from '@expo/ui/swift-ui';
import { frame, offset } from '@expo/ui/swift-ui/modifiers';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useAppTheme } from '@/core';
import type { ShapeEffect } from '@/lib/shapeEffects';

import { SCOPE_BLEED_X, SCOPE_HEIGHT } from './ShapeScopesIos';

// ---------------------------------------------------------------------------
// THE SHAPE SHEET'S INSPECTOR (Juan picked it, 2026-12-14): a bar of
// tabs — Equalizer, Echo, Reverb, Bass Boost, 8D, Next Room — over the
// selected one's rows, in one card. It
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
  children,
}: {
  width: number;
  children: ReactElement;
}) {
  const hostWidth = width + SCOPE_BLEED_X * 2;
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
            {children}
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

/** The bar's box — stated, so the native row never waits on a measurement. */
export const TILE_STRIP_HEIGHT = 32;
/** A tab's label inset, each side, and the gap the thumb leaves the track. */
const TAB_PADDING_X = 12;
const TRACK_INSET = 2;

/**
 * THE INSPECTOR'S TABS ARE A SEGMENTED CONTROL THAT SCROLLS (Juan,
 * 2026-12-15). They were square tiles — a name over a value — and he read
 * them as something to work out rather than as tabs; the Off/Low/Medium/High
 * control under them already speaks the language he understood. So they are
 * that control's shape: a grey track, one raised thumb that slides to the
 * selected tab, labels sized to their text. Unlike `Picker('segmented')` the
 * track scrolls, because more effects are coming and six already crowd a
 * 393pt card (Spanish worse). A native segmented Picker cannot scroll and
 * cannot mark which effects are on, which is why this one is RN.
 *
 * WHICH EFFECTS ARE ON is a dot beside the label, out of the layout so it
 * never shifts a tab. Muting the labels of the ones that are off was tried
 * and read as DISABLED tabs, and every label of the control below is ink.
 * The selected tab's value is in the section header.
 */
export type Tile = {
  key: InspectorKey;
  label: string;
  /** Away from its default: an effect on, a curve that is not flat. */
  on: boolean;
  /** Spoken: the full name and its state ("Reverb, Medium"). */
  a11yLabel: string;
};

/**
 * THE TABS IN ONE HOST — one bridged view per native row is the ceiling
 * (docs/standards.md), so the bar is a single RN sub-layout: a horizontal
 * `ScrollView` inside the track, which is one whole capsule the width of
 * the cell: the tabs scroll through it rather than carrying it off the edge. A selection made
 * elsewhere (DJ Juan) slides the thumb and scrolls its tab into view.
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
  /** The cell's content width. */
  width: number;
}) {
  const { colors, scheme } = useAppTheme();
  const isDark = scheme === 'dark';
  const reduceMotion = useReducedMotion();
  const scroller = useRef<ScrollView>(null);
  const offsetX = useRef(0);
  const [boxes, setBoxes] = useState<Record<string, { x: number; w: number }>>(
    {},
  );
  const thumbX = useSharedValue(0);
  const thumbW = useSharedValue(0);
  const placed = useRef(false);

  const box = boxes[selected];
  useEffect(() => {
    if (!box) return;
    // The first placement lands; every later one slides, as a segmented
    // control's thumb does.
    if (!placed.current || reduceMotion) {
      thumbX.value = box.x;
      thumbW.value = box.w;
      placed.current = true;
    } else {
      thumbX.value = withTiming(box.x, THUMB_TIMING);
      thumbW.value = withTiming(box.w, THUMB_TIMING);
    }
    const left = box.x;
    const right = box.x + box.w + TRACK_INSET * 2;
    if (left < offsetX.current) {
      scroller.current?.scrollTo({ x: Math.max(0, left - 8), animated: true });
    } else if (right > offsetX.current + width) {
      scroller.current?.scrollTo({ x: right - width + 8, animated: true });
    }
  }, [box, reduceMotion, thumbW, thumbX, width]);

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: thumbX.value }],
    width: thumbW.value,
  }));

  // Apple's segmented control: tertiarySystemFill track, a white thumb in
  // light and systemGray2-dark in dark.
  const track = isDark ? 'rgba(118,118,128,0.24)' : 'rgba(118,118,128,0.12)';
  const thumb = isDark ? '#636366' : '#FFFFFF';

  return (
    <View style={[styles.track, { width, backgroundColor: track }]}>
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        onScroll={event => {
          offsetX.current = event.nativeEvent.contentOffset.x;
        }}
        scrollEventThrottle={32}
        style={{ width, height: TILE_STRIP_HEIGHT }}
        contentContainerStyle={{ minWidth: width }}
      >
        <View accessibilityRole="tablist" style={styles.tabs}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.thumb,
              { backgroundColor: thumb },
              !isDark && styles.thumbShadow,
              thumbStyle,
            ]}
          />
          {tiles.map(tile => {
            const on = tile.key === selected;
            return (
              <Pressable
                key={tile.key}
                onPress={() => onSelect(tile.key)}
                accessibilityRole="tab"
                accessibilityLabel={tile.a11yLabel}
                accessibilityState={{ selected: on }}
                onLayout={event => {
                  const { x, width: w } = event.nativeEvent.layout;
                  setBoxes(prev =>
                    prev[tile.key]?.x === x && prev[tile.key]?.w === w
                      ? prev
                      : { ...prev, [tile.key]: { x, w } },
                  );
                }}
                style={styles.tab}
              >
                <View>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.tabLabel,
                      {
                        color: colors.onSurface,
                        fontWeight: on ? '600' : '400',
                      },
                    ]}
                  >
                    {tile.label}
                  </Text>
                  {tile.on ? (
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: colors.onSurface },
                      ]}
                    />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const THUMB_TIMING = { duration: 250, easing: Easing.out(Easing.cubic) };

const styles = StyleSheet.create({
  track: {
    height: TILE_STRIP_HEIGHT,
    borderRadius: TILE_STRIP_HEIGHT / 2,
    overflow: 'hidden',
  },
  tabs: {
    flexDirection: 'row',
    flexGrow: 1,
    height: TILE_STRIP_HEIGHT,
    padding: TRACK_INSET,
  },
  dot: {
    position: 'absolute',
    top: 2,
    right: -6,
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  thumb: {
    position: 'absolute',
    top: TRACK_INSET,
    left: 0,
    height: TILE_STRIP_HEIGHT - TRACK_INSET * 2,
    borderRadius: (TILE_STRIP_HEIGHT - TRACK_INSET * 2) / 2,
  },
  thumbShadow: {
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
  },
  tab: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: TAB_PADDING_X,
  },
  // Apple's segmented label: 13pt, semibold when selected.
  tabLabel: { fontSize: 13, lineHeight: 18 },
});
