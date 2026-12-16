import { useCallback, useEffect, useRef, useState } from 'react';

import { AccessibilityInfo, ScrollView, StyleSheet, View } from 'react-native';

import { Picker, Text as SwiftUIText } from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  controlSize,
  pickerStyle,
  tag,
} from '@expo/ui/swift-ui/modifiers';
import { Stack, router } from 'expo-router';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DjFamilyHeads, DjPadGrid } from '@/components/player/DjPadGrid';
import { SheetScreen } from '@/components/ui/SheetScreenIos';
import { SKELETON_DELAY_MS } from '@/components/ui/Skeleton';
import { Text } from '@/components/ui/Text';
import { SCREEN_PADDING, useAppTheme } from '@/core';
import { useI18n } from '@/i18n';
import type { EffectLevel } from '@/lib/audioEngine';
import { GRID_MIN_HEIGHT } from '@/lib/autoDj/pads';
import {
  ACTIVE_AUTO_DJ_MODES,
  isActiveAutoDjMode,
  type DjState,
} from '@/lib/autoDj/plan';
import { DJ_SETS, djSet, sceneRate, setNumber } from '@/lib/autoDj/setLibrary';
import { sweepPath, sweepTimes } from '@/lib/autoDj/stage';
import { haptics } from '@/lib/haptics';
import { useAutoDjStore } from '@/store/autoDj';
import { useDjHoverStore } from '@/store/djHover';
import { usePlayerStore } from '@/store/player';
import { styleLabel } from '@/store/shaper';
import {
  CARD_RADIUS,
  CONTINUOUS_CURVE,
  HeaderGlyphButtonIos,
  HeaderGlyphGroupIos,
  SHEET_CONTENT_TOP,
  SwiftUIHost,
} from '@/ui';

// iOS-only route: DJ JUAN'S OWN SCREEN (Juan, 2026-12-15: "I want DJ Juan to
// be like in other UI... very cybernetic or futuristic, just like my
// website"). He used to be a menu on the Shape sheet, mixing by moving that
// sheet's controls in front of you; here you see the SET he is playing and
// what he is doing with it, and never a slider.
//
//   The readout — the set's number and name, the tempo as heard, and what is
//     on right now. A countdown to the next part stood here for a day; Juan
//     did not want it.
//   The pads — all 70 sets (`DjPadGrid`). Tapping one plays it, on the beat.
//   This Sound or All Sounds, under the grid and the last thing on the screen.
//   The bar — the ✕ leading, Stop and Shuffle trailing.
// On a phone too short for all 70 pads they scroll under the rest, and on every
// other phone nothing scrolls at all.
//
// THE DECK'S CONTROLS ARE THE PLATFORM'S OWN, and so is the bar over it: the
// futurism is in the pads and the numerals, where nothing has to be learned.

/**
 * As large as his screen's text grows: the pads take what room is left, and a
 * name that ran over two lines pushed the bottom rows off the sheet.
 */
const READOUT_MAX_SCALE = 1.3;

/** A shuffle's light: how many pads it crosses, and for how long. */
const SWEEP_STEPS = 14;
const SWEEP_MS = 900;

/**
 * Between the card, the pads and the control under them: near the 36 Shape has
 * between its cards. At 14 the three ran together (Juan, 2026-12-15).
 */
const BLOCK_GAP = 28;

type Effects = Pick<
  DjState,
  'speed' | 'reverb' | 'echo' | 'bass' | 'eightD'
> & { nextRoom?: EffectLevel };

/** "Ultra Slowed + Reverb" — everything on, by name. */
const effectsLine = (
  t: ReturnType<typeof useI18n>['t'],
  { speed, reverb, echo, bass, eightD, nextRoom = 'off' }: Effects,
): string =>
  [
    speed === 'original' ? null : styleLabel(t, speed),
    reverb === 'off' ? null : t('player.reverb'),
    echo === 'off' ? null : t('player.echo'),
    bass === 'off' ? null : t('player.bassBoost'),
    eightD === 'off' ? null : t('player.eightD'),
    nextRoom === 'off' ? null : t('player.nextRoom'),
  ]
    .filter(Boolean)
    .join(' + ') || t('player.style.original');

/** True once `waiting` has lasted long enough to be worth a word. */
function useLongWait(waiting: boolean): boolean {
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setLong(true), SKELETON_DELAY_MS);
    return () => {
      clearTimeout(timer);
      setLong(false);
    };
  }, [waiting]);
  return long;
}

/**
 * THE LINE AND THE TEMPO BELONG TO THE SET THAT IS NAMED, always: they used
 * to follow the sound, which lands on the next beat, so the name changed and
 * the rest caught up after it (Juan, 2026-12-15). Under a shuffle's light, and
 * before the first beat is read, they are the set's own opening.
 */
function useReadout(shown: number | null, sweeping: boolean) {
  const { t } = useI18n();
  const on = useAutoDjStore(s => s.on);
  const mode = useAutoDjStore(s => s.mode);
  const beatS = useAutoDjStore(s => s.stage?.beatS ?? 0);
  const mixing = useAutoDjStore(s => s.stage !== null);
  const look = useAutoDjStore(s => s.look);
  const ready = useAutoDjStore(s => s.ready);
  const total = useAutoDjStore(s => s.total);
  const failed = useAutoDjStore(s => s.status === 'failed');
  const slow = useLongWait(on && !mixing);

  if (shown === null || (!on && !sweeping)) {
    return { line: t('player.dj.idle'), tempo: null };
  }
  const live = mixing && !sweeping ? look : null;
  const { verse } = djSet(shown);
  const bpm = beatS > 0 ? 60 / beatS : 0;
  const tempo = bpm
    ? Math.round(bpm * (live?.rate ?? sceneRate(verse, bpm)))
    : null;
  if (failed && !sweeping) return { line: t('player.dj.unread'), tempo };
  if (slow && !sweeping) {
    return {
      line:
        mode === 'all' && total > 0
          ? t('player.dj.readingLibrary')
              .replace('{ready}', String(ready))
              .replace('{total}', String(total))
          : t('player.dj.readingSound'),
      tempo,
    };
  }
  return { line: effectsLine(t, live ?? verse), tempo };
}

function Readout({
  active,
  cursor,
}: {
  /** The set that is playing. */
  active: number | null;
  /** Where a shuffle's light is. */
  cursor: number | null;
}) {
  const hover = useDjHoverStore(s => s.id);
  const shown = hover ?? cursor ?? active;
  const sweeping = cursor !== null || (hover !== null && hover !== active);
  const { t } = useI18n();
  const { colors } = useAppTheme();
  const { line, tempo } = useReadout(shown, sweeping);
  const figures = {
    color: colors.onSurface,
    fontVariant: ['tabular-nums' as const],
  };
  return (
    <View
      style={[styles.card, styles.info, { backgroundColor: colors.sheetField }]}
    >
      <View style={styles.line}>
        <Text
          doNotTranslate
          maxFontSizeMultiplier={READOUT_MAX_SCALE}
          text={shown === null ? '000' : setNumber(shown)}
          muted={shown === null}
          style={[
            styles.number,
            figures,
            shown === null && { color: colors.onSurfaceMuted },
          ]}
        />
        {/* ONE BASELINE for the name and the tempo, and the pair centred on
            the number: with "BPM" under its figure, the figure rode high. */}
        <View style={styles.title}>
          <Text
            doNotTranslate
            maxFontSizeMultiplier={READOUT_MAX_SCALE}
            numberOfLines={1}
            variant="titleLarge"
            style={styles.name}
            text={shown === null ? t('player.dj.choose') : djSet(shown).name}
          />
          {tempo !== null ? (
            <>
              <Text
                doNotTranslate
                maxFontSizeMultiplier={READOUT_MAX_SCALE}
                variant="titleLarge"
                style={figures}
                text={String(tempo)}
              />
              <Text
                doNotTranslate
                maxFontSizeMultiplier={READOUT_MAX_SCALE}
                muted
                style={styles.unit}
                text="BPM"
              />
            </>
          ) : null}
        </View>
      </View>
      <Text
        doNotTranslate
        maxFontSizeMultiplier={READOUT_MAX_SCALE}
        muted
        numberOfLines={1}
        style={styles.doing}
        text={line}
      />
    </View>
  );
}

export default function DjJuanScreen() {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();

  const on = useAutoDjStore(s => s.on);
  const mode = useAutoDjStore(s => s.mode);
  const setId = useAutoDjStore(s => s.setId);
  const stage = useAutoDjStore(s => s.stage);
  const playSet = useAutoDjStore(s => s.playSet);
  const shuffle = useAutoDjStore(s => s.shuffle);
  const setMode = useAutoDjStore(s => s.setMode);
  const stop = useAutoDjStore(s => s.stop);

  const playing = usePlayerStore(s => s.playing);

  /** The pad a running shuffle is over, or null. */
  const [cursor, setCursor] = useState<number | null>(null);
  const sweep = useRef<ReturnType<typeof setTimeout>[]>([]);
  const endSweep = useCallback(() => {
    sweep.current.forEach(clearTimeout);
    sweep.current = [];
    setCursor(null);
  }, []);
  useEffect(() => () => sweep.current.forEach(clearTimeout), []);

  // Kept out of this component's state: see `store/djHover.ts`.
  const onHover = useCallback((id: number | null) => {
    if (id !== null) haptics.slide();
    useDjHoverStore.setState({ id });
  }, []);
  useEffect(() => () => useDjHoverStore.setState({ id: null }), []);
  /** A phone too short for all the pads: they scroll. */
  const [scrolls, setScrolls] = useState(false);
  const [picks, setPicks] = useState(0);
  // SPOKEN, because what changes is at the other end of the screen.
  const say = useCallback(
    (id: number) => {
      const { family, name } = djSet(id);
      AccessibilityInfo.announceForAccessibility(
        t('player.dj.pad')
          .replace('{n}', String(id))
          .replace('{name}', name)
          .replace('{family}', t(`player.dj.family.${family}`)),
      );
    },
    [t],
  );
  const onPick = useCallback(
    (id: number) => {
      say(id);
      endSweep();
      haptics.dragMove();
      setPicks(n => n + 1);
      playSet(id);
    },
    [endSweep, playSet, say],
  );

  const onShuffle = () => {
    endSweep();
    // The set is chosen and on its way at once; the light only catches up.
    const id = shuffle();
    say(id);
    if (reduceMotion) {
      haptics.selection();
      return;
    }
    const path = sweepPath(id, DJ_SETS.length, SWEEP_STEPS, Math.random);
    setCursor(path[0]);
    sweep.current = sweepTimes(SWEEP_STEPS, SWEEP_MS).map((ms, i) =>
      setTimeout(() => {
        const landed = i === SWEEP_STEPS - 1;
        setCursor(landed ? null : path[i + 1]);
        if (landed) haptics.selection();
      }, ms),
    );
  };

  const active = on ? setId : null;
  const next =
    on && mode === 'all' && stage?.next && stage.next.setId !== setId
      ? stage.next.setId
      : null;

  return (
    <SheetScreen>
      {/* SHUFFLE AND STOP ARE THE BAR'S (Juan, 2026-12-15: under the grid they
          were too much, and cut it off from the sheet's own edge). The bar is
          Clips': the ✕ leads and the actions trail in one pill, the main one
          outermost. Stop keeps its place while he is off, dimmed, so the bar
          never re-flows. */}
      <Stack.Screen
        options={{
          headerLeft: () => (
            <HeaderGlyphButtonIos
              systemName="xmark"
              label={t('common.close')}
              onPress={() => router.back()}
            />
          ),
          headerRight: () => (
            <HeaderGlyphGroupIos
              glyphs={[
                {
                  systemName: 'stop.fill',
                  label: t('player.dj.stop'),
                  onPress: () => stop({ restore: true }),
                  disabled: !on,
                  size: 20,
                },
                {
                  systemName: 'shuffle',
                  label: t('player.dj.shuffle'),
                  onPress: onShuffle,
                },
              ]}
            />
          ),
        }}
      />
      {/* Above the scroll, so the set that plays is named wherever it is. */}
      <View style={styles.head}>
        <Readout active={active} cursor={cursor} />
        <DjFamilyHeads shown={cursor ?? active} />
      </View>
      {/* A VIEW OF ITS OWN, NEVER COLLAPSED. react-native-screens looks for a
          ScrollView among a form sheet's first views and stretches the one it
          finds over the whole sheet; here that blanked the pads. */}
      <View collapsable={false} style={styles.scroll}>
        <ScrollView
          alwaysBounceVertical={false}
          contentContainerStyle={styles.content}
          contentInsetAdjustmentBehavior="never"
          onLayout={({ nativeEvent: { layout } }) =>
            setScrolls(layout.height - BLOCK_GAP < GRID_MIN_HEIGHT)
          }
          showsVerticalScrollIndicator={false}
          // A pad swells past the edge of the grid.
          style={[styles.scroll, !scrolls && styles.open]}
        >
          <DjPadGrid
            active={active}
            cursor={cursor}
            next={next}
            onHover={onHover}
            onPick={onPick}
            picks={picks}
            playing={playing}
            scrolls={scrolls}
            stage={stage}
          />
        </ScrollView>
      </View>
      <View
        style={[styles.deck, { paddingBottom: Math.max(insets.bottom, 16) }]}
      >
        <SwiftUIHost style={styles.modes}>
          <Picker
            selection={mode}
            onSelectionChange={key => {
              if (isActiveAutoDjMode(key)) setMode(key);
            }}
            modifiers={[
              pickerStyle('segmented'),
              controlSize('large'),
              accessibilityLabel(t('player.autoDj')),
            ]}
          >
            {ACTIVE_AUTO_DJ_MODES.map(m => (
              <SwiftUIText key={m} modifiers={[tag(m)]}>
                {t(`player.dj.mode.${m}`)}
              </SwiftUIText>
            ))}
          </Picker>
        </SwiftUIHost>
      </View>
    </SheetScreen>
  );
}

// WHAT IS PLAYING IS ON A CARD, the sheet's own grouped one, as the trophies'
// summary is (Juan, 2026-12-15: loose on the sheet it looked thrown in). The
// control under the pads is not: nothing in the app puts a card round one
// control, and it has its own track. Dividers were tried first and turned down.
const styles = StyleSheet.create({
  card: { ...CONTINUOUS_CURVE, borderRadius: CARD_RADIUS },
  content: {
    flexGrow: 1,
    paddingBottom: BLOCK_GAP,
    paddingHorizontal: SCREEN_PADDING,
  },
  deck: { paddingHorizontal: SCREEN_PADDING },
  info: { paddingBottom: 14, paddingHorizontal: 20, paddingTop: 12 },
  doing: { marginTop: 4 },
  head: {
    gap: BLOCK_GAP,
    paddingBottom: 4,
    paddingHorizontal: SCREEN_PADDING,
    paddingTop: SHEET_CONTENT_TOP,
  },
  line: { alignItems: 'center', flexDirection: 'row', gap: 12 },
  modes: { height: 50 },
  name: { flex: 1, fontWeight: '600' },
  number: { fontSize: 44, fontWeight: '600', lineHeight: 48 },
  open: { overflow: 'visible' },
  scroll: { flex: 1 },
  title: { alignItems: 'baseline', flex: 1, flexDirection: 'row' },
  unit: { marginLeft: 5 },
});
