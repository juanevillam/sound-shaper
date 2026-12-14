import { useEffect, useState, type ReactElement } from 'react';

import {
  Button,
  DisclosureGroup,
  HStack,
  Picker,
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
  font,
  foregroundStyle,
  monospacedDigit,
  pickerStyle,
  tag,
  tint,
} from '@expo/ui/swift-ui/modifiers';
import { scrollSheetSection } from '@modules/audio-session';
import { router } from 'expo-router';

import { ScopeRowIos, useScopeWidth } from '@/components/player/ShapeFormIos';
import {
  bassBoostDb,
  BassBoostScope,
  EchoScope,
  echoTapDb,
  EqScope,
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
import { EFFECT_LEVELS, type EffectLevel } from '@/lib/audioEngine';
import { AUTO_DJ_MODES, isAutoDjMode, type DjFocus } from '@/lib/autoDj/plan';
import {
  lastStopOf,
  RATE_RANGE,
  rateLabel,
  rateToStop,
  stopToRate,
} from '@/lib/player';
import { SHAPE_EFFECTS, type ShapeEffect } from '@/lib/shapeEffects';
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
  levelLabel as shaperLevelLabel,
  presetLabel,
  styleLabel,
  useShaperStore,
} from '@/store/shaper';
import { FormDisclosureRowIos, FormValueRowIos, SheetFormBodyIos } from '@/ui';

// iOS-only route: every sound-shaping control, as a grouped native `Form`.
//
// SHAPE IS THE PARENT, AND IT READS ON ONE SCREEN (Juan, 2026-12-14). With
// Styles, Reverb and Bass Boost added it had become a list of thirteen
// sections — a scope and a footnote per effect, five EQ sliders — and it took
// scrolling up and down to use. It is five cards now, in the order a person
// reaches for them:
//
//   Style + Intensity — one pick that sets several controls, so it leads;
//   Playback Speed + Preserve Pitch — one card, because the switch only
//     decides what changing the speed does;
//   Equalizer — the live curve and a row naming the preset, which opens the
//     Equalizer sheet (presets and the five bands);
//   Effects — Echo, Reverb, Bass Boost and Next Room as rows with their
//     levels, each EXPANDING IN PLACE (a native `DisclosureGroup`, one open
//     at a time) to its scope, its levels and what it does;
//   DJ Juan.
//
// Every value is still visible here. The Equalizer's bands open a sheet over
// this one; the effects do NOT — a sheet each was built first and read as too
// many sheets, each too big for one control (Juan, 2026-12-14), so they fold
// out where they sit.
//
// NOTHING HERE COMMITS, which is why the sheet has no bar action of its own and
// inherits the family's plain close glyph from `IOS_FORM_SHEETS`. Every row
// takes effect on the live audio graph as you move it.

/** The Style row's tag for no Style; never a real Style id. */
const ORIGINAL_TAG = 'original';
/** The Style row's tag for a Style taken apart by hand. */
const CUSTOM_TAG = 'custom';

/** 0-indexed `Form` section for each DJ focus target. */
const DJ_FOCUS_SECTION: Record<DjFocus, number> = {
  speed: 1,
  keepPitch: 1,
  presets: 2,
  eq: 2,
  echo: 3,
  nextRoom: 3,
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
  const activePreset = useShaperStore(s => s.activePreset);
  const levels: Record<ShapeEffect, EffectLevel> = {
    echo: useShaperStore(s => s.echo),
    reverb: useShaperStore(s => s.reverb),
    bassBoost: useShaperStore(s => s.bass),
    nextRoom: useShaperStore(s => s.nextRoom),
  };
  const setEcho = useShaperStore(s => s.setEcho);
  const setReverb = useShaperStore(s => s.setReverb);
  const setBass = useShaperStore(s => s.setBass);
  const setNextRoom = useShaperStore(s => s.setNextRoom);
  /** The one effect folded open, if any — opening another closes it. */
  const [openEffect, setOpenEffect] = useState<ShapeEffect | null>(null);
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

  useEffect(() => {
    if (!djOn || !djFocus) return;
    const section = DJ_FOCUS_SECTION[djFocus];
    scrollSheetSection(section);
    const timer = setTimeout(() => scrollSheetSection(section), 280);
    return () => clearTimeout(timer);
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
      set: byHand(ownedByStyle(setReverb)),
    },
    bassBoost: {
      label: t('player.bassBoost'),
      description: t('player.bassBoostDescription'),
      meta: level => formatSignedDb(bassBoostDb(level), locale),
      scope: level => (
        <BassBoostScope level={level} playing={playing} width={scopeWidth} />
      ),
      set: byHand(ownedByStyle(setBass)),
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

  /**
   * MONOCHROME FILLS, the same conversion `PlayerScrubber.ios.tsx` already
   * made. A slider's played portion says the same thing its thumb position
   * says, so the colour there carries nothing — it was blue only because
   * `SheetFormBodyIos` tints the whole `Form` `primary`. Overridden per slider
   * rather than at the Form, because that tint is load-bearing for the menu
   * pickers' VALUES (Apple's own authority: Settings tints Language).
   */
  const sliderInk = [tint(colors.onSurface)];

  return (
    // `SheetScreen` is the family's full-height sheet root — see its docstring.
    <SheetScreen>
      {/* `fullHeight`: this route is `[1]` in `IOS_FORM_SHEETS`, and the body
          pulls back a different amount there — see `SheetFormBodyIos`. */}
      <SheetFormBodyIos fullHeight>
        {/* STYLE: the one-pick recipes, and — while one is on — its Intensity
          as a second row in the same card. Custom is listed only while it is
          true, exactly as the Presets row does it. */}
        <Section>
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
              modifiers={[pickerStyle('menu')]}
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
          header={
            <HStack>
              <SwiftUIText
                modifiers={[font({ textStyle: 'footnote', weight: 'regular' })]}
              >
                {t('player.speed')}
              </SwiftUIText>
              <Spacer />
              <SwiftUIText
                modifiers={[
                  font({ textStyle: 'footnote', weight: 'regular' }),
                  monospacedDigit(),
                  foregroundStyle(
                    rate !== 1 ? colors.onSurface : colors.onSurfaceMuted,
                  ),
                ]}
              >
                {rateLabel(rate, locale)}
              </SwiftUIText>
            </HStack>
          }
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

        {/* THE EQUALIZER: the live curve, and a row naming the preset that
          opens the bands. */}
        <Section title={t('player.eq.title')}>
          <VStack spacing={15}>
            <ScopeRowIos width={scopeWidth}>
              <EqScope gains={gains} playing={playing} width={scopeWidth} />
            </ScopeRowIos>
            <Button onPress={() => router.push('/shaper-eq')}>
              <FormDisclosureRowIos
                label={t('player.shape.presets')}
                value={presetSummary}
                colors={colors}
              />
            </Button>
          </VStack>
        </Section>

        {/* THE EFFECTS: one row each with its level, folding open in place
          to its scope, a segmented level control and what it does. The label
          carries the level so a closed row still says what is on. */}
        <Section title={t('player.shape.effects')}>
          {SHAPE_EFFECTS.map(effect => {
            const { label, description, meta, scope, set } = effects[effect];
            const level = levels[effect];
            return (
              <DisclosureGroup
                key={effect}
                // The chevron is chrome, not information: it takes the muted
                // ink rather than the blue this Form tints its pickers with.
                modifiers={[tint(colors.onSurfaceMuted)]}
                isExpanded={openEffect === effect}
                onIsExpandedChange={open =>
                  setOpenEffect(
                    open ? effect : prev => (prev === effect ? null : prev),
                  )
                }
              >
                <DisclosureGroup.Label>
                  <HStack>
                    <SwiftUIText
                      modifiers={[foregroundStyle(colors.onSurface)]}
                    >
                      {label}
                    </SwiftUIText>
                    <Spacer />
                    <SwiftUIText
                      modifiers={[
                        monospacedDigit(),
                        foregroundStyle(colors.onSurfaceMuted),
                      ]}
                    >
                      {level === 'off'
                        ? shaperLevelLabel(t, level)
                        : `${shaperLevelLabel(t, level)} · ${meta(level)}`}
                    </SwiftUIText>
                  </HStack>
                </DisclosureGroup.Label>
                <VStack spacing={15} alignment="leading">
                  <ScopeRowIos width={scopeWidth}>{scope(level)}</ScopeRowIos>
                  <Picker
                    label={label}
                    selection={level}
                    onSelectionChange={key => set(asLevel(key))}
                    modifiers={[pickerStyle('segmented')]}
                  >
                    {EFFECT_LEVELS.map(option => (
                      <SwiftUIText key={option} modifiers={[tag(option)]}>
                        {shaperLevelLabel(t, option)}
                      </SwiftUIText>
                    ))}
                  </Picker>
                  <SwiftUIText
                    modifiers={[
                      font({ textStyle: 'footnote' }),
                      foregroundStyle(colors.onSurfaceMuted),
                    ]}
                  >
                    {description}
                  </SwiftUIText>
                </VStack>
              </DisclosureGroup>
            );
          })}
        </Section>

        {/* DJ JUAN CLOSES THE SHEET: Off, This Sound, All Sounds. On, it moves
          every control above it itself; off from here, the shape goes back to
          what it was. While the library is read the first time in All Sounds
          mode, a row says how far that has got. */}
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
