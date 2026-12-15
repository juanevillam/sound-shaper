import { useI18n } from '@/i18n';
import { rateLabel } from '@/lib/player';
import { isStyleId } from '@/lib/styles';
import { useAutoDjStore } from '@/store/autoDj';
import { usePlayerStore } from '@/store/player';
import { presetLabel, styleLabel, useShaperStore } from '@/store/shaper';

/**
 * THE SHAPE CARD'S SUMMARY — one hook, two surfaces (the console's glass bar
 * and the clip editor's Shape card), because a summary re-derived per surface
 * is how "Flat · 1×" comes back on one of them.
 *
 * IT STATES WHAT IS NOT DEFAULT, AND NOTHING ELSE — Apple writes the
 * exception and leaves the default silent (Settings: "Ringtone: None"). The
 * preset is dropped when Flat, the rate when 1×, the pitch note when pitch is
 * preserved, and it is silent at 1× at either setting (the engine passes
 * audio through untouched there). All defaults → "None", the Clips card's own
 * word for the same idea. The full history lives where it was written,
 * against the console's bar in `PlayerSheet`'s git log.
 *
 * A STYLE SPEAKS FOR ITS OWN CONTROLS (2026-12-14). "Ultra Slowed" is the
 * whole statement of the speed and the pitch it set, so while a Style holds
 * those two terms collapse into its name. Every add-on still prints beside it,
 * because add-ons stack: "Ultra Slowed · Reverb · 8D Audio" is the edit's
 * name. A Style the person has since taken apart (`'custom'`) prints nothing
 * of its own — its controls speak for themselves again.
 *
 * THE TERMS RUN IN THE SHAPE SHEET'S OWN ORDER — style, preset, speed, pitch,
 * echo, reverb, bass boost, 8D, room — so the summary reads as a walk down the controls that produced it, and
 * adding one never re-orders the terms already there. That is also why Next
 * Room is last despite being the most audible of them: the alternative is a
 * summary whose word order depends on which options are active.
 *
 * IT IS A LIST OF NAMES, SO IT IS TITLE CASE — the preset terms beside these
 * always were ("Bright", "Flat"), and for a while the rest were not, so the bar
 * read "Bright · 1.25× · pitch off · echo · next room" (Juan caught it,
 * 2026-09-17). `pitchOff` was the original lowercase one and the two added on
 * 2026-09-16 copied it; all three are title case now. Spanish takes a capital
 * on the FIRST WORD ONLY, per the voice rule — it never title-cases.
 *
 * ECHO AND NEXT ROOM READ THEIR OWN CONTROL LABELS rather than carrying a
 * second copy of the same word. `shape.echo` and `shape.nextRoom` were exactly
 * `player.echo` and `player.nextRoom` in all three languages, which is a term
 * with two homes and two chances to drift. `pitchOff` keeps its own key because
 * it has no label twin: the control is "Preserve Pitch" and the summary states
 * the OPPOSITE state.
 */
export function useShapeSummary(): string {
  const { t, locale } = useI18n();
  const activePreset = useShaperStore(s => s.activePreset);
  const rate = usePlayerStore(s => s.rate);
  const keepPitch = usePlayerStore(s => s.keepPitch);
  const nextRoom = useShaperStore(s => s.nextRoom);
  const echo = useShaperStore(s => s.echo);
  const reverb = useShaperStore(s => s.reverb);
  const bass = useShaperStore(s => s.bass);
  const eightD = useShaperStore(s => s.eightD);
  const style = useShaperStore(s => s.style);

  // WHILE THE DJ MIXES, THE SUMMARY NAMES THE DJ. The shape under it changes
  // every few beats, and a summary that rewrote itself that often would be a
  // flicker in the bar rather than a statement.
  const djOn = useAutoDjStore(s => s.on);
  if (djOn) return t('player.autoDj');

  const presetSummary =
    presetLabel(t, activePreset) ?? t('player.shape.custom');

  const styled = isStyleId(style);

  return (
    [
      styled ? styleLabel(t, style) : null,
      activePreset === 'flat' ? null : presetSummary,
      styled || rate === 1 ? null : rateLabel(rate, locale),
      styled || rate === 1 || keepPitch ? null : t('player.shape.pitchOff'),
      // The LABEL alone, not the level — the summary states WHICH controls
      // are off default, and the box it lives in has no room for amounts.
      echo === 'off' ? null : t('player.echo'),
      // THE ADD-ONS PRINT UNDER A STYLE TOO — they stack on it, so "Ultra
      // Slowed · Reverb" is the edit's whole name.
      reverb === 'off' ? null : t('player.reverb'),
      bass === 'off' ? null : t('player.bassBoost'),
      eightD === 'off' ? null : t('player.eightD'),
      nextRoom === 'off' ? null : t('player.nextRoom'),
    ]
      .filter(Boolean)
      .join(' · ') || t('player.shape.none')
  );
}
