/**
 * A SHEET PULLED FROM INSIDE IT. `SidePanel` is pulled closed by its bar; DJ
 * Juan's pads are most of his sheet, and a pull straight down from any of them
 * is the sheet's too. Same property, same distances as there: that file is
 * shared with Book Highlighter, which has nothing to pull from inside.
 */
const DISMISS_PX = 120;
const DISMISS_VELOCITY = 0.6; // px per ms

export const pullSheet = (
  inside: HTMLElement,
  onClose: () => void,
  /** When the finger landed, and how far it had gone when this was a pull. */
  { sinceMs, already }: { sinceMs: number; already: number },
) => {
  const sheet = inside.closest<HTMLElement>('.side');
  let pulled = 0;
  const letGo = () => {
    sheet?.style.removeProperty('--pull');
    sheet?.style.removeProperty('transition');
  };
  sheet?.style.setProperty('transition', 'none');
  return {
    move: (dy: number) => {
      pulled = Math.max(0, dy);
      sheet?.style.setProperty('--pull', `${pulled}px`);
    },
    end: () => {
      const gone = pulled && pulled + already;
      const velocity = gone / Math.max(1, performance.now() - sinceMs);
      letGo();
      if (gone > DISMISS_PX || (gone > 24 && velocity > DISMISS_VELOCITY))
        onClose();
    },
    cancel: letGo,
  };
};
