import { type ReactElement } from 'react';

import {
  HStack,
  Picker,
  Section,
  Spacer,
  Text as SwiftUIText,
  VStack,
} from '@expo/ui/swift-ui';
import {
  font,
  foregroundStyle,
  monospacedDigit,
  pickerStyle,
  tag,
} from '@expo/ui/swift-ui/modifiers';
import { Stack, useLocalSearchParams } from 'expo-router';

import { ScopeRowIos, useScopeWidth } from '@/components/player/ShapeFormIos';
import {
  bassBoostDb,
  BassBoostScope,
  EchoScope,
  echoTapDb,
  formatSignedDb,
  nextRoom1kDb,
  NextRoomScope,
  reverbDecayLabel,
  ReverbScope,
} from '@/components/player/ShapeScopesIos';
import { SheetScreen } from '@/components/ui/SheetScreenIos';
import { useAppTheme } from '@/core';
import { asLevel, useShapeHand } from '@/hooks/useShapeHand';
import { useI18n } from '@/i18n';
import { EFFECT_LEVELS, type EffectLevel } from '@/lib/audioEngine';
import { isShapeEffect, type ShapeEffect } from '@/lib/shapeEffects';
import { usePlayerStore } from '@/store/player';
import { levelLabel, useShaperStore } from '@/store/shaper';
import { SheetFormBodyIos } from '@/ui';

/**
 * ONE GRADED EFFECT, IN A SMALL SHEET OVER SHAPE (2026-12-14). The Shape sheet
 * lists Echo, Reverb, Bass Boost and Next Room as one card of rows, so the
 * whole sheet reads at a glance; each row opens this, which holds what the row
 * used to carry inline — the effect's scope, its level, and what it does.
 *
 * The level is a SEGMENTED control rather than the menu it was: with the
 * sheet given over to one effect there is room to show all four levels at
 * once, and one tap moves between them while the scope answers.
 */
export default function ShaperEffectSheet() {
  const { effect: param } = useLocalSearchParams<{ effect?: string }>();
  const effect: ShapeEffect = isShapeEffect(param) ? param : 'echo';
  const { t, locale } = useI18n();
  const { colors } = useAppTheme();
  const scopeWidth = useScopeWidth();
  const playing = usePlayerStore(s => s.playing);
  const { byHand, ownedByStyle } = useShapeHand();

  const echo = useShaperStore(s => s.echo);
  const reverb = useShaperStore(s => s.reverb);
  const bass = useShaperStore(s => s.bass);
  const nextRoom = useShaperStore(s => s.nextRoom);
  const setEcho = useShaperStore(s => s.setEcho);
  const setReverb = useShaperStore(s => s.setReverb);
  const setBass = useShaperStore(s => s.setBass);
  const setNextRoom = useShaperStore(s => s.setNextRoom);

  const spec: Record<
    ShapeEffect,
    {
      title: string;
      description: string;
      value: EffectLevel;
      meta: (level: EffectLevel) => string;
      scope: (level: EffectLevel) => ReactElement;
      set: (level: EffectLevel) => void;
    }
  > = {
    echo: {
      title: t('player.echo'),
      description: t('player.echoDescription'),
      value: echo,
      meta: level => formatSignedDb(echoTapDb(level), locale),
      scope: level => (
        <EchoScope level={level} playing={playing} width={scopeWidth} />
      ),
      set: byHand(setEcho),
    },
    reverb: {
      title: t('player.reverb'),
      description: t('player.reverbDescription'),
      value: reverb,
      meta: level => reverbDecayLabel(level, locale),
      scope: level => (
        <ReverbScope level={level} playing={playing} width={scopeWidth} />
      ),
      set: byHand(ownedByStyle(setReverb)),
    },
    bassBoost: {
      title: t('player.bassBoost'),
      description: t('player.bassBoostDescription'),
      value: bass,
      meta: level => formatSignedDb(bassBoostDb(level), locale),
      scope: level => (
        <BassBoostScope level={level} playing={playing} width={scopeWidth} />
      ),
      set: byHand(ownedByStyle(setBass)),
    },
    nextRoom: {
      title: t('player.nextRoom'),
      description: t('player.nextRoomDescription'),
      value: nextRoom,
      meta: level => formatSignedDb(nextRoom1kDb(level), locale),
      scope: level => (
        <NextRoomScope level={level} playing={playing} width={scopeWidth} />
      ),
      set: byHand(setNextRoom),
    },
  };
  const { title, description, value, meta, scope, set } = spec[effect];

  return (
    <SheetScreen>
      <Stack.Screen options={{ title }} />
      <SheetFormBodyIos>
        <Section
          header={
            // The amount the level stands for — the trailing figure the
            // Equalizer's header carries, here for the effect.
            <HStack>
              <Spacer />
              {value !== 'off' ? (
                <SwiftUIText
                  modifiers={[
                    font({ textStyle: 'footnote', weight: 'regular' }),
                    monospacedDigit(),
                    foregroundStyle(colors.onSurface),
                  ]}
                >
                  {meta(value)}
                </SwiftUIText>
              ) : null}
            </HStack>
          }
          footer={<SwiftUIText>{description}</SwiftUIText>}
        >
          <VStack spacing={15}>
            <ScopeRowIos width={scopeWidth}>{scope(value)}</ScopeRowIos>
            <Picker
              label={title}
              selection={value}
              onSelectionChange={key => set(asLevel(key))}
              modifiers={[pickerStyle('segmented')]}
            >
              {EFFECT_LEVELS.map(level => (
                <SwiftUIText key={level} modifiers={[tag(level)]}>
                  {levelLabel(t, level)}
                </SwiftUIText>
              ))}
            </Picker>
          </VStack>
        </Section>
      </SheetFormBodyIos>
    </SheetScreen>
  );
}
