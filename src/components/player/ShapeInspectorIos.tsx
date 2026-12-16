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

import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useAppTheme, withAlpha } from '@/core';
import type { EffectLevel } from '@/lib/audioEngine';
import type { ShapeEffect } from '@/lib/shapeEffects';

import { LiveWave, SCOPE_BLEED_X, SCOPE_HEIGHT } from './ShapeScopesIos';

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
 * and 20pt side insets so it spans the whole card at its exact 64pt height.
 * Paired with the control under it in one `VStack(spacing: 15)` cell: a
 * standalone scope cell would be clamped to iOS 26's 52pt minimum row height.
 */
export function ScopeRowIos({
  width,
  playing,
  children,
}: {
  width: number;
  playing: boolean;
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
            <View style={StyleSheet.absoluteFill}>
              <LiveWave playing={playing} width={width} />
            </View>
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
export const TILE_STRIP_HEIGHT = 44;
/** A tab's label inset, each side, and the gap the thumb leaves the track. */
const TAB_PADDING_X = 18;
const TRACK_INSET = 3;
/** As large as a label grows in a bar of this height. */
const TAB_MAX_SCALE = 1.5;
/** What a tab's fill leaves of the thumb round it. */
const FILL_INSET = 3;
/** How far in from an edge the bar fades while there is more past it. */
const EDGE_FADE = 40;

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
 * BIGGER THAN THE CONTROL UNDER IT, because it is the level above it: 44pt
 * tall with a Subheadline label, so Off/Low/Medium/High reads as its child.
 * At this size the bar runs past the card. An edge with more tabs past it
 * FADES — a cut label cannot be relied on to say so, because on one width the
 * cut lands exactly between two tabs — and the selected tab centres itself,
 * so both neighbours show.
 *
 * A TAB THAT IS ON IS FILLED, AND HOW FULL SAYS HOW STRONG (Juan, 2026-12-15):
 * three steps, for Low, Medium and High. It replaced a sentence under the card
 * ("Also on: Reverb Medium"), which had to be read; a dot only said "something".
 * THE FILL IS THE ACCENT, because here the colour is the information: in grey
 * it looked like the raised thumb, which says something else. The thumb stands
 * round the fill, so the selected tab shows both.
 */
export type Tile = {
  key: InspectorKey;
  label: string;
  /** Spoken: the full name and its state ("Reverb, Medium"). */
  a11yLabel: string;
  /** How strong it is, which is how full the tab is. */
  level: EffectLevel;
};

/** No stronger: white text on the blue stops being easy to read in dark. */
const FILL: Record<EffectLevel, number> = {
  off: 0,
  low: 0.18,
  medium: 0.35,
  high: 0.55,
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
  const [contentW, setContentW] = useState(0);
  const [edges, setEdges] = useState({ left: false, right: true });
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
    const first = !placed.current;
    if (first || reduceMotion) {
      thumbX.value = box.x;
      thumbW.value = box.w;
      placed.current = true;
    } else {
      thumbX.value = withTiming(box.x, THUMB_TIMING);
      thumbW.value = withTiming(box.w, THUMB_TIMING);
    }
    // `scrollTo` does not clamp an overshoot on iOS, so it is clamped here.
    const limit = Math.max(0, contentW - width);
    const x = Math.min(limit, Math.max(0, box.x + box.w / 2 - width / 2));
    scroller.current?.scrollTo({ x, animated: !first && !reduceMotion });
  }, [box, contentW, reduceMotion, thumbW, thumbX, width]);

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: thumbX.value }],
    width: thumbW.value,
  }));

  // Apple's segmented control: tertiarySystemFill track, a white thumb in
  // light and systemGray2-dark in dark.
  const track = isDark ? 'rgba(118,118,128,0.24)' : 'rgba(118,118,128,0.12)';
  // The track as it lands on the card, opaque, for the edge fades.
  const ground = isDark ? '#3E3E41' : '#EEEEEF';
  const thumb = isDark ? '#636366' : '#FFFFFF';

  return (
    <View style={[styles.track, { width, backgroundColor: track }]}>
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        onContentSizeChange={w => {
          setContentW(w);
        }}
        onScroll={event => {
          const { x } = event.nativeEvent.contentOffset;
          const left = x > 4;
          const right = x < contentW - width - 4;
          setEdges(prev =>
            prev.left === left && prev.right === right ? prev : { left, right },
          );
        }}
        scrollEventThrottle={32}
        style={{ width, height: TILE_STRIP_HEIGHT }}
        contentContainerStyle={{ minWidth: width }}
      >
        <View style={styles.tabs}>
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
                // iOS has no "tab" to say, and said nothing: "selected" is the
                // rest of it, as a segmented control says.
                accessibilityRole="button"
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
                <View
                  pointerEvents="none"
                  style={[
                    styles.fill,
                    {
                      backgroundColor: withAlpha(
                        colors.primary,
                        FILL[tile.level],
                      ),
                    },
                  ]}
                />
                <View>
                  <Text
                    maxFontSizeMultiplier={TAB_MAX_SCALE}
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
                </View>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
      {edges.left ? <EdgeFade side="left" color={ground} /> : null}
      {edges.right && contentW > width + 4 ? (
        <EdgeFade side="right" color={ground} />
      ) : null}
    </View>
  );
}

function EdgeFade({ side, color }: { side: 'left' | 'right'; color: string }) {
  const solid = side === 'right' ? '100%' : '0%';
  const clear = side === 'right' ? '0%' : '100%';
  return (
    <View pointerEvents="none" style={[styles.fade, { [side]: 0 }]}>
      <Svg width={EDGE_FADE} height={TILE_STRIP_HEIGHT}>
        <Defs>
          <LinearGradient id={`tab-fade-${side}`} x1={clear} x2={solid}>
            <Stop offset="0" stopColor={color} stopOpacity={0} />
            <Stop offset="0.8" stopColor={color} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect
          width={EDGE_FADE}
          height={TILE_STRIP_HEIGHT}
          fill={`url(#tab-fade-${side})`}
        />
      </Svg>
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
  fade: { position: 'absolute', top: 0, width: EDGE_FADE },
  tab: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: TAB_PADDING_X,
  },
  fill: {
    borderRadius: TILE_STRIP_HEIGHT / 2,
    bottom: FILL_INSET,
    left: FILL_INSET,
    position: 'absolute',
    right: FILL_INSET,
    top: FILL_INSET,
  },
  // Subheadline, semibold when selected.
  tabLabel: { fontSize: 15, lineHeight: 20 },
});
