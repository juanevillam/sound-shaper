import { useEffect, useState, type ReactElement } from 'react';

import {
  HStack,
  Picker,
  RNHostView,
  Section,
  Slider,
  Spacer,
  Text as SwiftUIText,
  Toggle,
  VStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  accessibilityValue,
  animation,
  Animation,
  font,
  foregroundStyle,
  frame,
  listRowSeparator,
  monospacedDigit,
  pickerStyle,
  tag,
  tint,
} from '@expo/ui/swift-ui/modifiers';

import {
  cellWidthOf,
  INSPECTOR_KEYS,
  ScopeRowIos,
  ShapeTilesIos,
  TILE_STRIP_HEIGHT,
  useScopeWidth,
  type InspectorKey,
  type Tile,
} from '@/components/player/ShapeInspectorIos';
import {
  bassBoostDb,
  BassBoostScope,
  EchoScope,
  EightDScope,
  echoTapDb,
  EqScope,
  eqExtremeDb,
  formatSignedDb,
  nextRoom1kDb,
  NextRoomScope,
  reverbDecayLabel,
  ReverbScope,
} from '@/components/player/ShapeScopesIos';
import { SheetScreen } from '@/components/ui/SheetScreenIos';
import { SKELETON_DELAY_MS } from '@/components/ui/Skeleton';
import { useAppTheme } from '@/core';
import { useDelayedShow } from '@/hooks/useDelayedShow';
import { asLevel, useShapeHand } from '@/hooks/useShapeHand';
import { useI18n } from '@/i18n';
import {
  EFFECT_LEVELS,
  EQ_BANDS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  type EffectLevel,
} from '@/lib/audioEngine';
import { AUTO_DJ_MODES, isAutoDjMode, type DjFocus } from '@/lib/autoDj/plan';
import {
  lastStopOf,
  RATE_RANGE,
  rateLabel,
  rateToStop,
  stopToRate,
} from '@/lib/player';
import { EIGHT_D_LEVELS } from '@/lib/shapeDsp';
import { type ShapeEffect } from '@/lib/shapeEffects';
import {
  isStyleId,
  isStyleIntensity,
  STYLE_IDS,
  STYLE_INTENSITIES,
} from '@/lib/styles';
import { knownBpm } from '@/lib/styleTempo';
import { track } from '@/services/firebase/analytics';
import { autoDjModeLabel, useAutoDjStore } from '@/store/autoDj';
import { usePlayerStore } from '@/store/player';
import {
  EQ_PRESETS,
  levelLabel as shaperLevelLabel,
  presetLabel,
  styleLabel,
  useShaperStore,
} from '@/store/shaper';
import { FormValueRowIos, SheetFormBodyIos } from '@/ui';

// iOS-only route: every sound-shaping control on one sheet (Juan,
// 2026-12-14). Only the Equalizer's rows are tall enough to scroll it.
//
//   Style + Intensity — one pick that sets several controls, so it leads.
//     Intensity is shown only while a Style is on.
//   Playback Speed + Preserve Pitch — one card: the switch only decides what
//     changing the speed does.
//   THE INSPECTOR — a bar of tabs, one per effect, over the selected one's
//     rows: its live scope, its control, and what it does as the footer. The
//     Equalizer has the presets and five sliders, one per band. See
//     `ShapeInspectorIos` for what this replaced.
//   DJ Juan — still here until it has its own surface. While it mixes, the
//     inspector follows whatever it is moving.
//
// NOTHING HERE COMMITS, which is why the sheet has no bar action of its own and
// inherits the family's plain close glyph from `IOS_FORM_SHEETS`. Every control
// takes effect on the live audio graph as you move it.

/** The Style row's tag for no Style; never a real Style id. */
const ORIGINAL_TAG = 'original';
/** The Style row's tag for a Style taken apart by hand. */
const CUSTOM_TAG = 'custom';
/** The Presets row's tag for a hand-shaped curve; never a real preset key. */
const CUSTOM_PRESET_TAG = 'custom';

/**
 * THE INTENSITY ROW SLIDES IN AND OUT, as Settings reveals a row under a
 * switch; stepping it in read as too sudden (Juan, 2026-12-15). `smooth` is
 * SwiftUI's own no-bounce spring. The inspector's tab switch does NOT
 * animate — see that section.
 */
const SHEET_MOTION = Animation.smooth({ duration: 0.3 });

/** The band's label column and its value column, so all five sliders align. */
const EQ_BAND_LABEL_WIDTH = 56;
const EQ_BAND_VALUE_WIDTH = 48;

/** Which tile shows what DJ Juan is moving; speed and pitch have none. */
const DJ_FOCUS_TILE: Partial<Record<DjFocus, InspectorKey>> = {
  presets: 'eq',
  eq: 'eq',
  echo: 'echo',
  nextRoom: 'nextRoom',
};

/**
 * HOW FAR THE FIRST READ OF THE LIBRARY HAS GOT — after the standard loading
 * delay, never before. Once the library has been read, switching Auto DJ on
 * only reloads what is cached, which finishes inside that window; shown at
 * once, the row flashed in and out (Juan, on device, 2026-11-04). Mounted
 * only while reading, so the delay counts from the switch, not the sheet.
 */
function DjProgressRow(props: Parameters<typeof FormValueRowIos>[0]) {
  const show = useDelayedShow(SKELETON_DELAY_MS);
  return show ? <FormValueRowIos {...props} /> : null;
}

function ShaperSheetScreen() {
  const { t, locale } = useI18n();
  const scopeWidth = useScopeWidth();
  const cellWidth = cellWidthOf(scopeWidth);
  const { colors } = useAppTheme();
  const { byHand, ownedByStyle } = useShapeHand();

  useEffect(() => {
    track({ name: 'open_shape' });
  }, []);

  const playing = usePlayerStore(s => s.playing);
  const rate = usePlayerStore(s => s.rate);
  const setRate = usePlayerStore(s => s.setRate);
  const keepPitch = usePlayerStore(s => s.keepPitch);
  const setKeepPitch = usePlayerStore(s => s.setKeepPitch);

  const gains = useShaperStore(s => s.gains);
  const setBandGain = useShaperStore(s => s.setBandGain);
  const activePreset = useShaperStore(s => s.activePreset);
  const applyPreset = useShaperStore(s => s.applyPreset);
  const levels: Record<ShapeEffect, EffectLevel> = {
    echo: useShaperStore(s => s.echo),
    reverb: useShaperStore(s => s.reverb),
    bassBoost: useShaperStore(s => s.bass),
    eightD: useShaperStore(s => s.eightD),
    nextRoom: useShaperStore(s => s.nextRoom),
  };
  const setEcho = useShaperStore(s => s.setEcho);
  const setReverb = useShaperStore(s => s.setReverb);
  const setBass = useShaperStore(s => s.setBass);
  const setEightD = useShaperStore(s => s.setEightD);
  const setNextRoom = useShaperStore(s => s.setNextRoom);
  const style = useShaperStore(s => s.style);
  const styleIntensity = useShaperStore(s => s.styleIntensity);
  const applyStyle = useShaperStore(s => s.applyStyle);
  const setStyleIntensity = useShaperStore(s => s.setStyleIntensity);

  const djOn = useAutoDjStore(s => s.on);
  const djMode = useAutoDjStore(s => s.mode);
  const djFocus = useAutoDjStore(s => s.focus);
  const djReady = useAutoDjStore(s => s.ready);
  const djTotal = useAutoDjStore(s => s.total);
  const setDjMode = useAutoDjStore(s => s.setMode);

  /** The tile the card shows. The Equalizer first: it is the one most used. */
  const [selected, setSelected] = useState<InspectorKey>('eq');

  // WHILE DJ JUAN MIXES, THE CARD SHOWS WHAT IT IS MOVING — the job the
  // sheet's auto-scroll used to do, without moving anything.
  useEffect(() => {
    if (!djOn || !djFocus) return;
    const tile = DJ_FOCUS_TILE[djFocus];
    if (tile) setSelected(tile);
  }, [djOn, djFocus]);

  const pickStyle = (key: unknown) => {
    if (key === ORIGINAL_TAG) {
      byHand(applyStyle)(null);
      return;
    }
    if (!isStyleId(key)) return;
    const current = usePlayerStore.getState().current;
    // The playing sound's tempo when it is already known, so the Style lands
    // fitted; otherwise `StyleDirector` refits it the moment it is read.
    byHand(applyStyle)(key, current ? knownBpm(current.id) : null);
  };

  const djProgress = t('player.autoDjProgress')
    .replace('{ready}', String(djReady))
    .replace('{total}', String(djTotal));

  const effects: Record<
    ShapeEffect,
    {
      label: string;
      description: string;
      meta: (level: EffectLevel) => string;
      scope: (level: EffectLevel) => ReactElement;
      set: (level: EffectLevel) => void;
    }
  > = {
    echo: {
      label: t('player.echo'),
      description: t('player.echoDescription'),
      meta: level => formatSignedDb(echoTapDb(level), locale),
      scope: level => (
        <EchoScope level={level} playing={playing} width={scopeWidth} />
      ),
      set: byHand(setEcho),
    },
    reverb: {
      label: t('player.reverb'),
      description: t('player.reverbDescription'),
      meta: level => reverbDecayLabel(level, locale),
      scope: level => (
        <ReverbScope level={level} playing={playing} width={scopeWidth} />
      ),
      // AN ADD-ON: it stacks on the Style and never turns it to Custom.
      set: byHand(setReverb),
    },
    bassBoost: {
      label: t('player.bassBoost'),
      description: t('player.bassBoostDescription'),
      meta: level => formatSignedDb(bassBoostDb(level), locale),
      scope: level => (
        <BassBoostScope level={level} playing={playing} width={scopeWidth} />
      ),
      set: byHand(setBass),
    },
    eightD: {
      label: t('player.eightD'),
      description: t('player.eightDDescription'),
      meta: level =>
        level === 'off'
          ? ''
          : t('player.eightDLap').replace(
              '{seconds}',
              String(EIGHT_D_LEVELS[level].periodSeconds),
            ),
      scope: level => (
        <EightDScope level={level} playing={playing} width={scopeWidth} />
      ),
      set: byHand(setEightD),
    },
    nextRoom: {
      label: t('player.nextRoom'),
      description: t('player.nextRoomDescription'),
      meta: level => formatSignedDb(nextRoom1kDb(level), locale),
      scope: level => (
        <NextRoomScope level={level} playing={playing} width={scopeWidth} />
      ),
      set: byHand(setNextRoom),
    },
  };

  const presetSummary =
    presetLabel(t, activePreset) ?? t('player.shape.custom');
  const levelSummary = (effect: ShapeEffect) => {
    const level = levels[effect];
    return level === 'off'
      ? shaperLevelLabel(t, level)
      : `${shaperLevelLabel(t, level)} · ${effects[effect].meta(level)}`;
  };

  const eqActive = gains.some(g => g !== 0);
  const tiles: Tile[] = INSPECTOR_KEYS.map(key =>
    key === 'eq'
      ? {
          key,
          label: t('player.shape.tiles.eq'),
          a11yLabel: `${t('player.eq.title')}, ${presetSummary}`,
        }
      : {
          key,
          label: t(`player.shape.tiles.${key}`),
          a11yLabel: `${effects[key].label}, ${shaperLevelLabel(t, levels[key])}`,
        },
  );

  const inspectorTitle =
    selected === 'eq' ? t('player.eq.title') : effects[selected].label;
  const inspectorValue =
    selected === 'eq'
      ? eqActive
        ? `${presetSummary} · ${formatSignedDb(eqExtremeDb(gains), locale)}`
        : presetSummary
      : levelSummary(selected);
  const inspectorValueOn =
    selected === 'eq' ? eqActive : levels[selected] !== 'off';

  /**
   * THE OTHER EFFECTS THAT ARE ON, in words under the card (Juan, 2026-12-15).
   * Effects stack, so a forgotten Reverb colours what Bass sounds like, and
   * the tabs say nothing about it: a dot there was turned down, and it only
   * ever said "something". Nothing shows while nothing else is on.
   */
  const alsoOn = INSPECTOR_KEYS.flatMap(key => {
    if (key === selected) return [];
    if (key === 'eq' ? !eqActive : levels[key] === 'off') return [];
    const [name, value] =
      key === 'eq'
        ? [t('player.eq.title'), presetSummary]
        : [effects[key].label, shaperLevelLabel(t, levels[key])];
    return [
      t('player.shape.alsoOnItem')
        .replace('{name}', name)
        .replace('{value}', value),
    ];
  }).join(t('player.shape.alsoOnSeparator'));
  const inspectorDescription =
    selected === 'eq'
      ? t('player.eq.description')
      : effects[selected].description;

  /**
   * MONOCHROME FILLS, the same conversion `PlayerScrubber.ios.tsx` already
   * made. A slider's played portion says the same thing its thumb position
   * says, so the colour there carries nothing — it was blue only because
   * `SheetFormBodyIos` tints the whole `Form` `primary`. Overridden per slider
   * rather than at the Form, because that tint is load-bearing for the menu
   * pickers' VALUES (Apple's own authority: Settings tints Language).
   */
  const sliderInk = [tint(colors.onSurface)];

  /** A section header: its name, and its value right-aligned in digits. */
  const valueHeader = (title: string, value: string, on: boolean) => (
    <HStack>
      <SwiftUIText
        modifiers={[font({ textStyle: 'footnote', weight: 'regular' })]}
      >
        {title}
      </SwiftUIText>
      <Spacer />
      <SwiftUIText
        modifiers={[
          font({ textStyle: 'footnote', weight: 'regular' }),
          monospacedDigit(),
          foregroundStyle(on ? colors.onSurface : colors.onSurfaceMuted),
        ]}
      >
        {value}
      </SwiftUIText>
    </HStack>
  );

  const inspectorScope =
    selected === 'eq' ? (
      <EqScope gains={gains} playing={playing} width={scopeWidth} />
    ) : (
      effects[selected].scope(levels[selected])
    );

  /**
   * THE EQUALIZER IS FIVE NATIVE SLIDERS, AND THE CURVE ONLY SHOWS IT (Juan,
   * 2026-12-15). The curve was the control — drag a point — and a vertical
   * drag inside a sheet is the sheet's own gesture: up scrolled it, down
   * closed it. A `Slider` is horizontal, so the two can never compete, and
   * it is what VoiceOver already knows how to adjust. The points on the
   * curve were the drag handles and went with the drag.
   */
  const bandHz = (hz: number) => (hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`);
  const signedDb = (db: number) => formatSignedDb(db, locale, 0);
  const eqSliderRow = (i: number) => {
    const band = EQ_BANDS[i];
    return (
      // The Form's own divider stands between the bands: without one, the gap
      // a slider needs read as too much white space (Juan, 2026-12-15).
      <HStack key={band.hz} spacing={12}>
        <SwiftUIText
          modifiers={[
            font({ textStyle: 'footnote' }),
            monospacedDigit(),
            foregroundStyle(colors.onSurfaceMuted),
            frame({ width: EQ_BAND_LABEL_WIDTH, alignment: 'leading' }),
          ]}
        >
          {bandHz(band.hz)}
        </SwiftUIText>
        <Slider
          value={gains[i] ?? 0}
          min={EQ_MIN_DB}
          max={EQ_MAX_DB}
          step={1}
          onValueChange={value => {
            const db = Math.round(value);
            if (db !== gains[i]) byHand(setBandGain)(i, db);
          }}
          modifiers={[
            ...sliderInk,
            accessibilityLabel(bandHz(band.hz)),
            accessibilityValue(signedDb(gains[i] ?? 0)),
          ]}
        />
        <SwiftUIText
          modifiers={[
            font({ textStyle: 'footnote' }),
            monospacedDigit(),
            foregroundStyle(
              gains[i] ? colors.onSurface : colors.onSurfaceMuted,
            ),
            frame({ width: EQ_BAND_VALUE_WIDTH, alignment: 'trailing' }),
          ]}
        >
          {signedDb(gains[i] ?? 0)}
        </SwiftUIText>
      </HStack>
    );
  };

  const presetsPicker = (
    <Picker
      label={t('player.shape.presets')}
      selection={activePreset ?? CUSTOM_PRESET_TAG}
      onSelectionChange={key => {
        if (key !== CUSTOM_PRESET_TAG) byHand(applyPreset)(String(key));
      }}
      modifiers={[pickerStyle('menu')]}
    >
      {EQ_PRESETS.map(preset => (
        <SwiftUIText key={preset.i18nKey} modifiers={[tag(preset.i18nKey)]}>
          {presetLabel(t, preset.i18nKey) ?? t('player.eq.presets.flat')}
        </SwiftUIText>
      ))}
      {/* A hand-shaped curve is a value too, listed only while true. */}
      {activePreset === null ? (
        <SwiftUIText modifiers={[tag(CUSTOM_PRESET_TAG)]}>
          {t('player.shape.custom')}
        </SwiftUIText>
      ) : null}
    </Picker>
  );

  /** The control that shares the scope's row: the presets, or the level. */
  const inspectorControl =
    selected === 'eq' ? (
      presetsPicker
    ) : (
      <Picker
        label={effects[selected].label}
        selection={levels[selected]}
        onSelectionChange={key => effects[selected].set(asLevel(key))}
        modifiers={[pickerStyle('segmented')]}
      >
        {EFFECT_LEVELS.map(option => (
          <SwiftUIText key={option} modifiers={[tag(option)]}>
            {shaperLevelLabel(t, option)}
          </SwiftUIText>
        ))}
      </Picker>
    );

  return (
    // `SheetScreen` is the family's full-height sheet root — see its docstring.
    <SheetScreen>
      {/* `fullHeight`: this route is `[1]` in `IOS_FORM_SHEETS`, and the body
          pulls back a different amount there — see `SheetFormBodyIos`. */}
      <SheetFormBodyIos fullHeight>
        {/* STYLE: the one-pick recipes. Intensity appears under it only while
          a Style is on — Original and Custom have no intensity to set, and a
          greyed-out row of levels read as clutter (Juan, 2026-12-14). Custom
          is listed only while it is true, as the Presets row does. */}
        <Section modifiers={[animation(SHEET_MOTION, isStyleId(style))]}>
          <Picker
            label={t('player.style.title')}
            selection={style ?? ORIGINAL_TAG}
            onSelectionChange={pickStyle}
            modifiers={[pickerStyle('menu')]}
          >
            <SwiftUIText modifiers={[tag(ORIGINAL_TAG)]}>
              {styleLabel(t, null)}
            </SwiftUIText>
            {STYLE_IDS.map(id => (
              <SwiftUIText key={id} modifiers={[tag(id)]}>
                {styleLabel(t, id)}
              </SwiftUIText>
            ))}
            {style === 'custom' ? (
              <SwiftUIText modifiers={[tag(CUSTOM_TAG)]}>
                {styleLabel(t, 'custom')}
              </SwiftUIText>
            ) : null}
          </Picker>
          {isStyleId(style) ? (
            <Picker
              label={t('player.style.intensity')}
              selection={styleIntensity}
              onSelectionChange={key => {
                if (isStyleIntensity(key)) byHand(setStyleIntensity)(key);
              }}
              modifiers={[
                pickerStyle('segmented'),
                accessibilityLabel(t('player.style.intensity')),
              ]}
            >
              {STYLE_INTENSITIES.map(level => (
                <SwiftUIText key={level} modifiers={[tag(level)]}>
                  {shaperLevelLabel(t, level)}
                </SwiftUIText>
              ))}
            </Picker>
          ) : null}
        </Section>

        {/* SPEED AND PITCH, ONE CARD: the switch only decides whether changing
          the speed also changes how high the sound is. */}
        <Section
          header={valueHeader(
            t('player.speed'),
            rateLabel(rate, locale),
            rate !== 1,
          )}
        >
          <Slider
            modifiers={[
              ...sliderInk,
              accessibilityLabel(t('player.speed')),
              accessibilityValue(rateLabel(rate, locale)),
            ]}
            // Stops, not rates — the only way SwiftUI draws the ticks (see
            // `lastStopOf`).
            value={rateToStop(rate, RATE_RANGE)}
            min={0}
            max={lastStopOf(RATE_RANGE)}
            step={1}
            onValueChange={value =>
              byHand(ownedByStyle(setRate))(stopToRate(value, RATE_RANGE))
            }
          />
          <Toggle
            isOn={keepPitch}
            label={t('player.keepPitch')}
            onIsOnChange={byHand(ownedByStyle(setKeepPitch))}
            // GREEN, not the ink and not the accent — see `switchOn`. A SwiftUI
            // `Toggle` takes the ambient accent, which this Form tints
            // `primary` for the pickers' sake.
            modifiers={[tint(colors.switchOn)]}
          />
        </Section>

        {/* THE INSPECTOR: the tabs, then the selected one's rows — its scope
          sharing a row with its first control, every further control a row
          of its own, and what it does as the section's footer, with the other
          effects that are on. The header names it and says its value, the way
          Playback Speed's does. Nothing here animates: a tab switch is a
          change of page, and the cross-slide it once had appears nowhere
          else in the app (Juan, 2026-12-15). */}
        <Section
          header={valueHeader(inspectorTitle, inspectorValue, inspectorValueOn)}
          footer={
            <SwiftUIText>
              {alsoOn
                ? `${inspectorDescription}\n${t('player.shape.alsoOn').replace('{items}', alsoOn)}`
                : inspectorDescription}
            </SwiftUIText>
          }
        >
          <VStack
            modifiers={[
              frame({ width: cellWidth, height: TILE_STRIP_HEIGHT }),
              listRowSeparator('hidden'),
            ]}
          >
            <RNHostView>
              <ShapeTilesIos
                tiles={tiles}
                selected={selected}
                onSelect={setSelected}
                width={cellWidth}
              />
            </RNHostView>
          </VStack>
          <VStack
            spacing={15}
            alignment="leading"
            modifiers={[listRowSeparator('hidden', 'top')]}
          >
            <ScopeRowIos width={scopeWidth} playing={playing}>
              {inspectorScope}
            </ScopeRowIos>
            {inspectorControl}
          </VStack>
          {selected === 'eq' ? EQ_BANDS.map((_, i) => eqSliderRow(i)) : null}
        </Section>

        {/* DJ JUAN: Off, This Sound, All Sounds. On, it moves every control
          above it itself; off from here, the shape goes back to what it was.
          While the library is read the first time in All Sounds mode, a row
          says how far that has got. */}
        <Section
          footer={<SwiftUIText>{t('player.autoDjDescription')}</SwiftUIText>}
        >
          <Picker
            label={t('player.autoDj')}
            selection={djMode}
            onSelectionChange={key => {
              if (isAutoDjMode(key)) setDjMode(key);
            }}
            modifiers={[pickerStyle('menu')]}
          >
            {AUTO_DJ_MODES.map(m => (
              <SwiftUIText key={m} modifiers={[tag(m)]}>
                {autoDjModeLabel(t, m)}
              </SwiftUIText>
            ))}
          </Picker>
          {djMode === 'all' && djTotal > 0 && djReady < djTotal ? (
            <DjProgressRow
              label={t('player.autoDjPreparing')}
              value={djProgress}
              colors={colors}
            />
          ) : null}
        </Section>
      </SheetFormBodyIos>
    </SheetScreen>
  );
}

export default ShaperSheetScreen;
