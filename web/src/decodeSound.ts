import { ANALYSIS_SAMPLE_RATE } from '@app/lib/autoDj/analysis';

import type { Sound } from './library';

/**
 * A SOUND'S OWN SAMPLES, at the analysis rate. The app decodes the mirrored mp3
 * at that rate; a browser does the same by decoding through an
 * OfflineAudioContext AT it, since decodeAudioData resamples to its context's.
 *
 * DJ Juan's desk and his ear both want the playing song as he starts, and each
 * used to fetch and decode it for itself. One that is on its way is shared; one
 * that has landed is let go, being 44 kB for every second of every channel.
 */
const onTheWay = new Map<string, Promise<AudioBuffer>>();

export const decodeSound = ({ id, audioUrl }: Sound): Promise<AudioBuffer> => {
  const have = onTheWay.get(id);
  if (have) return have;
  const decoding = fetch(audioUrl, { mode: 'cors', credentials: 'omit' })
    .then(response => {
      // An error page is not a song, and says nothing useful when decoded.
      if (!response.ok) throw new Error(`${response.status}`);
      return response.arrayBuffer();
    })
    .then(bytes =>
      new OfflineAudioContext(1, 1, ANALYSIS_SAMPLE_RATE).decodeAudioData(
        bytes,
      ),
    )
    .finally(() => onTheWay.delete(id));
  onTheWay.set(id, decoding);
  return decoding;
};
