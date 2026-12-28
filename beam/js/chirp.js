// Port of core/Chirp.kt. The way back: tiny messages in sound most people can't hear (18 to 19.5 kHz), mono at 48 kHz.
// A message is 24 bits: what (4), value (8), seal (12), as tones of two bits, 20 ms each, sent three times over in a
// mixed order. It never carries the file. The sums run in 32-bit floats where the app's do.

const RATE = 48000;
const STEP = 960;
const HOP = 240;
const WORDS = 12;
const TONES = [18000, 18500, 19000, 19500];
const SYNC = [0, 3, 1, 2, 3, 0];
const ORDER = Array.from({ length: 3 * WORDS }, (_, i) => ((i % WORDS) * 7 + Math.floor(i / WORDS) * 3) % WORDS);
const LENGTH = SYNC.length + ORDER.length;
const HISTORY = 700;
const f = Math.fround;

/** 12 bits the message must fit; [who] = the file it is about. */
function seal(what, value, who) {
  let x = 0xa53;
  for (const b of [what, value, who & 255, (who >>> 8) & 255, (who >>> 16) & 255]) {
    x ^= b << 4;
    for (let i = 0; i < 8; i++) x = x & 0x800 ? ((x << 1) ^ 0x80f) & 0xfff : (x << 1) & 0xfff;
  }
  return x;
}

export const Chirp = {
  RATE,
  SEEN: 0,
  PERCENT: 1,
  COARSER: 3,
  DONE: 4,
  JUMP: 5,
  KEEP: 6,
  SHIFT: 7,
  JUMP_DOWN: 8,
  /** The other side's Cancel: the sender stops too. */
  CANCEL: 9,
  /** Samples in one message: 0.84 s. */
  SAMPLES: LENGTH * STEP,

  name(what) {
    return ['seen', 'percent', '?', 'coarser', 'done', 'jump', 'keep', 'shift', 'down', 'cancel'][what] ?? '?';
  },

  /** The sound of one message, -1 to 1 (it uses 0.8 of that). */
  say(what, value, who) {
    const bits = (what << 20) | (value << 12) | seal(what, value, who);
    const words = Array.from({ length: WORDS }, (_, i) => (bits >>> (2 * (WORDS - 1 - i))) & 3);
    const tones = Array.from({ length: LENGTH }, (_, i) =>
      i < SYNC.length ? SYNC[i] : (words[ORDER[i - SYNC.length]] + Math.floor((i - SYNC.length) / WORDS)) % 4);
    const out = new Float32Array(Chirp.SAMPLES);
    tones.forEach((w, s) => {
      for (let i = 0; i < STEP; i++) {
        const edge = Math.min(1.0, Math.min(i, STEP - 1 - i) / 140.0); // soft edges: no click to be heard
        out[s * STEP + i] = 0.8 * edge * Math.sin(2 * Math.PI * TONES[w] * i / RATE);
      }
    });
    return out;
  },
};

/** Listens to sound at 48 kHz, piece by piece; calls told(what, value) for every message about file [who] that fits. */
export class Ear {
  constructor(who, told) {
    this.who = who;
    this.told = told;
    this.rest = new Float32Array(0);
    const probe = (tone, wave) => Float32Array.from({ length: STEP }, (_, i) => {
      const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (STEP - 1));
      return window * wave(2 * Math.PI * TONES[tone] * i / RATE);
    });
    this.cos = [0, 1, 2, 3].map(t => probe(t, Math.cos));
    this.sin = [0, 1, 2, 3].map(t => probe(t, Math.sin));
    this.power = Array.from({ length: HISTORY }, () => new Float64Array(4)); // a ring
    this.count = 0;
    this.kept = 0;
    this.usual = null;
    this.tick = 0;
    this.skip = 0;
  }

  hear(sound, length = sound.length) {
    const all = new Float32Array(this.rest.length + length);
    all.set(this.rest);
    all.set(length === sound.length ? sound : sound.subarray(0, length), this.rest.length);
    let at = 0;
    for (; at + STEP <= all.length; at += HOP) {
      const now = this.power[this.count % HISTORY];
      for (let t = 0; t < 4; t++) {
        let a = 0, b = 0;
        const c = this.cos[t], s = this.sin[t];
        for (let i = 0; i < STEP; i++) {
          const x = all[at + i];
          a = f(a + f(x * c[i]));
          b = f(b + f(x * s[i]));
        }
        now[t] = f(f(a * a) + f(b * b));
      }
      this.count++;
      this.kept = Math.min(this.kept + 1, HISTORY);
      this.look();
    }
    this.rest = all.slice(at);
  }

  /** The power of tone w at place s of the history, 0 = the oldest kept. */
  at(s, w) {
    return this.power[(this.count - this.kept + s) % HISTORY][w];
  }

  look() {
    const need = 4 * (LENGTH - 1) + 1;
    if (this.skip > 0) {
      this.skip--;
      return;
    }
    if (this.kept < need + 3) return;
    let usual = this.usual;
    if (!usual || ++this.tick % 25 === 0) {
      const v = new Float64Array(this.kept);
      usual = [0, 1, 2, 3].map(w => {
        for (let i = 0; i < this.kept; i++) v[i] = this.at(i, w);
        v.sort();
        return v[v.length >> 1] + 1e-12;
      });
      this.usual = usual;
    }
    const share = (s, w) => {
      let sum = 0;
      for (let i = 0; i < 4; i++) sum += this.at(s, i) / usual[i];
      return this.at(s, w) / usual[w] / sum;
    };
    const score = s => {
      let x = 0;
      for (let i = 0; i < SYNC.length; i++) x += share(s + 4 * i, SYNC[i]);
      return x / SYNC.length;
    };
    const from = this.kept - need - 2;
    const now = score(from);
    if (now < 0.5 || now < score(from - 1) || now < score(from + 1)) return;
    const votes = Array.from({ length: WORDS }, () => [0, 0, 0, 0]);
    ORDER.forEach((k, c) => {
      const turn = Math.floor(c / WORDS);
      for (let w = 0; w < 4; w++) votes[k][w] += Math.log(share(from + 4 * (SYNC.length + c), (w + turn) % 4) + 0.02);
    });
    let bits = 0;
    for (const v of votes) {
      let best = 0;
      for (let w = 1; w < 4; w++) if (v[w] > v[best]) best = w;
      bits = (bits << 2) | best;
    }
    const what = bits >>> 20;
    const value = (bits >>> 12) & 255;
    if (what <= Chirp.CANCEL && (bits & 0xfff) === seal(what, value, this.who)) {
      this.skip = 100;
      this.told(what, value);
    }
  }
}
