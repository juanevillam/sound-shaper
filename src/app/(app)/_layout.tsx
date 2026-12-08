import { useEffect } from 'react';

import { Redirect, Stack } from 'expo-router';

import { router } from 'expo-router';

import { AudioEngine } from '@/components/player/AudioEngine';
import { AutoDjDirector } from '@/components/player/AutoDjDirector';
import { NowPlayingBridge } from '@/components/player/NowPlayingBridge';
import { HeaderCloseButtonIos } from '@/components/ui/HeaderCloseButtonIos';
import { useAppTheme } from '@/core';
import { useIosSheetPresented } from '@/hooks/useIosSheetPresented';
import { useListeningTime } from '@/hooks/useListeningTime';
import { useOfflineMirror } from '@/hooks/useOfflineMirror';
import { useSoundsSubscription } from '@/hooks/useSoundsSubscription';
import { useTrophiesSync } from '@/hooks/useTrophiesSync';
import { useTrophyContent } from '@/hooks/useTrophyContent';
import { useTrophyTriggers } from '@/hooks/useTrophyTriggers';
import { type TranslationKey, useI18n } from '@/i18n';
import { haptics } from '@/lib/haptics';
import { PLATINUM_RATE_RANGE, rateLabel } from '@/lib/player';
import { IOS_FORM_SHEETS, IOS_SHEET_SCREENS } from '@/lib/sheetRoutes';
import { usePlatinumRewardNotice } from '@/lib/speedReward';
import { playTrophySound, preloadTrophySounds } from '@/lib/trophySound';
import { useAuthStore } from '@/store/auth';
import { TrophyOverlay } from '@/trophies';
import { makeGlassUnderlay, useSnackbar } from '@/ui';

// iOS: the banner's surface is the portfolio's one floating-glass surface,
// the same material Topper's unlock banner and this app's now-playing banner
// stand on. It was a solid card here while Topper's twin was glass — one
// surface, two answers. Android keeps the solid elevated card.
const glassUnderlay = makeGlassUnderlay();

function AuthenticatedSubscriptions() {
  // The one session-wide Firestore listener: the flat sound library, which
  // every screen reads from the store instead of re-subscribing to.
  //
  // The PROFILE used to be here too, as a second live listener. It is a
  // one-shot read from the Account sheet now (`useOwnProfile`) — nothing else
  // writes that doc and one row on one rarely-opened screen reads it, so
  // holding a listener over it for the whole session bought nothing.
  useSoundsSubscription();
  // The profile's launch read is the one `upsertOwnProfile` already makes,
  // seeded into the store by the auth listener — the grid needs its
  // `addTilePosition` now. Still a one-shot, not a listener: nothing else
  // writes this doc, so the add tile's slot syncs from another device on the
  // NEXT launch, where a sound's slot syncs live off the library snapshot.

  // Trophies: point the engine at this user, bank listening time, and let the
  // store-derived objectives re-evaluate on every snapshot.
  useTrophiesSync();
  useTrophyTriggers();
  // Decoded up front, so the first unlock's chime lands with its banner.
  useEffect(preloadTrophySounds, []);
  useListeningTime();
  /**
   * THE LIBRARY, MIRRORED TO THE PHONE — so a sound plays with no signal at
   * all. It rides the same snapshot the grid does; see `useOfflineMirror`.
   */
  useOfflineMirror();
  /**
   * THE PLATINUM'S REWARD IS SAID ONCE, AFTER ITS BANNER (Juan, 2026-12-08):
   * the Shape sheet's speed slider now reaches 0.5× and 1.5×, and nothing on
   * screen would tell anyone. `app`-scoped, because it is addressed to the
   * person rather than to whatever surface happens to be on top.
   */
  const { t, locale } = useI18n();
  const { showSnackbar } = useSnackbar();
  usePlatinumRewardNotice(() =>
    showSnackbar(
      // The shared copy writes `{min}`, the web translator's syntax; i18n-js
      // only fills `%{min}`, so it is resolved here, as `useTrophyContent`
      // resolves `{count}`.
      t('trophies.speedReward')
        .replace('{min}', rateLabel(PLATINUM_RATE_RANGE.min, locale))
        .replace('{max}', rateLabel(PLATINUM_RATE_RANGE.max, locale)),
      undefined,
      { scope: 'app' },
    ),
  );
  return null;
}

export default function AppLayout() {
  const isAuthenticated = useAuthStore(s => s.isAuthenticated);
  const { t } = useI18n();
  const { colors } = useAppTheme();
  const { copy, overlayStrings } = useTrophyContent();
  const iosSheetPresented = useIosSheetPresented();

  // Shared chrome for the iOS-only native form sheets below (only the detents
  // vary per sheet). Sheets sit on the ELEVATED sheet color — the stack-wide
  // background contentStyle would show as a dead footer under fitToContents.
  const sheetOptions = (
    sheetAllowedDetents: 'fitToContents' | number[],
    titled = false,
  ) => ({
    presentation: 'formSheet' as const,
    contentStyle: { backgroundColor: colors.sheet },
    sheetAllowedDetents,
    sheetGrabberVisible: true,
    // A `titled` sheet gets real UIKit chrome: an INLINE title plus a close
    // glyph in place of a grabber-only dismiss.
    //
    // Inline, never `headerLargeTitle`. Apple sizes a sheet's title as if it
    // were already collapsed — the App Store's Apple Account sheet does it, and
    // so do sheets with far less content than fills them, so it is a standard
    // rather than a reaction to length.
    //
    // `headerTransparent` stays true so scrolling content DISSOLVES under the
    // bar instead of cutting off at it — the same reason the stack-wide bars
    // below are clear.
    ...(titled
      ? {
          headerShown: true,
          headerLargeTitle: false,
          headerShadowVisible: false,
          headerTransparent: true,
          headerRight: () => <HeaderCloseButtonIos />,
        }
      : { headerShown: false }),
  });

  if (!isAuthenticated) return <Redirect href="/welcome" />;

  return (
    <>
      <AuthenticatedSubscriptions />
      <Stack
        screenOptions={{
          // Android: the Material tonal app bar.
          //
          // iOS 26: leave the bar's background to UIKit. A TRANSPARENT bar lets
          // content scroll underneath, which is what arms the system
          // scroll-edge effect — the bar is clear over the top of the content
          // and materialises (Liquid Glass) once anything is behind it.
          // Painting `headerStyle.backgroundColor` opts out of all of that, and
          // is what made every pushed screen's bar read as a flat band. An
          // UNSET headerStyle is still not an option on the Android side.
          //
          // ANDROID'S DEFAULT IS THE AT-REST GROUND, NOT THE SCROLLED ONE.
          // The bar wears the page's own `background` — no band at all — and
          // a screen that scrolls steps up to `surface` through
          // `useHeaderScroll` (Juan, 2026-09-08, reversing the static "one
          // ground" bar — the shared hook's docblock carries the full
          // history). A screen that cannot scroll (manage-account is a short
          // Compose column) correctly stays bare.
          headerTransparent: true,
          headerTitleStyle: { color: colors.onSurface },
          headerLargeTitleStyle: { color: colors.onSurface },
          headerShadowVisible: false,
          headerTintColor: colors.onSurface,
          contentStyle: { backgroundColor: colors.background },
          // ONE transition for every Android push: the fast Material
        }}
      >
        {/* Home is the single root — a personal app has no tabs. Its title +
            settings gear are set by the screen itself. */}
        <Stack.Screen name="home" options={{ title: t('app.title') }} />
        {/* Settings and everything it drills into. On iOS these are STACKED
            SHEETS (Settings opens from the home bar, Account presents over
            Settings from its identity banner, Trophies over Account, each
            dismissing back to the one below) — the placement the portfolio's
            apps shared, with the children stacked rather than pushed because RNScreens gives a
            screen pushed on a `formSheet` root no back button at all. The
            reasoning lives in `IOS_SHEET_SCREENS`. On Android these stay
            ordinary pushed screens with their Material app bars — the `title`
            below is what that platform uses. */}
        {IOS_SHEET_SCREENS.map(({ name, detents, titleKey }) => (
          <Stack.Screen
            key={name}
            name={name}
            options={{
              title: t(titleKey as TranslationKey),
              ...sheetOptions(detents, true),
            }}
          />
        ))}
        {/* Native form sheets on iOS. Android presents every one of these
            surfaces in place — Compose ModalBottomSheets, the clip editor's
            stacked over the Clips sheet — and navigates to NONE of them;
            each route's base file is an `iosOnlyRoute` stub that exists to
            guard the external deep link.

            `clip-trim` used to be a real exception here, pushed as an ordinary
            full-screen editor, and it was one for a day: a full route replaced
            the whole player mid-flow and broke the sheet-over-player rhythm
            every other clip surface keeps (Juan, 2026-09-08). Its own stub
            carries the story.

            So the sheet chrome is iOS-only. The route list + detents live in
            IOS_FORM_SHEETS, shared with useIosSheetPresented. */}
        {IOS_FORM_SHEETS.map(({ name, detents, titled, titleKey }) => (
          <Stack.Screen
            key={name}
            name={name}
            options={{
              ...sheetOptions(detents, titled),
              ...(titleKey ? { title: t(titleKey as TranslationKey) } : {}),
            }}
          />
        ))}
      </Stack>
      {/* The streaming <Audio> element + shaping graph (headless). Playback
          is deliberately NOT tied to the player UI: the UI is mounted by the
          Home screen (see its comment), this keeps playing regardless. */}
      <AudioEngine />
      {/* The Auto DJ's hand on the Shape controls — headless, beside the
          engine, so a mix keeps going with every sheet closed. */}
      <AutoDjDirector />
      {/* Publishes the system Now Playing session, on BOTH platforms — iOS's
          Dynamic Island pill, Lock Screen player and Control Center card, and
          Android's MediaSession notification in the shade and on the lock
          screen — with their transport wired back to the store. */}
      <NowPlayingBridge />
      {/* Top-anchored unlock banner, above every screen. It sounds unless
          another app is playing; a song of ours is held once for the whole
          run of chimes, then comes back (`lib/trophySound`). */}
      <TrophyOverlay
        copy={copy}
        // A native form sheet covers the RN root — hold banners until it goes.
        suspended={iosSheetPresented}
        colors={{
          surface: colors.surfaceContainer,
          onSurface: colors.onSurface,
          onSurfaceMuted: colors.onSurfaceMuted,
          primary: colors.primary,
        }}
        underlay={glassUnderlay}
        strings={overlayStrings}
        onPress={() => router.push('/trophies')}
        onShow={trophy => {
          const platinum = trophy.tier === 'platinum';
          if (platinum) haptics.dragDrop();
          else haptics.medium();
          playTrophySound(platinum ? 'platinum' : 'normal');
        }}
      />
    </>
  );
}
