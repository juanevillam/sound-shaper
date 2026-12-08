import { type ReactNode } from 'react';

import { ScrollView, StyleSheet } from 'react-native';

/**
 * The container for a screen's NON-LIST states — screen-level empties and
 * errors, and the skeletons that stand in for content — under a screen's own
 * chrome.
 *
 * IT IS NOT `StateWrapIos`, AND THE RENAME IS THE POINT. In this repo the `Ios`
 * suffix means a component that exists ONLY on iOS; this one answers a question
 * both platforms have — where does a state that is not a list stand — and Sound
 * Shaper renders it from two cross-platform files. What is iOS-specific is the
 * MECHANISM, not the component: `contentInsetAdjustmentBehavior` and
 * `alwaysBounceVertical` are UIKit levers that Android ignores, so there it is
 * simply a full-height scroller and the `top` / centred contract still holds.
 * Every Topper caller was already aliasing the old name back to this one.
 *
 * IT IS SHARED because the question it answers is the same on every screen:
 * where does a state that is not a list stand, on a screen whose chrome is
 * UIKit's. Topper wrote it (out of two divergent copies of its own), Sound
 * Shaper's home needed the identical thing the day it moved to the system large
 * title, and a second copy is exactly the drift this component already exists to
 * have ended once.
 *
 * Home and Explore each had their own copy of this, with the same measurement
 * written out twice in two different comments. They also reached it from
 * opposite directions: Explore used to MEASURE itself (`measureInWindow` on
 * every layout and focus change, a 400ms re-measure timer for the header
 * transition, and two guessed chrome constants — 100 expanded / 60 collapsed)
 * to work around a content view it believed was mis-sized under the stacked
 * search bar, while Home had already answered the identical problem under its
 * large title with one prop. One component now, one contract:
 *
 *  - CENTRED states take `never`. `EmptyState` already centres itself in
 *    whatever box it gets, and `automatic` insets that box below the chrome
 *    while still standing the scroll view's FULL height — so the centre lands
 *    half the header too low. MEASURED at 177.5pt below the screen's centre,
 *    which reads as an error message sagging toward the tab bar. With no inset
 *    the container IS the frame, the centre is the screen's centre, and the
 *    transparent chrome simply sits over it. Nothing centred here is tall
 *    enough to scroll under the bar anyway.
 *  - SKELETONS take `top`, because they stand in for real content and have to
 *    start exactly where it will — under the large title or the search field,
 *    with the bottom inset the floating tab bar gets for free.
 *
 * That second bullet is load-bearing beyond aesthetics: a skeleton that starts
 * anywhere other than where its content will start IS layout shift, which is
 * the defect this screen pair keeps being audited for.
 */
export function StateWrap({
  children,
  top = false,
}: {
  children: ReactNode;
  /** Stand the content where real content starts, rather than centring it. */
  top?: boolean;
}) {
  return (
    <ScrollView
      contentInsetAdjustmentBehavior={top ? 'automatic' : 'never'}
      contentContainerStyle={top ? undefined : styles.centred}
      // A `top` state MUST bounce. `automatic` insets only the axes UIKit
      // counts as scrollable, and a vertical axis whose content is shorter
      // than the frame is scrollable ONLY if it bounces. Home's three bone
      // rows are 771pt against an 852–874pt screen, so with bounce off the
      // skeleton got NO inset at all and stood under the large title (Juan's
      // iPhone, reinstall with a session, 2026-11-26) — whether it did
      // depended on UIKit also picking it as the bar's content scroll view,
      // which it does not reliably do for a view mounted after the delay.
      // Centred states stay rigid: they take `never` and cannot scroll.
      alwaysBounceVertical={top}
      // Harmless where there is no keyboard, required where there is: Explore
      // reaches these states with the search field focused.
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // `flexGrow`, not `flex`: the box must be free to exceed the frame when its
  // content does, while still filling it when the content is smaller — which
  // is what lets `EmptyState` centre against the real screen height.
  centred: { flexGrow: 1 },
});
