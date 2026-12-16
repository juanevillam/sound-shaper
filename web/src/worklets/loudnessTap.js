/**
 * HOW LOUD THE SOUND IS, EVERY 256 FRAMES, with the exact frame it happened
 * on: what `heard.ts` matches against the song's own file. Low-passed like
 * the file's side of the match, whose sample rate is lower.
 */
const BLOCK = 256;
const CUT_HZ = 1500;

class LoudnessTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.keep = Math.exp((-2 * Math.PI * CUT_HZ) / sampleRate);
    this.one = 0;
    this.two = 0;
    this.sum = 0;
    this.filled = 0;
    this.sent = [];
    this.listening = true;
    // Told to stop: a processor that answers true is kept for good.
    this.port.onmessage = () => {
      this.listening = false;
    };
  }

  process([input]) {
    const frames = input[0]?.length ?? 128;
    for (let i = 0; i < frames; i += 1) {
      let x = 0;
      for (const channel of input) x += channel[i];
      x /= input.length || 1;
      this.one = x + (this.one - x) * this.keep;
      this.two = this.one + (this.two - this.one) * this.keep;
      this.sum += this.two * this.two;
    }
    this.filled += frames;
    if (this.filled >= BLOCK) {
      this.sent.push(this.sum / this.filled);
      this.sum = 0;
      this.filled = 0;
      if (this.sent.length === 8) {
        // The frame the FIRST of them started on.
        const from = currentFrame + frames - BLOCK * 8;
        this.port.postMessage({ from, loudness: this.sent });
        this.sent = [];
      }
    }
    return this.listening;
  }
}

registerProcessor('loudness-tap', LoudnessTap);
