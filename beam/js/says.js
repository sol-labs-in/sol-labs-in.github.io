// Port of core/Says.kt: what the sender says about itself in every blip (4 bytes), and the speeds its card lists.

export class Says {
  constructor(step, trial, dot, screen, heard, count) {
    this.step = step;
    this.trial = trial;
    this.dot = dot;
    this.screen = screen;
    this.heard = heard;
    this.count = count;
  }

  pack() {
    return ((Math.min(this.step, 31) << 27) | (this.trial ? 1 << 26 : 0) | ((this.count & 3) << 24) | ((this.heard & 255) << 16) |
      (Math.min(255, Math.max(0, this.dot)) << 8) | (this.screen & 255)) | 0;
  }

  static unpack(v) {
    return new Says(v >>> 27, (v & (1 << 26)) !== 0, (v >>> 8) & 255, v & 255, (v >>> 16) & 255, (v >>> 24) & 3);
  }

  /** How a chirp is repeated back: what it was, and the last 4 bits of its value. 0 = nothing was heard. */
  static echo(what, value) {
    return ((what + 1) << 4) | (value & 15);
  }
}

/** The step of a sender that is stopping. */
Says.STOP = 31;

/** One of the sender's speeds as its card tells: dots in hundredths of a millimetre, blips on a screen, screens a second. */
export class Rung {
  constructor(dot, load, perSecond) {
    this.dot = dot;
    this.load = load;
    this.perSecond = perSecond;
  }

  get blipsASecond() {
    return this.load * this.perSecond;
  }

  static write(rungs, out, at) {
    const some = rungs.slice(0, Rung.MOST);
    out[at] = some.length;
    some.forEach((r, i) => {
      out[at + 1 + 3 * i] = Math.min(255, Math.max(0, r.dot));
      out[at + 2 + 3 * i] = r.load & 255;
      out[at + 3 + 3 * i] = r.perSecond & 255;
    });
  }

  static read(body, at) {
    const n = body[at];
    if (n > Rung.MOST) return [];
    return Array.from({ length: n }, (_, i) => new Rung(body[at + 1 + 3 * i], body[at + 2 + 3 * i], body[at + 3 + 3 * i]));
  }
}

Rung.MOST = 24;
