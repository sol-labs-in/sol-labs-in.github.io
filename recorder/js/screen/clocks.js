// Port of the app's Clocks.kt and Timeline.kt (what the recorder needs of them) and of VoiceLevel. Times in seconds.
import { clamp, ease, mix, breath } from './shapes.js';

const NEVER = 1e9;

// A value on its way from one number to another; can be redirected at any moment without a jump.
export class Fade {
  constructor(start) { this.from = this.to = start; this.begin = 0; this.length = 0; }
  at(t) {
    if (t <= this.begin) return this.from;
    if (t >= this.begin + this.length) return this.to;
    return mix(this.from, this.to, ease((t - this.begin) / this.length));
  }
  go(target, t, delay, seconds) { this.from = this.at(t); this.to = target; this.begin = t + delay; this.length = seconds; }
  set(value) { this.from = this.to = value; this.length = 0; }
  moving(t) { return t < this.begin + this.length; }
}

// Phases: OPEN (first screen and list), RECORDING, WORKING, DONE (hear the difference).
export class Timeline {
  constructor() {
    this.phase = 'OPEN';
    const names = { open: 1, importLabel: 1, button: 1, wide: 0, sun: 0, listening: 0, work: 0, number: 0, thin: 0, list: 0 };
    for (const [name, v] of Object.entries(names)) this[name] = new Fade(v);
    this.all = Object.keys(names).map(n => this[n]);
    this.goAt = -NEVER;
    this.endAt = -NEVER;
    this.recordAt = NEVER;
    this.stopAt = NEVER;
  }

  record(t) {
    this.phase = 'RECORDING';
    this.recordAt = t;
    this.stopAt = NEVER;
    this.open.go(0, t, 0, 0.45);
    this.button.go(0, t, 0, 0.45);
    this.sun.go(1, t, 0.1, 1.15);
    this.listening.go(1, t, 0.9, 0.5);
  }

  setting(t) { return ease((t - this.stopAt - 0.05) / 0.62); }
  sunSeen(t) { return 1 - ease((t - this.stopAt - 0.61) / 0.14); }
  stopPress(t) { const q = (t - this.stopAt) / 0.12; return Math.exp(-q * q); }
  opened(t) { return this.stopAt === NEVER ? 1 : ease((t - this.stopAt - 0.5) / 0.6); }

  go(t) {
    if (this.phase === 'RECORDING') return this.goOn(t);
    this.phase = 'WORKING';
    this.goAt = t;
    this.endAt = NEVER;
    this.stopAt = NEVER;
    this.wide.go(1, t, 0, 0.5);
    this.importLabel.go(0, t, 0, 0.15);
    this.open.go(0, t, 0, 0.45);
    this.thin.go(1, t, 0, 0.5);
    this.work.go(1, t, 0.45, 0.45);
    this.number.go(1, t, 0.45, 0.45);
  }

  // from the recording straight into the work
  goOn(t) {
    this.phase = 'WORKING';
    this.stopAt = t;
    this.goAt = t + 0.45;
    this.endAt = NEVER;
    this.listening.go(0, t, 0, 0.3);
    for (const now of [this.wide, this.thin, this.button]) now.set(1);
    this.importLabel.set(0);
    this.work.go(1, t, 0.9, 0.45);
    this.number.go(1, t, 0.9, 0.45);
  }

  // the work is done: "Just your voice." stands alone for a moment, then its own screen comes
  hear(t, stay) {
    this.phase = 'DONE';
    this.endAt = t;
    this.list.go(1, t, 0, 0.6);
    this.work.go(0, t, 0, 0.3);
    this.number.go(0, t, stay - 0.3, 0.3);
  }

  // straight from the first screen to a recording that is there already
  show(t) {
    this.phase = 'DONE';
    this.endAt = t - 10;
    this.open.go(0, t, 0, 0.35);
    this.button.go(0, t, 0, 0.35);
  }

  leaveHearing() { for (const now of [this.thin, this.button, this.wide, this.list]) now.set(0); }

  reset(t) {
    if (this.phase === 'WORKING') this.endAt = t;
    if (this.phase === 'RECORDING') this.sun.go(0, t, 0, 0.8); else this.sun.set(0);
    this.listening.go(0, t, 0, 0.3);
    this.button.go(1, t, 0.35, 0.45);
    this.wide.go(0, t, 0.1, 0.5);
    this.stopAt = NEVER;
    this.phase = 'OPEN';
    this.work.go(0, t, 0, 0.3);
    this.number.go(0, t, 0, 0.3);
    this.list.go(0, t, 0, 0.35);
    this.thin.go(0, t, 0.1, 0.5);
    this.importLabel.go(1, t, 0.4, 0.3);
    this.open.go(1, t, 0.35, 0.45);
  }

  dusty(x, t) { return ease((t - this.goAt - 0.45 - x * 0.35) / 0.7) * (1 - ease((t - this.endAt) / 0.3)); }
  grown(x, t) { return ease((t - this.goAt - 0.4 - x * 0.45) / 0.6) * (1 - ease((t - this.endAt - x * 0.15) / 0.4)); }
  changing(t) { return t < this.goAt + 1.6 || (t >= this.endAt && t <= this.endAt + 1) || this.all.some(f => f.moving(t)); }
  moving(t) { return this.phase === 'RECORDING' || this.phase === 'WORKING' || t < this.endAt + 1 || this.all.some(f => f.moving(t)); }
}

const FASTEST = 0.12, FASTEST_AT_END = 0.6, PIECE_SHOWN = 0.95, LAST_STRETCH = 0.6, PREPARING = 0.01;
const KINDS = ['UNKNOWN', 'MINUTES', 'ABOUT_ONE', 'UNDER_ONE', 'ALMOST'];

// Turns progress that comes in jumps into a number that glides; never faster than 12 % a second, never backwards.
export class ProgressClock {
  constructor() { this.begin(0); }
  begin(t) {
    Object.assign(this, { start: t, last: t, lane: null, left: null, leftAt: 0, finishing: 0, shown: 0, timeLeft: 'UNKNOWN', minutes: 0, wentUp: false });
  }
  // done of the work is behind; the piece that began at `since` ends at `soon` after about `seconds`
  report(done, soon, since, seconds, left) {
    this.lane = { done, soon, since, seconds };
    if (left !== null) {
      this.left = left;
      this.leftAt = since;
    }
  }
  finish() { if (!this.finishing) this.finishing = Math.max(0.02, Math.min(FASTEST_AT_END, (1 - this.shown) / LAST_STRETCH)); }
  get full() { return this.finishing > 0 && this.shown >= 1; }
  truth(t) {
    const waited = t - this.start;
    const waiting = PREPARING * clamp(waited / 3) + PREPARING * (1 - Math.exp(-Math.max(0, waited - 3) / 20));
    const n = this.lane;
    const worked = n ? n.done + (n.soon - n.done) * PIECE_SHOWN * clamp((t - n.since) / Math.max(0.2, n.seconds)) : 0;
    return Math.max(waiting, PREPARING + (1 - PREPARING) * worked);
  }
  update(t) {
    const dt = clamp(t - this.last, 0, 0.1);
    this.last = t;
    this.shown = this.finishing > 0 ? Math.min(1, this.shown + this.finishing * dt)
      : this.shown + clamp((this.truth(t) - this.shown) / 0.4, 0, FASTEST) * dt;
    this.say(t);
  }
  say(t) {
    if (this.left === null) return;
    const now = Math.max(0, this.left - (t - this.leftAt));
    const kind = now >= 90 ? 'MINUTES' : now >= 60 ? 'ABOUT_ONE' : now >= 15 ? 'UNDER_ONE' : 'ALMOST';
    const whole = Math.max(2, Math.round(now / 60));
    const first = this.timeLeft === 'UNKNOWN';
    const rank = KINDS.indexOf(kind), was = KINDS.indexOf(this.timeLeft);
    const less = rank > was || (rank === was && whole < this.minutes);
    const slower = !this.wentUp && !first && rank <= was && kind === 'MINUTES' && whole > this.minutes * 1.4;
    if (!first && !less && !slower) return;
    if (slower) this.wentUp = true;
    this.timeLeft = kind;
    this.minutes = kind === 'MINUTES' ? whole : 0;
  }
}

// The sun while it listens: swells quickly with every word and sinks back slowly; in pauses it breathes by itself.
export class ListeningSun {
  constructor() { this.begin(); }
  begin() { this.voice = 0; this.pulse = 0; }
  get size() { return 1 + 0.30 * this.pulse; }
  get glow() { return 0.10 + 0.90 * this.pulse; }
  update(t, dt, level) {
    const to = level * level;
    this.voice += (to - this.voice) * (1 - Math.exp(-dt / (to > this.voice ? 0.06 : 0.20)));
    this.pulse = this.voice + (1 - this.voice) * 0.30 * breath(t);
  }
}

// How much somebody is speaking right now, 0..1, on whatever microphone: between the quiet of the room and the peaks of
// this voice. One value for every 20 ms.
export class VoiceLevel {
  constructor() { this.quiet = 0; this.loud = 0; this.begun = false; }
  next(loudness) {
    const LEAST_SPAN = 16, SILENCE = -78;
    const db = Math.max(loudness, SILENCE);
    if (!this.begun) {
      this.begun = true;
      this.quiet = db;
      this.loud = db + LEAST_SPAN;
    }
    this.quiet += db < this.quiet ? (db - this.quiet) * 0.2 : 0.03;
    this.loud += db > this.loud ? (db - this.loud) * 0.3 : -0.02;
    this.loud = Math.max(this.loud, this.quiet + LEAST_SPAN);
    return clamp((db - this.quiet - 5) / (this.loud - this.quiet - 8));
  }
}
