import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { PixelRatio, StyleSheet, Text, View } from 'react-native';

import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  makeMutable,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { useAppTheme, withAlpha } from '@/core';
import { useI18n } from '@/i18n';
import type { DjStage } from '@/lib/autoDj/director';
import {
  DJ_COLUMNS,
  DJ_FAMILIES,
  DJ_ROWS,
  DJ_SETS,
  setNumber,
  type DjSet,
} from '@/lib/autoDj/setLibrary';
import { useDjHoverStore } from '@/store/djHover';
import { CONTINUOUS_CURVE, SHAPE_SM } from '@/ui';

import { usePadShow } from './usePadShow';

// ---------------------------------------------------------------------------
// DJ JUAN'S 70 PADS (Juan picked "Matrix", 2026-12-15). One pad per set: a
// column is a family of effects, a row is how far it goes, calm at the top,
// and the pads themselves get denser on the way down to say so.
//
// Only the playing pad stays lit. What passes through the rest is the light
// show (`usePadShow`), on the beat.
//
// A FINGER SLIDES OVER THEM, and lets go on the one it wants (Juan,
// 2026-12-15): they swell under it, and the screen names the one it is over.
// A plain tap is the same gesture, only shorter.
//
// MONOCHROME, like juanevillam.com: the playing pad is the ink itself, and
// nothing on the grid is a colour.
// ---------------------------------------------------------------------------

/** Between two pads, as a share of nothing: a fixed hairline of ground. */
const PAD_GAP = 4;
/**
 * The least a row of pads takes, gap included. Where the screen has more they
 * share it; where it has less they keep this and the sheet scrolls.
 */
const ROW_MIN = 38;
/** Shorter than this, the pads scroll. */
export const GRID_MIN_HEIGHT = ROW_MIN * DJ_ROWS;
/** A pad's own fill, calmest row to wildest. */
const FILL = { from: 0.05, to: 0.17 };
/** The ink of the numbers and the column heads. */
const NUMBER_ALPHA = 0.95;
const HEAD_REST_ALPHA = 0.6;

/** A lit pad's light, at most: past this its number stops reading. */
const BRIGHTEST = { dark: 0.47, light: 0.38 };
/**
 * UNDER THE FINGER the pads swell like the Mac's Dock: the one touched most,
 * its neighbours less, all of them making room. In pads' own sizes.
 */
const LENS = { grow: 0.62, push: 0.34, reach: 2.2 };
/** How long a finger rests, and how far it sets off, before the lens opens. */
const REST_MS = 110;
const SET_OFF = 8;
/** How lit by the finger a pad is when it is the one under it. */
const UNDER = 0.4;
const PIXELS = PixelRatio.get();

const cellOf = (id: number) =>
  ({
    position: 'absolute',
    left: `${(((id - 1) % DJ_COLUMNS) / DJ_COLUMNS) * 100}%`,
    top: `${(Math.floor((id - 1) / DJ_COLUMNS) / DJ_ROWS) * 100}%`,
    width: `${100 / DJ_COLUMNS}%`,
    height: `${100 / DJ_ROWS}%`,
    padding: PAD_GAP / 2,
  }) as const;

/**
 * What one pad is told about a finger: how near it is, 1 under it to 0 at
 * `LENS.reach`, and how far to move out of its way, in points.
 *
 * A PAD HEARS ONLY WHAT IS ITS OWN. Reading the finger directly, all 70 worked
 * out their place on every frame of a slide to learn that nothing had changed,
 * and a fast one fell behind (Juan, on his iPhone 15, 2026-12-15). One reaction
 * does it for them, and writes to the dozen or so pads it concerns. The reach
 * ENDS, smoothly, for the same reason: a curve that never quite gets to zero
 * concerns them all.
 */
type Touch = { near: number; right: number; down: number };
const AWAY: Touch = { near: 0, right: 0, down: 0 };

/** How lit the finger makes a pad: the one it is on is all but the ink. */
const touched = (near: number): number => {
  'worklet';
  return near * near * near * near;
};

const Pad = memo(function Pad({
  kick,
  light,
  onPick,
  set,
  state,
  touch,
}: {
  set: DjSet;
  state: 'on' | 'next' | 'off';
  /** The show: how lit this pad is. */
  light: SharedValue<number>;
  /** The beat's jump: the playing pad's, and a still one for the rest. */
  kick: SharedValue<number>;
  touch: SharedValue<Touch>;
  onPick: (id: number) => void;
}) {
  const { t } = useI18n();
  const { colors, scheme } = useAppTheme();
  const heat = (set.heat - 1) / (DJ_ROWS - 1);
  const on = state === 'on';
  const most = BRIGHTEST[scheme];
  const ground = colors.background;
  const ink = on
    ? colors.background
    : withAlpha(colors.onSurface, NUMBER_ALPHA);

  // THE PLATE SWELLS AND THE NUMBER NEVER DOES. A scaled view is its picture
  // scaled, so a number that grew with its pad went soft, whatever size it was
  // drawn at (Juan, twice, 2026-12-15). The pad only MOVES, in whole pixels;
  // the one under the finger shows a second number, drawn at the larger size.
  const placeStyle = useAnimatedStyle(() => {
    const { down, near, right } = touch.value;
    return {
      transform: [
        { translateX: Math.round(right * PIXELS) / PIXELS },
        { translateY: Math.round(down * PIXELS) / PIXELS },
      ],
      zIndex: near ? 2 + Math.round(near * 20) : on ? 1 : 0,
    };
  });
  const plateStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + kick.value + LENS.grow * touch.value.near }],
  }));
  const numberStyle = useAnimatedStyle(() => ({
    opacity: touched(touch.value.near) > UNDER ? 0 : 1,
  }));
  const grownStyle = useAnimatedStyle(() => ({
    opacity: touched(touch.value.near) > UNDER ? 1 : 0,
  }));
  const lightStyle = useAnimatedStyle(() => ({
    opacity: Math.min(
      1,
      Math.min(most, light.value * most) + touched(touch.value.near),
    ),
  }));

  return (
    <Animated.View
      accessible
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={t('player.dj.pad')
        .replace('{n}', String(set.id))
        .replace('{name}', set.name)
        .replace('{family}', t(`player.dj.family.${set.family}`))}
      // The touch is the whole grid's; VoiceOver's double tap is the pad's.
      onAccessibilityTap={() => onPick(set.id)}
      style={[cellOf(set.id), placeStyle]}
    >
      <Animated.View
        style={[
          styles.pad,
          {
            // Opaque, so a swollen pad covers its neighbours.
            backgroundColor: on ? colors.onSurface : colors.sheet,
            borderColor:
              state === 'next' ? colors.onSurfaceMuted : 'transparent',
          },
          plateStyle,
        ]}
      >
        {on ? null : (
          <>
            <View
              style={[
                styles.fill,
                {
                  backgroundColor: withAlpha(
                    colors.onSurface,
                    FILL.from + (FILL.to - FILL.from) * heat,
                  ),
                },
              ]}
            />
            <Animated.View
              style={[
                styles.fill,
                { backgroundColor: colors.onSurface },
                lightStyle,
              ]}
            />
          </>
        )}
      </Animated.View>
      <View style={styles.numbers}>
        <Animated.Text
          allowFontScaling={false}
          style={[styles.padNumber, { color: ink }, numberStyle]}
        >
          {setNumber(set.id)}
        </Animated.Text>
      </View>
      <View style={styles.numbers}>
        <Animated.Text
          allowFontScaling={false}
          style={[
            styles.padNumber,
            styles.padNumberGrown,
            // Dark on the pad the finger is on, as on the one that plays.
            { color: ground },
            grownStyle,
          ]}
        >
          {setNumber(set.id)}
        </Animated.Text>
      </View>
    </Animated.View>
  );
});

/** What each column is built on. Stays put while the pads scroll. */
export function DjFamilyHeads({ shown }: { shown: number | null }) {
  const hover = useDjHoverStore(s => s.id);
  const active = hover ?? shown;
  const { t } = useI18n();
  const { colors } = useAppTheme();
  return (
    <View style={styles.families}>
      {DJ_FAMILIES.map((family, column) => (
        <Text
          key={family}
          allowFontScaling={false}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.family,
            {
              // The playing set's own column is the one in full ink.
              color: withAlpha(
                colors.onSurface,
                active === null || (active - 1) % DJ_COLUMNS === column
                  ? NUMBER_ALPHA
                  : HEAD_REST_ALPHA,
              ),
            },
          ]}
        >
          {t(`player.dj.family.${family}`).toUpperCase()}
        </Text>
      ))}
    </View>
  );
}

export function DjPadGrid({
  active,
  cursor,
  next,
  onHover,
  onPick,
  picks,
  playing,
  scrolls,
  stage,
}: {
  /** The set that is playing. */
  active: number | null;
  /** Where a shuffle's light is, while it runs. */
  cursor: number | null;
  /** The set the next song brings, in All Sounds. */
  next: number | null;
  /** The pad under a finger that has not let go, or null. */
  onHover: (id: number | null) => void;
  onPick: (id: number) => void;
  /** How many times a pad has been picked. */
  picks: number;
  playing: boolean;
  /** Whether the grid is taller than its room, and scrolls in it. */
  scrolls: boolean;
  /** The part of the song he is on. */
  stage: DjStage | null;
}) {
  const reduceMotion = useReducedMotion();
  /** The show waits while a finger chooses: one thing moves at a time. */
  const choosing = useDjHoverStore(s => s.id !== null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(
    null,
  );
  const [lights] = useState(() => DJ_SETS.map(() => makeMutable(0)));
  const [touches] = useState(() => DJ_SETS.map(() => makeMutable(AWAY)));
  const kick = usePadShow({
    active,
    box,
    lights,
    live: cursor === null && !reduceMotion,
    picks,
    playing: playing && !choosing,
    stage,
  });
  const still = useSharedValue(0);

  // THE LENS: where the finger is, and how far it has opened.
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const open = useSharedValue(0);
  const width = useSharedValue(1);
  const height = useSharedValue(1);
  useAnimatedReaction(
    () => ({ at: open.value, px: x.value, py: y.value }),
    ({ at, px, py }) => {
      const w = width.value / DJ_COLUMNS;
      const h = height.value / DJ_ROWS;
      for (let i = 0; i < touches.length; i += 1) {
        const touch = touches[i];
        const right = ((i % DJ_COLUMNS) + 0.5) * w - px;
        const down = (Math.floor(i / DJ_COLUMNS) + 0.5) * h - py;
        const far =
          ((right / w) ** 2 + (down / h) ** 2) / (LENS.reach * LENS.reach);
        if (at < 0.002 || far >= 1) {
          if (touch.value.near) touch.value = AWAY;
          continue;
        }
        const near = at * (1 - far) * (1 - far);
        touch.value = {
          near,
          right: right * LENS.push * near,
          down: down * LENS.push * near,
        };
      }
    },
  );
  /** The pad under the finger, 0 for none. */
  const under = useSharedValue(0);

  // THE LAST PAD ONLY, once a frame: a fast finger crosses several in one, and
  // naming each in turn is what fell behind.
  const hovered = useRef<{ id: number | null; frame: number }>({
    id: null,
    frame: 0,
  });
  const hover = useCallback(
    (id: number | null) => {
      const now = hovered.current;
      now.id = id;
      if (now.frame) return;
      now.frame = requestAnimationFrame(() => {
        now.frame = 0;
        onHover(now.id);
      });
    },
    [onHover],
  );
  useEffect(() => {
    const now = hovered.current;
    return () => cancelAnimationFrame(now.frame);
  }, []);

  const gesture = useMemo(() => {
    const at = (px: number, py: number) => {
      'worklet';
      const column = Math.floor((px / width.value) * DJ_COLUMNS);
      const row = Math.floor((py / height.value) * DJ_ROWS);
      return column < 0 || column >= DJ_COLUMNS || row < 0 || row >= DJ_ROWS
        ? 0
        : row * DJ_COLUMNS + column + 1;
    };
    const move = (px: number, py: number) => {
      'worklet';
      x.value = px;
      y.value = py;
      const id = at(px, py);
      if (id === under.value) return;
      under.value = id;
      runOnJS(hover)(id || null);
    };
    const start = (px: number, py: number) => {
      'worklet';
      under.value = 0;
      move(px, py);
      if (!reduceMotion) {
        open.value = withSpring(1, { damping: 20, mass: 0.4, stiffness: 320 });
      }
    };
    const end = (picked: boolean) => {
      'worklet';
      const id = under.value;
      under.value = 0;
      open.value = withTiming(0, { duration: 240 });
      runOnJS(hover)(null);
      if (picked && id) runOnJS(onPick)(id);
    };
    // THE FIRST MOVE SAYS WHOSE TOUCH IT IS (Juan, 2026-12-15). The grid is most
    // of the sheet, and it used to take every touch the moment it landed, so
    // the sheet could only be pulled closed from its top: out of a thumb's
    // reach on a large phone. Now a pull straight DOWN is left to the sheet,
    // from any pad. The lens opens for a finger that RESTS, or that sets off
    // any other way; once open it follows everywhere, down too.
    const follow = (pan: ReturnType<typeof Gesture.Pan>) =>
      pan
        .maxPointers(1)
        .onStart(e => {
          start(e.x, e.y);
        })
        .onUpdate(e => {
          move(e.x, e.y);
        })
        .onEnd((_, done) => {
          end(done);
        });
    const rested = follow(
      Gesture.Pan().activateAfterLongPress(scrolls ? 180 : REST_MS),
    );
    const sideways = Gesture.Pan().activeOffsetX([-SET_OFF, SET_OFF]);
    const setOff = follow(
      // Where the pads scroll, up and down are the scroll's.
      scrolls
        ? sideways.failOffsetY([-SET_OFF, SET_OFF])
        : sideways.activeOffsetY(-SET_OFF).failOffsetY(SET_OFF),
    );
    const tap = Gesture.Tap()
      .maxDistance(SET_OFF)
      .onEnd(e => {
        under.value = at(e.x, e.y);
        end(true);
      });
    return Gesture.Race(rested, setOff, tap);
  }, [height, hover, onPick, open, reduceMotion, scrolls, under, width, x, y]);

  const lit = cursor ?? active;
  const pads = useMemo(
    () =>
      DJ_SETS.map(set => (
        <Pad
          key={set.id}
          kick={set.id === active ? kick : still}
          light={lights[set.id - 1]}
          touch={touches[set.id - 1]}
          onPick={onPick}
          set={set}
          state={
            set.id === lit
              ? 'on'
              : set.id === next && cursor === null
                ? 'next'
                : 'off'
          }
        />
      )),
    [active, cursor, kick, lights, lit, next, onPick, still, touches],
  );

  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        style={styles.grid}
        onLayout={({ nativeEvent: { layout } }) => {
          width.value = layout.width;
          height.value = layout.height;
          setBox({ width: layout.width, height: layout.height });
        }}
      >
        {pads}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  families: {
    flexDirection: 'row',
    marginBottom: 4,
    marginHorizontal: -PAD_GAP / 2,
  },
  family: {
    flex: 1,
    fontSize: 10,
    lineHeight: 14,
    paddingHorizontal: 1,
    textAlign: 'center',
  },
  // Out by half a gap, so the outer pads' edges are the content box's.
  grid: {
    flexGrow: 1,
    margin: -PAD_GAP / 2,
    minHeight: GRID_MIN_HEIGHT,
  },
  // Out over the pad's border too, and clipped to its corner.
  fill: { bottom: -1, left: -1, position: 'absolute', right: -1, top: -1 },
  pad: {
    ...CONTINUOUS_CURVE,
    alignItems: 'center',
    borderRadius: SHAPE_SM,
    borderWidth: 1,
    borderColor: 'transparent',
    flex: 1,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  // Over the pad, and wider than it: the grown number needs the room.
  numbers: {
    alignItems: 'center',
    bottom: 0,
    justifyContent: 'center',
    left: -10,
    position: 'absolute',
    right: -10,
    top: 0,
  },
  padNumberGrown: { fontSize: 19, lineHeight: 24 },
  padNumber: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    fontWeight: '500',
    lineHeight: 16,
  },
});
