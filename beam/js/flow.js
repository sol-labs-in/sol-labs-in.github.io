// Port of core/Flow.kt: how much of what the sender shows is really caught.
const SPAN = 1 << 14; // numbers remembered: seconds of the boldest level

export class Flow {
  constructor() {
    /** Blips the sender has shown since the first one seen, and how many different ones of them came in. */
    this.shown = 0;
    this.got = 0;
    this.to = -1;
    this.lately = new Uint32Array(SPAN / 32);
  }

  saw(number) {
    if (this.to < 0) this.to = number - 1;
    if (number > this.to) {
      if (number - this.to >= SPAN) this.lately.fill(0);
      else for (let n = this.to + 1; n <= number; n++) this.set(n, false);
      this.shown += number - this.to;
      this.to = number;
    } else if (this.to - number >= SPAN) {
      return;
    }
    if (this.has(number)) return;
    this.set(number, true);
    this.got++;
  }

  has(n) {
    return ((this.lately[(n % SPAN) >>> 5] >>> (n % 32)) & 1) !== 0;
  }

  set(n, on) {
    const at = (n % SPAN) >>> 5;
    const bit = 1 << (n % 32);
    this.lately[at] = on ? this.lately[at] | bit : this.lately[at] & ~bit;
  }
}
