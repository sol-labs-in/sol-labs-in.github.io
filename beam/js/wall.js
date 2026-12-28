// Port of core/Wall.kt and core/Step.kt: how the codes stand on the sender's screen, and every speed worth having on it.
import { Tuning } from './tuning.js';
import { Blip } from './blip.js';
import { Qr } from './qr.js';

/** Sizes are in dots (a code's small squares); [dot] is the whole number of screen pixels one dot gets. */
export class Wall {
  constructor(cols, rows, side, dot) {
    this.cols = cols;
    this.rows = rows;
    this.side = side;
    this.dot = dot;
  }

  get width() { return this.cols * (this.side + Tuning.QUIET_DOTS) + Tuning.QUIET_DOTS; }
  get height() { return this.rows * (this.side + Tuning.QUIET_DOTS) + Tuning.QUIET_DOTS; }
  get codes() { return this.cols * this.rows; }

  /** Top left dot of code number i, counted row by row. */
  leftOf(i) { return Tuning.QUIET_DOTS + (i % this.cols) * (this.side + Tuning.QUIET_DOTS); }
  topOf(i) { return Tuning.QUIET_DOTS + Math.floor(i / this.cols) * (this.side + Tuning.QUIET_DOTS); }
}

/** One speed: how the codes stand, [blips] in every code, and how many screens a second. */
export class Step {
  constructor(wall, blips, perSecond) {
    this.wall = wall;
    this.blips = blips;
    this.perSecond = perSecond;
  }

  get load() { return this.wall.codes * this.blips; }
  get worth() { return this.load * (1 - Tuning.ROW_RISK / Math.min(this.wall.cols, this.wall.rows)); }

  /**
   * Every speed worth having on a screen with w x h pixels for the codes, from safe to bold. For each size of dot the
   * codes fill the room as well as they can; a speed is in the list only if it carries clearly more than the one before.
   */
  static all(w, h, pixelsPerMm = 16.0) {
    const steps = [];
    const first = Math.max(1, Math.trunc(Math.min(w, h) / (Qr.side(Qr.versionFor(Blip.BYTES)) + 2 * Tuning.QUIET_DOTS)));
    for (let dot = first; dot >= 1; dot--) {
      if (dot / pixelsPerMm < Tuning.LEAST_DOT_MM && steps.length) break; // no camera reads them
      const best = fill(w, h, dot);
      if (!best) continue;
      for (const rate of Tuning.RATES) {
        const step = new Step(best.wall, best.blips, rate);
        const last = steps[steps.length - 1];
        if (!last || step.load * rate >= last.load * last.perSecond * Tuning.STEP_AT_LEAST) steps.push(step);
      }
    }
    // A screen too small for even one code at one pixel a dot (no real one is): it is drawn all the same.
    if (!steps.length) steps.push(new Step(new Wall(1, 1, Qr.side(Qr.versionFor(Blip.BYTES)), 1), 1, Tuning.RATES[0]));
    return steps;
  }
}

/** The most blips that dots of [dot] pixels can show; of several ways the one with the most codes, which are smaller. */
function fill(w, h, dot) {
  let best = null;
  for (let blips = 1; blips <= Tuning.MOST_BLIPS; blips++) {
    const side = Qr.side(Qr.versionFor(blips * Blip.BYTES));
    const cell = side + Tuning.QUIET_DOTS;
    const across = Math.trunc((Math.trunc(w / dot) - Tuning.QUIET_DOTS) / cell);
    const down = Math.trunc((Math.trunc(h / dot) - Tuning.QUIET_DOTS) / cell);
    for (let cols = 1; cols <= Math.min(across, Tuning.MOST_CODES); cols++) {
      const rows = Math.min(down, Math.trunc(Tuning.MOST_CODES / cols));
      if (rows < 1) continue;
      const step = new Step(new Wall(cols, rows, side, dot), blips, 0);
      if (!best || step.worth > best.worth || (step.worth === best.worth && step.wall.codes > best.wall.codes)) best = step;
    }
  }
  return best;
}
