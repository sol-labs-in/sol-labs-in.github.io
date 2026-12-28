// Hands the microphone's sound on in pieces of 4096, at 48 kHz whatever the context runs at (the tones are at 18 to
// 19.5 kHz: a rough resampling would lose them, so a windowed sinc is used).
const TAPS = 32;

registerProcessor('ear', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pile = new Float32Array(4096);
    this.n = 0;
    this.ratio = sampleRate / 48000; // input samples for one out
    this.held = new Float32Array(TAPS);
    this.at = 0; // the next output's place, in input samples after the oldest held
  }

  put(v) {
    this.pile[this.n++] = v;
    if (this.n === this.pile.length) {
      this.port.postMessage(this.pile.slice());
      this.n = 0;
    }
  }

  resample(x) {
    const all = new Float32Array(this.held.length + x.length);
    all.set(this.held);
    all.set(x, this.held.length);
    const half = TAPS / 2, cut = Math.min(1, 1 / this.ratio);
    let at = this.at;
    for (; at + TAPS < all.length; at += this.ratio) {
      const middle = at + half - 1;
      const from = Math.floor(middle) - half + 1;
      let sum = 0;
      for (let i = 0; i < TAPS; i++) {
        const d = from + i - middle;
        const u = Math.PI * d * cut;
        const sinc = Math.abs(u) < 1e-9 ? 1 : Math.sin(u) / u;
        sum += all[from + i] * sinc * cut * (0.5 + 0.5 * Math.cos(Math.PI * d / half));
      }
      this.put(sum);
    }
    const keep = Math.floor(at);
    this.held = all.slice(keep);
    this.at = at - keep;
  }

  process([input]) {
    const x = input[0];
    if (x) {
      if (this.ratio === 1) for (const v of x) this.put(v);
      else this.resample(x);
    }
    return true;
  }
});
