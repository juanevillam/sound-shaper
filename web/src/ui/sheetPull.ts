/**
 * A SHEET PULLED FROM INSIDE IT. `SidePanel` is pulled closed by its bar; DJ
 * Juan's pads are most of his sheet, and a pull straight down from any of them
 * is the sheet's too. Same property, same distances as there: that file is
 * shared with Book Highlighter, which has nothing to pull from inside.
 */
const DISMISS_PX = 120;
const DISMISS_VELOCITY = 0.6; // px per ms

export const pullSheet = (inside: HTMLElement, onClose: () => void) => {
  const sheet = inside.closest<HTMLElement>('.side');
  const since = performance.now();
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
      const velocity = pulled / Math.max(1, performance.now() - since);
      letGo();
      if (pulled > DISMISS_PX || (pulled > 24 && velocity > DISMISS_VELOCITY))
        onClose();
    },
    cancel: letGo,
  };
};
