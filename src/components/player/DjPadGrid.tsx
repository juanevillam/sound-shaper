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
  AWAY,
  BRIGHTEST,
  GRID_MIN_HEIGHT,
  HEAD_REST_ALPHA,
  LENS,
  LENS_CLOSE_MS,
  LENS_SPRING,
  NUMBER_ALPHA,
  PAD_GAP,
  markOn,
  padAt,
  padFill,
  REST_MS,
  SET_OFF,
  touchOn,
  UNDER,
  type Touch,
} from '@/lib/autoDj/pads';
import { LEVEL, PERSPECTIVE, type Relief } from '@/lib/autoDj/relief';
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
 * A PAD HEARS ONLY WHAT IS ITS OWN. Reading the finger directly, all 70 worked
 * out their place on every frame of a slide to learn that nothing had changed,
 * and a fast one fell behind (Juan, on his iPhone 15, 2026-12-15). One reaction
 * does it for them, and writes to the dozen or so pads it concerns.
 */
const Pad = memo(function Pad({
  kick,
  light,
  onPick,
  relief,
  room,
  set,
  state,
  touch,
}: {
  set: DjSet;
  /** `kept`: it plays, but somebody is choosing another, and one is lit. */
  state: 'on' | 'kept' | 'next' | 'off';
  /** The show: how lit this pad is. */
  light: SharedValue<number>;
  /** The beat's jump: the playing pad's, and a still one for the rest. */
  kick: SharedValue<number>;
  /** How it stands on the show: `lib/autoDj/relief.ts`. */
  relief: SharedValue<Relief>;
  /** The whole grid's size, which a move is a share of. */
  room: SharedValue<{ width: number; height: number }>;
  touch: SharedValue<Touch>;
  onPick: (id: number) => void;
}) {
  const { t } = useI18n();
  const { colors, scheme } = useAppTheme();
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
    const { lit, near } = touch.value;
    const right =
      touch.value.right + (relief.value.right * room.value.width) / DJ_COLUMNS;
    const down =
      touch.value.down + (relief.value.down * room.value.height) / DJ_ROWS;
    return {
      transform: [
        { translateX: Math.round(right * PIXELS) / PIXELS },
        { translateY: Math.round(down * PIXELS) / PIXELS },
      ],
      // The one it is on over its neighbours, even where they are as near.
      zIndex: near
        ? 2 + Math.round(near * 20) + (lit > UNDER ? 20 : 0)
        : on
          ? 1
          : 0,
    };
  });
  const plateStyle = useAnimatedStyle(() => {
    const { tall, tiltX, tiltY, wide } = relief.value;
    const more = kick.value + LENS.grow * touch.value.near;
    return {
      transform: [
        { perspective: PERSPECTIVE },
        { rotateX: `${tiltX}deg` },
        { rotateY: `${tiltY}deg` },
        { scaleX: wide + more },
        { scaleY: tall + more },
      ],
    };
  });
  const numberStyle = useAnimatedStyle(() => ({
    opacity: touch.value.lit > UNDER ? 0 : 1,
  }));
  const grownStyle = useAnimatedStyle(() => ({
    opacity: touch.value.lit > UNDER ? 1 : 0,
  }));
  const lightStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.min(most, light.value * most) + touch.value.lit),
  }));

  return (
    <Animated.View
      accessible
      accessibilityRole="button"
      accessibilityState={{ selected: on || state === 'kept' }}
      accessibilityLabel={t('player.dj.pad')
        .replace('{n}', String(set.id))
        .replace('{name}', set.name)
        .replace('{family}', t(`player.dj.family.${set.family}`))}
      // The touch is the whole grid's; VoiceOver's double tap is the pad's.
      onAccessibilityTap={() => onPick(set.id)}
      style={[cellOf(set.id), placeStyle]}
    >
      {/* A layer of its own, flat: tilted beside the number, half the plate
          came nearer than it and cut the digits. */}
      <View collapsable={false} style={styles.ground}>
        <Animated.View
          style={[
            styles.pad,
            {
              // Opaque, so a swollen pad covers its neighbours.
              backgroundColor: on ? colors.onSurface : colors.sheet,
              borderColor:
                state === 'kept'
                  ? colors.onSurface
                  : state === 'next'
                    ? colors.onSurfaceMuted
                    : 'transparent',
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
                      padFill(set.heat),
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
      </View>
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
    // Each pad says its own family.
    <View accessibilityElementsHidden style={styles.families}>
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
  const { scheme } = useAppTheme();
  const reduceMotion = useReducedMotion();
  /** The show waits while a finger chooses: one thing moves at a time. */
  const choosing = useDjHoverStore(s => s.id !== null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(
    null,
  );
  const [lights] = useState(() => DJ_SETS.map(() => makeMutable(0)));
  const [touches] = useState(() => DJ_SETS.map(() => makeMutable(AWAY)));
  const [reliefs] = useState(() => DJ_SETS.map(() => makeMutable(LEVEL)));
  const room = useSharedValue({ width: 1, height: 1 });
  const kick = usePadShow({
    active,
    box,
    lights,
    live: cursor === null && !reduceMotion,
    picks,
    playing: playing && !choosing,
    reliefs,
    scheme,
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
      for (let i = 0; i < touches.length; i += 1) {
        const touch = touches[i];
        const now = reduceMotion
          ? at && markOn(i, px, py, width.value, height.value)
          : touchOn(i, px, py, at, width.value, height.value);
        if (now) touch.value = now;
        else if (touch.value.near || touch.value.lit) touch.value = AWAY;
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
      return padAt(px, py, width.value, height.value);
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
      open.value = reduceMotion ? 1 : withSpring(1, LENS_SPRING);
    };
    const end = (picked: boolean) => {
      'worklet';
      const id = under.value;
      under.value = 0;
      open.value = reduceMotion
        ? 0
        : withTiming(0, { duration: LENS_CLOSE_MS });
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
      Gesture.Pan().activateAfterLongPress(
        scrolls ? REST_MS.scrolling : REST_MS.still,
      ),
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
          relief={reliefs[set.id - 1]}
          room={room}
          touch={touches[set.id - 1]}
          onPick={onPick}
          set={set}
          state={
            set.id === lit
              ? choosing
                ? 'kept'
                : 'on'
              : set.id === next && cursor === null
                ? 'next'
                : 'off'
          }
        />
      )),
    [
      active,
      choosing,
      cursor,
      kick,
      lights,
      lit,
      next,
      onPick,
      reliefs,
      room,
      still,
      touches,
    ],
  );

  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        style={styles.grid}
        onLayout={({ nativeEvent: { layout } }) => {
          width.value = layout.width;
          height.value = layout.height;
          const size = { width: layout.width, height: layout.height };
          room.value = size;
          setBox(size);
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
  ground: { flex: 1 },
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
