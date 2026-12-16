import downlifter from '@app/../assets/sounds/dj-downlifter.mp3';
import reverseCymbal from '@app/../assets/sounds/dj-reverse-cymbal.mp3';
import riser from '@app/../assets/sounds/dj-riser.mp3';
import zap from '@app/../assets/sounds/dj-zap.mp3';
import type { FxName } from '@app/lib/autoDj/fx';

/** Where DJ Juan's transition sounds are served from, on this site. */
export const DJ_FX_URLS: Record<FxName, string> = {
  riser,
  reverseCymbal,
  downlifter,
  zap,
};
