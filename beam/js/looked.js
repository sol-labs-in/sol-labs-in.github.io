// The page's own (the app's reader keeps up with the screen and has no need of it): what a reader that sees only some of
// the sender's screens is judged by. The rules in talk.js stay as ported; only what they are fed changes, and only for a
// slow reader:
//  - "shown" is what stood on the screens its pictures really looked at, not on every screen that went by;
//  - a picture in which nothing could be read looked at a screen too, and that screen counts as missed (or bad reading
//    would look perfect): which one it was, the screens read before and after it tell;
//  - the speeds carry what this reader can take of them: no more screens a second than it looks at.

/**
 * A reader first measured below CLEARLY_SLOW pictures a second is slow at once (the first word chirped on the plain
 * count could hold the sender down for long). Any other becomes slow only after SLOW_AFTER_MS on end below SLOW_BELOW;
 * a slow one stays so until it manages FAST. The marks leave room for what the measure wavers: a reader of 25 or more is
 * not counted slow for a dip, and one near a mark doesn't flip to and fro.
 */
export const CLEARLY_SLOW = 20;
export const SLOW_BELOW = 23;
export const SLOW_AFTER_MS = 1000;
export const FAST = 25;
/** The pictures' rate is measured over this long, and says nothing before it spans a second. */
const OVER_MS = 3000;
const TELLS_MS = 1000;
/** This long without a readable picture: which screens were missed can no longer be told apart. */
const LOST_MS = 3000;
/** A bolder speed is only worth climbing to if it carries this much more for this reader. */
const CLEARLY_MORE = 1.1;

/** What one picture read, screen by screen: handed to the receiver, which adds every blip it takes. */
export class Screens {
  constructor() { this.seen = new Map(); }

  add(screen, step, card) {
    let s = this.seen.get(screen);
    if (!s) this.seen.set(screen, s = { step, blips: 0, card: false });
    if (card) s.card = true;
    else s.blips++;
  }

  get size() { return this.seen.size; }
}

export class Looked {
  constructor() {
    this.times = []; // when the latest pictures were taken
    this.id = null;
    this.forget();
    this.fed = 0;
    this.plain = 0;
    this.slow = false;
    this.below = null; // since when the rate has been under SLOW_BELOW
    this.measured = false;
  }

  forget() {
    this.read = []; // the latest readable pictures, in the order they were taken: {at, screen, load}
    this.blank = []; // unreadable ones whose screen isn't known yet
    this.counted = new Set(); // screens already counted as looked at
  }

  /** Pictures a second lately; 0 = too few to tell. */
  get rate() {
    const n = this.times.length;
    if (n < 4) return 0;
    const span = Math.max(...this.times) - Math.min(...this.times);
    return span >= TELLS_MS ? (n - 1) * 1000 / span : 0;
  }

  /**
   * One picture: [at] when it was taken, [screens] what it read, [speeds] from the card, [shown] as the receiver counts
   * it, [id] of the file. Returns the "shown" to judge by. Pictures may come a little out of order.
   */
  picture(at, screens, speeds, shown, id) {
    if (id !== this.id) {
      this.id = id;
      this.forget();
      this.fed = this.plain = 0;
    }
    this.times.push(at);
    const newest = Math.max(...this.times);
    this.times = this.times.filter(t => t >= newest - OVER_MS);
    const rate = this.rate;
    if (rate >= SLOW_BELOW || rate === 0) this.below = null;
    else this.below ??= newest;
    if (rate >= FAST) this.slow = false;
    else if (!this.measured && rate > 0 && rate < CLEARLY_SLOW) this.slow = true;
    else if (this.below !== null && newest - this.below >= SLOW_AFTER_MS) this.slow = true;
    if (rate > 0) this.measured = true;
    let added = screens.size ? this.sawScreens(at, screens, speeds) : 0;
    if (!screens.size && this.read.length) this.blank.push(at);
    added += this.settle();
    this.fed += this.slow ? added : shown - this.plain;
    this.plain = shown;
    return this.fed;
  }

  /** A readable picture: one screen's worth for it, if it looked at any screen not yet counted. */
  sawScreens(at, screens, speeds) {
    const last = this.read[this.read.length - 1];
    let lost = 0;
    if (last && at - last.at > LOST_MS) {
      // too long to tell which screens they were: each of those unreadable pictures counts as one
      lost = this.blank.filter(t => t > last.at && t < at).length * last.load;
      this.forget();
    }
    // screen numbers go round at 256: taken as near as can be to the picture read nearest in time
    let near = null;
    for (const r of this.read) if (!near || Math.abs(r.at - at) < Math.abs(near.at - at)) near = r;
    let most = null, fresh = false;
    for (const [number, s] of screens.seen) {
      const screen = near ? near.screen + ((((number - near.screen) % 256) + 384) % 256) - 128 : number;
      const speed = speeds[s.step];
      // until the card tells the speeds, a screen counts for what was read of it
      const load = speed ? Math.max(speed.load - (s.card ? 1 : 0), s.blips) : s.blips;
      if (!most || s.blips > most.blips) most = { screen, load, blips: s.blips };
      if (!this.counted.has(screen)) fresh = true;
      this.counted.add(screen);
    }
    let i = this.read.length;
    while (i > 0 && this.read[i - 1].at > at) i--;
    this.read.splice(i, 0, { at, screen: most.screen, load: most.load });
    if (this.read.length > 12) this.read.shift();
    if (this.counted.size > 600) for (const s of this.counted) if (s < most.screen - 300) this.counted.delete(s);
    // half of one screen and half of the next in one picture is one screen's worth, not two
    return (fresh ? most.load : 0) + lost;
  }

  /** Each unreadable picture with a readable one before and after it: its screen counts, unless it already does. */
  settle() {
    if (this.blank.length > 200) this.blank.splice(0, this.blank.length - 200);
    let added = 0;
    this.blank = this.blank.filter(at => {
      const i = this.read.findIndex(r => r.at > at);
      if (i < 0) return true; // the next readable one will tell
      if (i === 0) return false;
      const a = this.read[i - 1], b = this.read[i];
      if (b.at - a.at > LOST_MS) return false;
      const screen = a.screen + Math.round((at - a.at) / (b.at - a.at) * (b.screen - a.screen));
      if (!this.counted.has(screen)) {
        this.counted.add(screen);
        added += screen - a.screen <= b.screen - screen ? a.load : b.load;
      }
      return false;
    });
    return added;
  }
}

/**
 * The speeds as a reader of [rate] pictures a second has them: no speed carries more screens a second than it looks at,
 * and the list ends at the last one that carries clearly more than the safer ones (but never short of [step], where the
 * sender stands). So of speeds that carry about the same, the one with the largest dots is where it stops.
 */
export function forReader(speeds, rate, step) {
  const mine = speeds.map(s => ({ dot: s.dot, load: s.load, perSecond: s.perSecond, blipsASecond: s.load * Math.min(s.perSecond, rate) }));
  let last = 0;
  mine.forEach((s, i) => {
    const top = mine[last];
    // the same dots with screens changing faster stay: nothing is finer to read, and the camera's timing suits one better
    if (s.blipsASecond > top.blipsASecond * CLEARLY_MORE || (s.dot === top.dot && s.blipsASecond >= top.blipsASecond)) last = i;
  });
  return mine.slice(0, Math.max(last, step) + 1);
}
