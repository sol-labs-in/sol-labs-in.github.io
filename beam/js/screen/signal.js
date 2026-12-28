// Port of screen/Signal.kt: the light around the camera's window, how well the codes come in, as a traffic light.
import { NEON } from './glow.js';

const OVER_MS = 3000;
/** Nothing read for this long = lost. */
const LOST_MS = 1200;
const STAY_MS = 600;
// Yellow is rare: only far below what a slow transfer by hand still does.
const READ_LEAST = 0.35;
const CAUGHT_LEAST = 0.08;

/** 'NONE' = no code was read yet, so there is nothing to lose; 'GOOD', 'WEAK', 'LOST'. */
export class SignalLight {
  constructor() {
    this.lately = [];
    this.readAt = 0;
    this.last = 0;
    this.changedAt = -Infinity; // so that the light doesn't flicker
    this.signal = 'NONE';
  }

  /** Pictures [taken] and [readable], codes' parts [shown] by the sender and [got], all since the beginning. */
  see(ms, taken, readable, shown, got, trying) {
    if (readable < this.last) this.lately.length = 0; // another camera: its counts begin again
    if (readable !== this.last) this.readAt = ms;
    this.last = readable;
    if (trying) { // unreadable pictures say nothing about the hand while a bolder speed is tried
      this.lately.length = 0;
      if (this.signal !== 'NONE') this.readAt = ms;
      return this.signal;
    }
    const lately = this.lately;
    lately.push({ ms, taken, readable, shown, got });
    while (lately.length > 1 && ms - lately[1].ms >= OVER_MS) lately.shift();
    const was = this.signal;
    if (was === 'NONE' && this.readAt === 0) return was;
    const from = lately[0];
    const pictures = taken - from.taken;
    const parts = shown - from.shown;
    let now;
    if (ms - this.readAt >= LOST_MS) now = 'LOST';
    else if (was === 'NONE' || was === 'LOST') now = 'GOOD'; // the light judges afresh from here
    else if (ms - from.ms < Math.trunc(OVER_MS * 9 / 10) || pictures < 5) now = was;
    else if (readable - from.readable < READ_LEAST * pictures || (parts > 0 && got - from.got < CAUGHT_LEAST * parts)) now = 'WEAK';
    else now = 'GOOD';
    const afresh = was === 'NONE' || was === 'LOST';
    if (now !== was && (now === 'LOST' || afresh || ms - this.changedAt >= STAY_MS)) {
      if (afresh) lately.length = 0;
      this.signal = now;
      this.changedAt = ms;
    }
    return this.signal;
  }
}

export const LIGHTS = Object.freeze({ GOOD: NEON, WEAK: 0xffcc00, LOST: 0xff3b30 });

/** The red light blinks slowly, three times in two seconds: well under what can hurt people. */
export const blink = seconds => Math.fround(0.6 + 0.4 * Math.cos(2 * Math.PI * 1.5 * seconds));
