// Port of core/Show.kt: what the sender shows, screen after screen. Blip numbers only ever go up, whatever the level
// does, and the card takes one blip's place about twice a second.
import { Tuning } from './tuning.js';
import { Blip } from './blip.js';
import { Qr } from './qr.js';
import { Step } from './wall.js';
import { Rung, Says } from './says.js';
import { Sender } from './sender.js';

export class Show {
  constructor(sender, screenWidth, screenHeight, refresh, { first = 0, pixelsPerMm = 16.0, only = null } = {}) {
    this.sender = sender;
    this.screenWidth = screenWidth;
    this.screenHeight = screenHeight;
    this.refresh = refresh;
    this.pixelsPerMm = pixelsPerMm;
    this.only = only;
    /** The speeds of this screen, from safe to bold; [level] is one of them. */
    this.steps = this.stepsFor();
    this.at = this.firstStep();
    this.trial = false;
    this.heard = 0;
    this.count = 0;
    /** The sender cancels: from the next screen on every blip says Says.STOP. */
    this.stopping = false;
    this.next = first;
    this.screens = 0;
    this.cards = 0;
    this.sinceCard = Infinity;
    this.desk = new Sender.Desk();
  }

  stepsFor() {
    return this.only ? [this.only] : Step.all(this.screenWidth, this.screenHeight, this.pixelsPerMm);
  }

  /** Where to begin: dots that surely can be read. */
  firstStep() {
    let found = -1;
    this.steps.forEach((s, i) => { if (s.wall.dot / this.pixelsPerMm >= Tuning.FIRST_DOT_MM) found = i; });
    return Math.max(0, found);
  }

  get level() { return this.at; }
  set level(value) { this.at = Math.min(this.steps.length - 1, Math.max(0, value)); }

  hundredths(step) {
    return Math.round(100 * step.wall.dot / this.pixelsPerMm);
  }

  /** The room for the codes has changed: new [steps], another [level]. Blip numbers go on from where they are. */
  resize(width, height) {
    const had = this.steps[Math.min(this.level, this.steps.length - 1)];
    this.screenWidth = width;
    this.screenHeight = height;
    this.steps = this.stepsFor();
    // What was read before will be read again: dots of the same size, or larger.
    let found = -1;
    this.steps.forEach((s, i) => { if (s.wall.dot >= had.wall.dot && s.perSecond <= had.perSecond) found = i; });
    this.level = Math.max(0, found);
  }

  /** Refresh steps that one of [perSecond] screens stays: whole ones. */
  hold(perSecond) {
    const whole = Math.max(1, Math.round(this.refresh / perSecond));
    return this.refresh / whole > perSecond * (1 + Tuning.RATE_SPARE) ? whole + 1 : whole;
  }

  /** The speeds as the card tells them. */
  rungs() {
    return this.steps.map(s => new Rung(this.hundredths(s), s.load, s.perSecond));
  }

  draw() {
    const at = Math.min(this.level, this.steps.length - 1);
    const step = this.steps[at];
    const wall = step.wall;
    const hold = this.hold(step.perSecond);
    const version = (wall.side - 17) / 4;
    const says = new Says(this.stopping ? Says.STOP : at, this.trial, this.hundredths(step), this.screens % 256, this.heard, this.count).pack();
    const dots = new Uint8Array(wall.width * wall.height);
    const data = new Uint8Array(step.blips * Blip.BYTES);
    const every = Math.max(1, Math.round(this.refresh / hold * Tuning.CARD_EVERY_MS / 1000));
    const cardIn = this.sinceCard >= every - 1 ? this.screens % wall.codes : -1;
    this.sinceCard = cardIn >= 0 ? 0 : this.sinceCard + 1;
    for (let code = 0; code < wall.codes; code++) {
      for (let b = 0; b < step.blips; b++) {
        if (code === cardIn && b === 0) this.sender.cardBlip(this.cards++, data, 0, says, this.rungs());
        else this.sender.blip(this.next++, data, b * Blip.BYTES, this.desk, says);
      }
      Qr.draw(data, data.length, version, dots, wall.topOf(code) * wall.width + wall.leftOf(code), wall.width);
    }
    return { step, dots, hold, level: at, number: this.screens++ };
  }
}
