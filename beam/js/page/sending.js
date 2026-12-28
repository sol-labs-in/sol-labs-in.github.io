// One file being shown (the app's Sending.kt): screens of codes drawn ahead in a worker, put up on whole steps of the
// display, and the microphone that hears what the other side says about them.
import { Tuning } from '../tuning.js';
import { Conductor } from '../talk.js';
import { Ear, Chirp } from '../chirp.js';
import { Meter } from '../meter.js';
import { Pace } from '../screen/flows.js';
import { hear } from './audio.js';

export class Sending {
  /**
   * [file] = {bytes, name, type, id}; [screen] = the Screen; [display] = {refresh, pixelsPerMm};
   * [on] = {ready(card, pieces), heard(), trouble(t)}.
   */
  constructor(file, screen, display, on) {
    this.screen = screen;
    this.on = on;
    this.rate = display.refresh;
    this.conductor = null;
    this.ready = [];
    this.asked = 0;
    this.round = 0;
    this.stopping = false;
    this.alive = true;
    this.running = false;
    this.pace = new Pace(1000);
    this.shifted = 0;
    this.screens = 0;
    this.meter = new Meter(10_000); // how fast the percent it hears go up
    this.hearing = null;
    this.listening = false;
    // for the numbers
    this.top = 0;
    this.shown = null; // the codes on the screen now: {level, wall, blips, perSecond}
    this.rate1 = 0; // screens of codes put up in the last second
    this.marks = [];
    this.mic = { state: 'not asked', pieces: 0 };
    this.asking = 0; // tells a late answer from the newest one
    this.lastHeard = null;
    const room = screen.codesRoom();
    this.room = [room.width, room.height];
    this.worker = new Worker(new URL('./show-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = e => this.made(e.data);
    this.worker.onerror = () => on.trouble('UNABLE');
    this.worker.postMessage({
      type: 'file', bytes: file.bytes, name: file.name, kind: file.type, id: file.id, width: room.width, height: room.height,
      refresh: this.rate, pixelsPerMm: display.pixelsPerMm,
    }, [file.bytes.buffer]);
  }

  made(m) {
    if (!this.alive) return;
    if (m.type === 'ready') {
      this.id = m.id;
      this.pieces = m.pieces;
      this.conductor = new Conductor(m.level, m.top);
      this.top = m.top;
      this.ear = new Ear(m.id, (what, value) => this.told(what, value));
      this.on.ready(m.card, m.pieces);
      this.fill();
      this.listen();
    } else if (m.type === 'screen') {
      if (m.round !== this.round) return;
      this.asked--;
      this.ready.push(m);
    } else if (m.type === 'resized') {
      if (m.round !== this.round) return;
      this.conductor.turned(m.level, m.first, m.top);
      this.turning = false;
      this.top = m.top;
      this.fill();
    } else if (m.type === 'failed') {
      this.on.trouble(m.trouble);
    }
  }

  told(what, value) {
    if (!this.alive) return;
    this.lastHeard = { text: `${Chirp.name(what)} ${value}`, at: performance.now(), count: (this.lastHeard?.count ?? 0) + 1 };
    this.conductor.told(what, value);
    // It has trouble reading: no colours for a while.
    if (what === Chirp.COARSER || what === Chirp.JUMP_DOWN) this.screen.codes.plainUntil = performance.now() + 10_000;
    this.on.heard();
  }

  /** Screens drawn and waiting. */
  fill() {
    if (!this.conductor || this.turning) return;
    while (this.alive && this.ready.length + this.asked < Tuning.DRAWN_AHEAD) {
      const c = this.conductor;
      this.asked++;
      this.worker.postMessage({ type: 'draw', round: this.round, level: c.now(), trial: c.trying, heard: c.heard, count: c.count, stopping: this.stopping });
    }
  }

  /** Once a display frame, before the screen is painted; [now] in milliseconds, [period] of one frame. */
  frame(now, period) {
    if (!this.running || !this.conductor) return;
    this.fill();
    if (!this.pace.due(now, period) || !this.ready.length) return;
    const next = this.ready.shift();
    if (this.conductor.shifts !== this.shifted) {
      this.pace.shift(this.conductor.shifts - this.shifted);
      this.shifted = this.conductor.shifts;
    }
    this.pace.shown(now, period, next.hold, this.rate);
    this.screen.codes.put(next);
    this.screens++;
    this.shown = next;
    this.marks.push(now);
    while (this.marks[0] <= now - 1000) this.marks.shift();
    this.rate1 = this.marks.length;
    this.fill();
  }

  resize() {
    const room = this.screen.codesRoom();
    if (room.width === this.room[0] && room.height === this.room[1]) return;
    this.room = [room.width, room.height];
    if (!this.conductor) return;
    this.round++;
    this.ready.length = 0;
    this.asked = 0;
    this.turning = true;
    this.worker.postMessage({ type: 'resize', round: this.round, level: this.conductor.level, width: room.width, height: room.height });
  }

  /** Cancel: from here on every screen says that this side is stopping. */
  cancel() {
    this.stopping = true;
    this.round++;
    this.ready.length = 0;
    this.asked = 0;
    this.fill();
  }

  /** On the screen and listening. */
  run() {
    if (!this.running) {
      this.running = true;
      this.pace.reset();
    }
    this.listen();
  }

  async listen() {
    if (!this.running || !this.ear || this.listening || document.hidden) return;
    this.listening = true;
    const mine = ++this.asking;
    this.mic = { state: 'asking', pieces: 0 };
    const hearing = await hear(sound => {
      if (mine !== this.asking) return;
      this.mic.pieces++;
      this.ear.hear(sound);
    });
    if (mine !== this.asking || !this.alive || !this.running) {
      hearing.stop?.(); // the page left or asked again meanwhile: only one ear at a time
      return;
    }
    if (hearing.failed) { // refused or no microphone: it works without, and a later tap asks once more
      this.mic.state = `off (${hearing.failed})`;
      this.listening = false;
      return;
    }
    this.hearing = hearing;
    Object.assign(this.mic, hearing.info(), { state: 'on' });
  }

  /** The page left the screen: nothing is drawn and nothing is heard until run(). */
  rest() {
    this.running = false;
    this.asking++;
    this.hearing?.stop();
    this.hearing = null;
    this.listening = false;
  }

  stop() {
    this.rest();
    this.alive = false;
    this.worker.terminate();
    this.screen.codes.clear();
  }
}
