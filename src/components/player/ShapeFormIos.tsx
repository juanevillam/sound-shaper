import { type ReactElement } from 'react';

import { useWindowDimensions } from 'react-native';

import { RNHostView, VStack } from '@expo/ui/swift-ui';
import { frame, offset } from '@expo/ui/swift-ui/modifiers';

import { SCOPE_BLEED_X, SCOPE_HEIGHT } from './ShapeScopesIos';

// The pieces the Shape sheet and the two sheets it opens (`shaper-eq`,
// `shaper-effect`) share, so a scope sits in the same place in all three.

/**
 * iOS 26 inset-grouped Form horizontal card margin (`16pt` on `<414pt` standard
 * iPhones such as 390/393/402pt; `20pt` on `>=414pt` Plus/Pro Max) and inner
 * cell content margin (`20pt`).
 */
const formCardInsetForWidth = (winW: number) => (winW >= 414 ? 20 : 16);
const FORM_CELL_INSET = 20;

/** The width of a grouped card on this screen — what a scope spans. */
export function useScopeWidth(): number {
  const { width: winW } = useWindowDimensions();
  return Math.max(1, Math.round(winW - formCardInsetForWidth(winW) * 2));
}

/**
 * Hosted studio parameter scope at the top of a grouped SwiftUI `Section`:
 * - iOS 26 inset-grouped `Form` enforces a `52pt` `defaultMinListRowHeight` on
 *   every standalone cell (`15pt` top + `22pt` content + `15pt` bottom), which
 *   previously forced a `38pt` scope cell to `52pt` and left `~8pt` of empty
 *   space below the scope's bottom border above the first control row.
 * - Pairing `ScopeRowIos` with the section's first control row inside a single
 *   `VStack(spacing: 15)` cell avoids creating a separate `52pt`-clamped cell:
 *   the scope bleeds into the cell's `15pt` top and `20pt` horizontal margins
 *   to span the full `cardWidth` at its exact `38pt` height, and the control
 *   row below it receives symmetric `15pt` top and bottom vertical padding.
 */
export function ScopeRowIos({
  width,
  children,
}: {
  width: number;
  children: ReactElement;
}) {
  const innerWidth = Math.max(1, width - FORM_CELL_INSET * 2);
  const hostWidth = width + SCOPE_BLEED_X * 2;
  const layoutHeight = SCOPE_HEIGHT - 15;
  return (
    <VStack
      modifiers={[
        frame({
          width: innerWidth,
          height: layoutHeight,
        }),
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
