// Port of screen/Flows.kt: the receiving screen's story, the pace of the sender's screens, and taking a file in.
import { Meter } from '../meter.js';
import { Tuning } from '../tuning.js';

/**
 * looking, building, arrived. The tap on "Receive" was the yes: the first file seen is taken. A file is called arrived
 * only when its fingerprint fits. The fingerprint is worked out on the side here: until it is there, BUILDING.
 */
export class Reception {
  constructor(receiver, meter = new Meter()) {
    this.receiver = receiver;
    this.meter = meter;
    this.exact = null;
    this.checking = null;
  }

  /** This file is not taken again; the camera goes on looking. */
  refuse() {
    this.receiver.refuse();
    this.exact = null;
    this.checking = null;
  }

  /** Is the file here, and right? Only then the other side may be told. */
  get arrived() { return this.exact === true; }

  look(dots) {
    const receiver = this.receiver;
    const card = receiver.card;
    if (card) receiver.accept(); // from now on no other sender gets in between
    const stopped = receiver.stopped;
    // A file that was not here when the sender stopped is not taken, even if its last pieces came in with the stop.
    if (card && !stopped && receiver.done && this.exact === null && !this.checking) {
      const mine = this.checking = receiver.exact().then(fits => {
        if (this.checking === mine) this.exact = fits;
      });
    }
    let stage = 'BUILDING';
    if (!card) stage = 'LOOKING';
    else if (stopped && this.exact !== true && !this.checking) stage = 'STOPPED';
    else if (this.exact === true) stage = 'ARRIVED';
    else if (this.exact === false) stage = 'BROKEN';
    const share = receiver.share;
    const known = receiver.known;
    if (stage === 'BUILDING') this.meter.note(known);
    return {
      stage, card, id: receiver.id, share,
      // 100 is said only when every part is there.
      percent: receiver.done ? 100 : Math.min(99, Math.trunc(share * 100)),
      field: dots > 0 ? receiver.field(dots) : new Float32Array(0),
      speed: this.meter.speed(), secondsLeft: this.meter.left(receiver.pieces), tooBig: receiver.tooBig,
    };
  }
}

/** When the next screen of codes is due: a screen stays a whole number of the display's refreshes. Times in ns or ms. */
export class Pace {
  constructor(second = 1e9) {
    this.second = second;
    this.since = null;
    this.steps = 1;
    this.later = 0;
  }

  /** The next screen stays [by] refreshes longer. */
  shift(by) { this.later = by; }

  due(now, period) {
    return this.since === null || Math.floor((now - this.since + period / 2) / period) >= this.steps;
  }

  shown(now, period, hold, rate) {
    this.since = now;
    this.steps = Math.max(1, Math.round(hold * this.second / rate / period)) + this.later;
    this.later = 0;
  }

  reset() { this.since = null; }
}

export const MOST_BYTES = Tuning.MOST_BYTES;
