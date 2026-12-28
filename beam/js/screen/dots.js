// Port of screen/Dots.kt: the field of small dots.

export class Dots {
  constructor(most) {
    this.most = most;
    this.lit = new Float32Array(most);
    this.whole = new Float64Array(most).fill(-100);
    this.hit = new Float64Array(most).fill(-100);
    this.had = new Float32Array(most);
    this.part = [];
  }

  clear() {
    this.lit.fill(0);
    this.had.fill(0);
    this.hit.fill(-100);
    this.whole.fill(-100);
  }

  /** Moves the dots towards [share] (of each part, how much is solved); [t] and [dt] in seconds. */
  follow(share, t, dt) {
    const n = Math.min(this.most, share.length);
    if (this.part.length !== n) {
      const at = Array.from({ length: n }, (_, i) => chance(i, 6));
      this.part = Array.from({ length: n }, (_, i) => i).sort((a, b) => at[a] - at[b]);
      this.had.fill(0);
    }
    const step = dt / 0.3;
    for (let i = 0; i < n; i++) {
      const now = share[this.part[i]];
      if (now > this.had[i]) this.hit[i] = t - 0.12 * chance(i, 7); // not all in one beat
      this.had[i] = now;
      const to = now >= Dots.lightsAt(i) ? 1 : now * PART;
      const was = this.lit[i];
      this.lit[i] = to > was ? Math.min(to, was + step) : to;
      if (was < 1 && this.lit[i] >= 1) this.whole[i] = t;
    }
  }

  /** 0 to 1: a piece of dot i's part has just come in. */
  twinkle(i, t) { return Math.min(1, Math.max(0, 1 - (t - this.hit[i]) / 0.4)); }
  /** 0 to 1: how freshly dot i became whole. */
  fresh(i, t) { return Math.min(1, Math.max(0, 1 - (t - this.whole[i]) / 0.7)); }

  static lightsAt(i) { return Math.fround(0.02 + 0.97 * chance(i, 5)); }
  /** The first screen: is dot i on at time t? */
  static drift(i, t) {
    const speed = 0.25 + 0.5 * chance(i, 2);
    const wave = Math.sin(t * speed + 2 * Math.PI * chance(i, 3));
    return Math.min(1, Math.max(0, (wave - 0.25) * 4));
  }
  static spark(i, t) { return chance(i, 4) > 0.06 ? 0 : Dots.drift(i, t); }
  /** Arrived: these few keep a glow. */
  static star(i) { return chance(i, 9) > 0.965; }
}

const PART = 0.45;

export function chance(i, salt) {
  let x = (Math.imul(i + 1, -0x61c88647) + Math.imul(salt, 0x2545f491)) | 0;
  x ^= x >>> 15;
  x = Math.imul(x, -0x7a143595);
  x ^= x >>> 13;
  return (x >>> 8) / 16777216;
}
