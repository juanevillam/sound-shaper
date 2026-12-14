import {
  HStack,
  Picker,
  Section,
  Slider,
  Spacer,
  Text as SwiftUIText,
  VStack,
} from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  accessibilityValue,
  font,
  foregroundStyle,
  frame,
  monospacedDigit,
  pickerStyle,
  tag,
  tint,
} from '@expo/ui/swift-ui/modifiers';

import { ScopeRowIos, useScopeWidth } from '@/components/player/ShapeFormIos';
import {
  eqExtremeDb,
  EqScope,
  formatSignedDb,
} from '@/components/player/ShapeScopesIos';
import { SheetScreen } from '@/components/ui/SheetScreenIos';
import { useAppTheme } from '@/core';
import { useShapeHand } from '@/hooks/useShapeHand';
import { useI18n } from '@/i18n';
import { EQ_BANDS, EQ_MAX_DB, EQ_MIN_DB } from '@/lib/audioEngine';
import { usePlayerStore } from '@/store/player';
import {
  dbLabel,
  EQ_PRESETS,
  presetLabel,
  useShaperStore,
} from '@/store/shaper';
import { SheetFormBodyIos } from '@/ui';

const EQ_LABEL_WIDTH = 38;

/** The Presets row's tag for a hand-shaped curve; never a real preset key. */
const CUSTOM_TAG = 'custom';

/**
 * THE EQUALIZER, IN ITS OWN SHEET OVER SHAPE (2026-12-14). Five band sliders
 * were the tallest thing on the Shape sheet and the main reason it scrolled;
 * Shape keeps the live curve and one row naming the preset, and that row opens
 * this. The preset picker moved here with the sliders, because picking a
 * preset and nudging a band are one job.
 */
export default function ShaperEqSheet() {
  const { t, locale } = useI18n();
  const { colors } = useAppTheme();
  const scopeWidth = useScopeWidth();
  const { byHand } = useShapeHand();

  const playing = usePlayerStore(s => s.playing);
  const gains = useShaperStore(s => s.gains);
  const setBandGain = useShaperStore(s => s.setBandGain);
  const activePreset = useShaperStore(s => s.activePreset);
  const applyPreset = useShaperStore(s => s.applyPreset);

  const labelFor = (key: string) =>
    presetLabel(t, key) ?? t('player.eq.presets.flat');
  const eqActive = gains.some(g => g !== 0);
  const eqDb = eqExtremeDb(gains);

  const mutedText = [
    font({ textStyle: 'footnote' }),
    monospacedDigit(),
    foregroundStyle(colors.onSurfaceMuted),
  ];
  const activeText = [
    font({ textStyle: 'footnote' }),
    monospacedDigit(),
    foregroundStyle(colors.onSurface),
  ];
  // MONOCHROME FILLS — see the note on the Shape sheet's speed slider.
  const sliderInk = [tint(colors.onSurface)];

  return (
    <SheetScreen>
      {/* `fullHeight`: this route is `[1]` in `IOS_FORM_SHEETS`. */}
      <SheetFormBodyIos fullHeight>
        <Section>
          <Picker
            label={t('player.shape.presets')}
            selection={activePreset ?? CUSTOM_TAG}
            onSelectionChange={key => {
              if (key !== CUSTOM_TAG) byHand(applyPreset)(String(key));
            }}
            modifiers={[pickerStyle('menu')]}
          >
            {EQ_PRESETS.map(preset => (
              <SwiftUIText
                key={preset.i18nKey}
                modifiers={[tag(preset.i18nKey)]}
              >
                {labelFor(preset.i18nKey)}
              </SwiftUIText>
            ))}
            {/* A hand-shaped curve is a value too, listed only while true. */}
            {activePreset === null ? (
              <SwiftUIText modifiers={[tag(CUSTOM_TAG)]}>
                {t('player.shape.custom')}
              </SwiftUIText>
            ) : null}
          </Picker>
        </Section>

        <Section
          header={
            <HStack>
              <SwiftUIText
                modifiers={[font({ textStyle: 'footnote', weight: 'regular' })]}
              >
                {t('player.eq.bands')}
              </SwiftUIText>
              <Spacer />
              {eqActive ? (
                <SwiftUIText
                  modifiers={[
                    font({ textStyle: 'footnote', weight: 'regular' }),
                    monospacedDigit(),
                    foregroundStyle(colors.onSurface),
                  ]}
                >
                  {formatSignedDb(eqDb, locale)}
                </SwiftUIText>
              ) : null}
            </HStack>
          }
          footer={<SwiftUIText>{t('player.eq.hint')}</SwiftUIText>}
        >
          {EQ_BANDS.map((band, index) => {
            const bandActive = gains[index] !== 0;
            const row = (
              <HStack key={band.hz} spacing={8}>
                <SwiftUIText
                  modifiers={[...mutedText, frame({ width: EQ_LABEL_WIDTH })]}
                >
                  {band.label}
                </SwiftUIText>
                <Slider
                  modifiers={[
                    ...sliderInk,
                    accessibilityLabel(band.label),
                    accessibilityValue(dbLabel(gains[index])),
                  ]}
                  value={gains[index]}
                  min={EQ_MIN_DB}
                  max={EQ_MAX_DB}
                  step={1}
                  onValueChange={value =>
                    byHand(setBandGain)(index, Math.round(value))
                  }
                />
                <SwiftUIText
                  modifiers={[
                    ...(bandActive ? activeText : mutedText),
                    frame({ width: EQ_LABEL_WIDTH, alignment: 'trailing' }),
                  ]}
                >
                  {dbLabel(gains[index])}
                </SwiftUIText>
              </HStack>
            );
            return index === 0 ? (
              <VStack key={band.hz} spacing={15}>
                <ScopeRowIos width={scopeWidth}>
                  <EqScope gains={gains} playing={playing} width={scopeWidth} />
                </ScopeRowIos>
                {row}
              </VStack>
            ) : (
              row
            );
          })}
        </Section>
      </SheetFormBodyIos>
    </SheetScreen>
  );
}
