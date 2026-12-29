// Before and After as one player (the app's TwinPlayer.kt): both sounds are there all the time at the same sample and
// only one is heard; a change is a 10 ms crossfade. Its sound comes in from the reader a second at a time.

const AHEAD = 2; // seconds kept ready

class Play extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunks = [];
    this.at = 0;
    this.frames = Infinity;
    this.playing = false;
    this.side = 1; // 0 = before, 1 = after
    this.mix = 1;
    this.gen = 0;
    this.asked = -1;
    this.told = 0;
    this.kept = null; // for the tests: what was given to the loudspeaker
    this.source = null;
    this.port.onmessage = ({ data }) => this.order(data);
  }

  order(m) {
    if (m.source) {
      this.source = m.source;
      this.source.onmessage = ({ data }) => this.take(data);
    }
    if (m.frames !== undefined) this.frames = m.frames;
    if (m.side !== undefined) {
      this.side = m.side;
      if (!this.playing) this.mix = m.side;
    }
    if (m.seek !== undefined) {
      this.at = Math.max(0, Math.min(m.seek, this.frames));
      this.drop();
    }
    if (m.play !== undefined) this.playing = m.play;
    if (m.keep) this.kept = [];
    if (m.report) {
      this.port.postMessage({ kept: this.kept });
      this.kept = [];
    }
  }

  drop() {
    this.gen++;
    this.chunks = [];
    this.asked = -1;
  }

  take(m) {
    if (m.gen !== this.gen) return;
    this.chunks.push(m);
    this.asked = -1;
  }

  want() {
    if (!this.source) return;
    const last = this.chunks[this.chunks.length - 1];
    const end = last ? last.from + last.before.length / 2 : this.at;
    if (end < this.frames && end - this.at < AHEAD * sampleRate && this.asked !== end) {
      this.asked = end;
      this.source.postMessage({ need: end, gen: this.gen });
    }
  }

  process(_, [out]) {
    this.want();
    if (!this.playing) return true;
    const left = out[0], right = out[1] ?? out[0];
    const step = 1 / (0.01 * sampleRate);
    for (let i = 0; i < left.length; i++) {
      let c = this.chunks[0];
      while (c && this.at >= c.from + c.before.length / 2) {
        this.chunks.shift();
        c = this.chunks[0];
      }
      if (this.at >= this.frames) {
        this.playing = false;
        this.at = 0;
        this.drop();
        this.port.postMessage({ ended: true });
        break;
      }
      if (!c || this.at < c.from) break; // not there yet: wait, silent
      if (this.mix !== this.side) this.mix = this.side > this.mix ? Math.min(1, this.mix + step) : Math.max(0, this.mix - step);
      const k = 2 * (this.at - c.from);
      left[i] = c.before[k] + (c.after[k] - c.before[k]) * this.mix;
      right[i] = c.before[k + 1] + (c.after[k + 1] - c.before[k + 1]) * this.mix;
      this.kept?.push(this.at, left[i]);
      this.at++;
    }
    if (++this.told >= 12) {
      this.told = 0;
      this.port.postMessage({ at: this.at });
    }
    return true;
  }
}

registerProcessor('sol-play', Play);
