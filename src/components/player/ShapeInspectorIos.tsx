import { useRef, type ReactElement } from 'react';

import {
  PanResponder,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { RNHostView, VStack } from '@expo/ui/swift-ui';
import { frame, offset } from '@expo/ui/swift-ui/modifiers';

import { useAppTheme, withAlpha } from '@/core';
import { EQ_BANDS, EQ_MAX_DB, EQ_MIN_DB } from '@/lib/audioEngine';
import type { EffectLevel } from '@/lib/shapeDsp';
import type { ShapeEffect } from '@/lib/shapeEffects';
import { SquashPressable } from '@/ui';

import { EqScope, freqX, SCOPE_BLEED_X, SCOPE_HEIGHT } from './ShapeScopesIos';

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
        <RNHostView>{children}</RNHostView>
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
  'nextRoom',
];

/** The strip's box — stated, so the native row never waits on a measurement. */
export const TILE_STRIP_HEIGHT = 54;
const TILE_GAP = 6;
const TILE_RADIUS = 10;
const LEVEL_BARS = 3;
const LEVEL_RANK: Record<EffectLevel, number> = {
  off: 0,
  low: 1,
  medium: 2,
  high: 3,
};

export type Tile = {
  key: InspectorKey;
  label: string;
  /** Spoken: the full name and its state ("Reverb, Medium"). */
  a11yLabel: string;
} & (
  | { kind: 'eq'; gains: readonly number[] }
  | { kind: 'effect'; level: EffectLevel }
);

/**
 * WHAT EACH TILE SAYS WITHOUT BEING OPENED: an effect's level as three bars
 * (none lit is Off), the Equalizer's curve as a five-point sparkline. So the
 * whole shape reads at a glance, and the card below is only for changing it.
 * Ink, not accent: the bars repeat what the level picker says.
 */
function TileState({
  tile,
  ink,
  dim,
}: {
  tile: Tile;
  ink: string;
  dim: string;
}) {
  if (tile.kind === 'effect') {
    const lit = LEVEL_RANK[tile.level];
    return (
      <View style={styles.bars}>
        {Array.from({ length: LEVEL_BARS }, (_, i) => (
          <View
            key={i}
            style={[styles.bar, { backgroundColor: i < lit ? ink : dim }]}
          />
        ))}
      </View>
    );
  }
  const span = EQ_MAX_DB;
  return (
    <View style={styles.spark}>
      {tile.gains.map((g, i) => (
        <View key={EQ_BANDS[i]?.hz ?? i} style={styles.sparkColumn}>
          <View
            style={[
              styles.sparkDot,
              {
                backgroundColor: g === 0 ? dim : ink,
                transform: [{ translateY: (-g / span) * 4 }],
              },
            ]}
          />
        </View>
      ))}
    </View>
  );
}

/**
 * FIVE TILES IN ONE HOST — one bridged view per native row is the ceiling
 * (docs/standards.md), so the strip is a single RN sub-layout. Tiles SQUASH,
 * the house press for tiles; the selected one takes a filled ground, the way
 * a segmented control's thumb does, in ink rather than accent.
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
  width: number;
}) {
  const { colors, scheme } = useAppTheme();
  const isDark = scheme === 'dark';
  const tileWidth = (width - TILE_GAP * (tiles.length - 1)) / tiles.length;
  const ink = colors.onSurface;
  const dim = withAlpha(colors.onSurface, isDark ? 0.18 : 0.14);
  return (
    <View style={[styles.strip, { width, height: TILE_STRIP_HEIGHT }]}>
      {tiles.map(tile => {
        const on = tile.key === selected;
        return (
          <SquashPressable
            key={tile.key}
            onPress={() => onSelect(tile.key)}
            accessibilityLabel={tile.a11yLabel}
            accessibilityState={{ selected: on }}
            style={{ width: tileWidth }}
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
              <TileState tile={tile} ink={ink} dim={dim} />
            </View>
          </SquashPressable>
        );
      })}
    </View>
  );
}

// ── The Equalizer, edited on its own curve ───────────────────────────────

/** Finger travel per dB — relative, so the 48pt scope is not the ruler. */
const PT_PER_DB = 3;

/**
 * THE CURVE IS THE CONTROL. Touch near a band's point and drag up or down;
 * the band follows in whole dB. The drag is RELATIVE (`PT_PER_DB`), so the
 * scope's 48pt height does not limit the precision, and the band is chosen
 * once, at touch-down, by the nearest point — a drag that wanders sideways
 * keeps the band it started on.
 *
 * VoiceOver gets five adjustable elements over the five points, each swiping
 * its band a dB at a time, with the band and its value spoken.
 */
export function EqCurveEditorIos({
  gains,
  playing,
  width,
  bandLabels,
  onBandChange,
}: {
  gains: readonly number[];
  playing: boolean;
  width: number;
  bandLabels: readonly string[];
  onBandChange: (index: number, db: number) => void;
}) {
  const gainsRef = useRef(gains);
  gainsRef.current = gains;
  const onChangeRef = useRef(onBandChange);
  onChangeRef.current = onBandChange;
  const widthRef = useRef(width);
  widthRef.current = width;
  const drag = useRef<{ band: number; startDb: number } | null>(null);

  const nearestBand = (hostX: number): number => {
    const x = hostX - SCOPE_BLEED_X;
    let best = 0;
    let bestDistance = Infinity;
    EQ_BANDS.forEach((band, i) => {
      const d = Math.abs(freqX(band.hz, widthRef.current) - x);
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
      }
    });
    return best;
  };

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: event => {
        const band = nearestBand(event.nativeEvent.locationX);
        drag.current = { band, startDb: gainsRef.current[band] ?? 0 };
      },
      onPanResponderMove: (_, state) => {
        const current = drag.current;
        if (!current) return;
        const next = Math.round(
          Math.min(
            EQ_MAX_DB,
            Math.max(EQ_MIN_DB, current.startDb - state.dy / PT_PER_DB),
          ),
        );
        if (next !== gainsRef.current[current.band]) {
          onChangeRef.current(current.band, next);
        }
      },
      onPanResponderRelease: () => {
        drag.current = null;
      },
      onPanResponderTerminate: () => {
        drag.current = null;
      },
    }),
  ).current;

  const hostWidth = width + SCOPE_BLEED_X * 2;
  const signed = (db: number) => (db > 0 ? `+${db}` : `${db}`);
  return (
    <View
      style={{ width: hostWidth, height: SCOPE_HEIGHT }}
      {...responder.panHandlers}
    >
      <EqScope gains={gains} playing={playing} width={width} />
      {EQ_BANDS.map((band, i) => (
        <View
          key={band.hz}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={bandLabels[i] ?? band.label}
          accessibilityValue={{ text: `${signed(gains[i] ?? 0)} dB` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={event => {
            const db = gains[i] ?? 0;
            const step = event.nativeEvent.actionName === 'increment' ? 1 : -1;
            const next = Math.min(EQ_MAX_DB, Math.max(EQ_MIN_DB, db + step));
            if (next !== db) onBandChange(i, next);
          }}
          style={[
            styles.a11yBand,
            { left: SCOPE_BLEED_X + freqX(band.hz, width) - 22 },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { flexDirection: 'row', gap: TILE_GAP },
  tile: {
    borderRadius: TILE_RADIUS,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 4,
  },
  tileLabel: { fontSize: 13, lineHeight: 18 },
  bars: { flexDirection: 'row', gap: 3 },
  bar: { width: 9, height: 3, borderRadius: 1.5 },
  spark: { flexDirection: 'row', gap: 2, height: 9, alignItems: 'center' },
  sparkColumn: { width: 3, alignItems: 'center' },
  sparkDot: { width: 3, height: 3, borderRadius: 1.5 },
  a11yBand: { position: 'absolute', top: 0, width: 44, height: SCOPE_HEIGHT },
});
