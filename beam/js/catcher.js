// Port of core/Catcher.kt: the whole receiving chain but for the reading itself. A reader asks plan() where and how to
// look at its picture, reads it, and hands what it found to took().
import { Tuning } from './tuning.js';
import { Gaze, boxOf, pixelsADot, tooFar } from './gaze.js';
import { Ladder } from './ladder.js';
import { seen } from './talk.js';
import { Screens, forReader } from './looked.js';

export class Catcher {
  /** [looked] = a Looked, for a reader that may see only some of the screens (the page's; the app has none). */
  constructor(receiver, talker = null, clock = () => Math.floor(performance.now()), looked = null) {
    this.receiver = receiver;
    this.talker = talker;
    this.clock = clock;
    this.looked = looked;
    /** [shown, got] as the rules and the light are told. */
    this.judged = [0, 0];
    this.taken = 0;
    this.readable = 0;
    this.torn = 0;
    this.pixelsADot = 0;
    this.codes = 0;
    /** The milliseconds the last picture took to read. */
    this.lastMillis = 0;
    this.farAt = null;
    this.blind = 0;
    this.gaze = null;
    this.ladder = new Ladder();
    /** Pictures still to be read at full size after a halved one fell short (the page's own; the app reads all whole). */
    this.wholeFor = 0;
  }

  /** Codes are seen but too small to be read: the person should move closer. */
  get tooFar() { return this.farAt !== null && this.clock() - this.farAt < Tuning.CLOSER_SHOWN_MS; }
  get trying() { return this.talker?.trying ?? false; }

  plan(width, height) {
    if (!this.gaze || this.gaze.width !== width || this.gaze.height !== height) this.gaze = new Gaze(width, height);
    // A sender that has never echoed a word won't try what is asked of it: a slow reader, which asks where it used not
    // to, goes on reading as before.
    const trying = this.trying && !(this.looked?.slow && !this.receiver.says?.heard);
    // Dots large in the picture: half of it says as much. Not while codes are being missed or a finer speed is tried.
    const half = this.pixelsADot >= Tuning.HALVE_FROM_PIXELS_A_DOT && this.blind === 0 && this.wholeFor === 0 && !trying;
    return { gaze: this.gaze, look: this.gaze.look(), ladder: this.ladder.plan(trying), half, at: this.clock() };
  }

  /** What was read in one picture ([read] = what ladder.js readWays returned). True = also look for unreadable codes. */
  took(plan, read) {
    if (plan.half && read.found.filter(f => f.whole).length < Math.max(1, plan.ladder.expected)) this.wholeFor = Tuning.WHOLE_AFTER_A_MISS;
    else if (this.wholeFor > 0) this.wholeFor--;
    this.ladder.learn(plan.ladder, read);
    let good = 0, sized = 0, pixels = 0;
    const boxes = [];
    const screens = new Screens();
    for (const f of read.found) {
      const here = this.receiver.takeCode(f.bytes, 0, f.bytes.length, screens);
      if (here > 0) { // somebody else's code doesn't draw the gaze
        boxes.push(boxOf(f));
        const p = pixelsADot(f);
        if (p !== null) {
          pixels += p;
          sized++;
        }
      }
      good += here;
    }
    plan.gaze.saw(boxes);
    const dot = sized > 0 ? pixels / sized : null;
    let [shown, got] = this.receiver.flow;
    let speeds = this.receiver.speeds;
    if (this.looked) {
      shown = this.looked.picture(plan.at, screens, speeds, shown, this.receiver.id);
      if (this.looked.slow) speeds = forReader(speeds, this.looked.rate, this.receiver.says?.step ?? 0);
    }
    this.judged = [shown, got];
    this.talker?.picture(seen(good > 0, shown, got, this.receiver.says, speeds, screens.size > 1, dot));
    this.taken++;
    this.codes += boxes.length;
    if (screens.size > 1) this.torn++;
    if (dot !== null) this.pixelsADot = dot;
    if (good > 0) {
      this.readable++;
      this.blind = 0;
      this.farAt = null;
    } else {
      this.blind++;
    }
    return this.blind >= Tuning.CLOSER_AFTER && this.blind % Tuning.CLOSER_EVERY === 0;
  }

  /** The whole picture read once more for codes that are seen but can't be read. */
  sawBroken(finds, width, height) {
    if (tooFar(finds, width, height)) this.farAt = this.clock();
  }

  /** The box around the codes seen lately and the size of the picture it is in; null = none. */
  lately(room) {
    const box = this.gaze?.codes(room);
    return box ? { box, width: this.gaze.width, height: this.gaze.height } : null;
  }

  /** How many reading threads for a device with [cores]. */
  static readers(cores) {
    return Math.min(Tuning.READERS_MOST, Math.max(Tuning.READERS_LEAST, cores - Tuning.CORES_LEFT_FREE));
  }
}
