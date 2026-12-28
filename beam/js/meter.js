// Port of core/Meter.kt: honest speed and time left, from what was learned in the last few seconds.
import { Tuning } from './tuning.js';

export class Meter {
  constructor(over = Tuning.SPEED_OVER_MS, clock = () => Math.floor(performance.now())) {
    this.over = over;
    this.clock = clock;
    this.marks = []; // [ms, pieces]
  }

  /** Call a few times a second with the number of pieces known. */
  note(known) {
    const now = this.clock();
    const marks = this.marks;
    if (marks.length && known < marks[marks.length - 1][1]) marks.length = 0; // another file
    marks.push([now, known]);
    while (marks.length > 2 && now - marks[1][0] >= this.over) marks.shift();
  }

  /** Bytes of the file a second, or null. */
  speed() {
    const marks = this.marks;
    if (marks.length < 2) return null;
    const ms = marks[marks.length - 1][0] - marks[0][0];
    if (ms < Tuning.SPEED_AFTER_MS) return null;
    return (marks[marks.length - 1][1] - marks[0][1]) * Tuning.PIECE_BYTES * 1000.0 / ms;
  }

  /** Seconds until [pieces] are known, or null. */
  left(pieces) {
    const speed = this.speed();
    if (speed === null || speed <= 0) return null;
    return Math.max(0, pieces - this.marks[this.marks.length - 1][1]) * Tuning.PIECE_BYTES / speed;
  }
}
