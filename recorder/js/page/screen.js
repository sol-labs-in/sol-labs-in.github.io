// The whole page on one canvas, the app's Screen.kt and RecorderParts.kt: one screen whose contents change. All places
// come from screen/layout.js; this file only draws and passes taps on. Real buttons without a look of their own lie over
// the drawn ones, for taps, the keyboard and screen readers; the list scrolls as any list of the browser does.
import { Layout, hearLayout, BUTTON_RADIUS, LINE_RADIUS, ROW_STEP, SWITCH_WIDTH, SWITCH_HEIGHT, TOOL_ICON, TOOL_WORDS, ROUND } from '../screen/layout.js';
import {
  clamp, ease, mix as between, sameRandom, Dust, StageDust, roundedEnd, breath, sunlight, bigSunlight,
  LOGO_SIZE, SUN_RADIUS, LETTER_GAP, SUN_REACH, BIG_SUN_RADIUS, BIG_SUN_REACH,
} from '../screen/shapes.js';
import { drawSign } from '../screen/sign.js';
import { Fade, Timeline, ProgressClock, ListeningSun } from '../screen/clocks.js';
import { Look, css, mix, style, draw, centred, widthOf, icon, roundRect, halo } from './ink.js';
import { word, clock, minutesLeft } from './words.js';

const WORD_STEP = 84; // from one noise to the next
const NOISE_SPEED = 0.62; // words a second
const STAYS = 1.3; // seconds "Just your voice." has for itself
const LIST_FADE = 34;
const HOLD_MS = 500; // a long press

/** One export row, while its file is written and after. */
class Saving {
  constructor() { this.clear(); }
  clear() { this.startedAt = -1; this.part = 0; this.shown = 0; this.savedAt = -1; }
  get writing() { return this.startedAt >= 0 && this.savedAt < 0; }
  begin(t) { this.clear(); this.startedAt = t; }
  update(t, dt) {
    if (this.startedAt < 0 || this.savedAt >= 0) return;
    this.shown = Math.min(this.part, this.shown + dt * Math.max(1.6, (this.part - this.shown) * 5));
    if (this.shown >= 1) this.savedAt = t;
  }
  moving(t) { return this.startedAt >= 0 && (this.savedAt < 0 || t < this.savedAt + 2.4); }
}

export class Screen {
  /**
   * [el] = {canvas, hits, list, live, probe}; [actions] = what the buttons do, and level(), seconds(), offersCoffee,
   * offersShare.
   */
  constructor(el, actions) {
    this.el = el;
    this.actions = actions;
    this.ctx = el.canvas.getContext('2d');
    this.still = matchMedia('(prefers-reduced-motion: reduce)');
    this.timeline = new Timeline();
    this.progress = new ProgressClock();
    this.sun = new ListeningSun();
    this.there = new Fade(0); // how far "Hear the difference" is here
    this.leftFade = new Fade(0);
    this.saving = new Saving();
    this.savingVideo = new Saving();
    this.install = null;
    this.entries = [];
    this.playingEntry = null;
    this.heard = null; // {name, about, hasVideo, player}
    this.worked = false;
    this.problem = null;
    this.notSaved = null;
    this.notSavedUntil = 0;
    this.turnedAt = -100;
    this.playedAt = -100;
    this.noisesSince = 0;
    this.finishing = null;
    this.timerSecond = 0;
    this.dragged = -1;
    this.pressed = null;
    this.dust = new Dust(620);
    this.stageDust = new StageDust(0);
    this.crumbs = new Map();
    this.lastFrame = 0;
    this.last = { percent: 0, at: 0 };
    this.queued = 0;
    this.calm = false;
    this.paintedAt = 0;
    this.spoken = '';
    this.buttons = {};
    this.makeButtons();
    el.list.addEventListener('scroll', () => this.invalidate(), { passive: true });
    this.resize();
  }

  now() { return performance.now() / 1000; }

  get phase() { return this.timeline.phase; }

  // ---- the real buttons

  makeButtons() {
    const a = this.actions;
    const list = {
      sun: ['', () => a.flipLook()], licences: [() => `${word('dare')} ${word('licences')}`, () => a.licences()],
      cup: [() => word('coffee'), () => a.coffee()], install: [() => word('install'), () => a.install()],
      record: [() => word('record'), () => a.record()], import: [() => word('import_any'), () => a.pickFile()],
      stop: [() => word('stop_spoken'), () => a.stopRecording()], cancel: [() => word('cancel'), () => a.cancel()],
      back: [() => word('back'), () => a.back()], before: [() => word('before'), () => this.side(false)], after: [() => word('after'), () => this.side(true)],
      play: [() => word(this.heard?.player.playing ? 'pause' : 'play'), () => { this.playedAt = this.now(); a.togglePlay(); }],
      share: [() => word('share'), () => a.share()], rename: [() => word('rename'), () => a.rename()], delete: [() => word('delete'), () => a.delete()],
      save: [() => `${word('save')}. ${word(this.saving.savedAt >= 0 ? 'saved' : this.heard?.player.clean ? 'save_clean' : 'save_original')}`, () => !this.saving.writing && a.saveSound()],
      video: [() => `${word('save_video')}. ${word(this.savingVideo.savedAt >= 0 ? 'saved' : 'video_about')}`, () => !this.savingVideo.writing && a.saveVideo()],
      new: [() => word('new_recording'), () => a.newRecording()], coffee: [() => word('coffee'), () => a.coffee()],
    };
    for (const [id, [label, tap]] of Object.entries(list)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = `hit-${id}`;
      b.className = 'hit';
      b.hidden = true;
      if (id === 'sun') {
        b.tabIndex = -1; // nobody is told
        b.setAttribute('aria-hidden', 'true');
      }
      b.addEventListener('click', tap);
      this.pressable(b, id);
      this.el.hits.appendChild(b);
      this.buttons[id] = { el: b, label };
    }
    // the line works like a slider
    const line = document.createElement('input');
    line.type = 'range';
    line.id = 'hit-line';
    line.className = 'hit';
    line.min = '0';
    line.max = '1000';
    line.hidden = true;
    line.addEventListener('input', () => { this.dragged = Number(line.value) / 1000; this.invalidate(); });
    line.addEventListener('change', () => {
      a.seek(Number(line.value) / 1000);
      this.dragged = -1;
      this.invalidate();
    });
    this.el.hits.appendChild(line);
    this.line = line;
  }

  pressable(el, id) {
    const press = down => () => {
      this.pressed = down ? id : this.pressed === id ? null : this.pressed;
      this.invalidate();
    };
    el.addEventListener('pointerdown', press(true));
    for (const e of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) el.addEventListener(e, press(false));
  }

  press(id) { return this.pressed === id ? 0.75 : 1; }

  /** The list's rows: newest first. A tap opens, its play sign plays, a long press or the right button asks. */
  setList(entries) {
    this.entries = entries;
    const box = this.el.list;
    const rows = [];
    for (const entry of entries) {
      const row = document.createElement('div');
      row.className = 'row';
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'open';
      open.dataset.id = entry.id;
      open.setAttribute('aria-label', `${entry.name}. ${entry.about}`);
      const play = document.createElement('button');
      play.type = 'button';
      play.className = 'small-play';
      play.dataset.id = entry.id;
      play.setAttribute('aria-label', `${word(this.playingEntry === entry.id ? 'pause' : 'play')}: ${entry.name}`);
      let timer = 0, held = false, from = null;
      const letGo = () => clearTimeout(timer);
      open.addEventListener('pointerdown', e => {
        held = false;
        from = [e.clientX, e.clientY];
        letGo();
        if (e.button === 0) timer = setTimeout(() => { held = true; this.actions.ask(entry.id); }, HOLD_MS);
      });
      open.addEventListener('pointermove', e => { if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 10) letGo(); });
      for (const kind of ['pointerup', 'pointercancel', 'pointerleave']) open.addEventListener(kind, letGo);
      open.addEventListener('contextmenu', e => {
        e.preventDefault();
        letGo();
        if (!held) {
          held = true;
          this.actions.ask(entry.id);
        }
      });
      open.addEventListener('keydown', () => { held = false; }); // a long press swallows only its own click
      open.addEventListener('click', () => { if (!held) this.actions.open(entry.id); held = false; });
      play.addEventListener('click', () => this.actions.playInList(entry.id));
      this.pressable(open, `row ${entry.id}`);
      this.pressable(play, `play ${entry.id}`);
      row.append(open, play);
      rows.push(row);
    }
    if (entries.length) {
      const kept = document.createElement('p');
      kept.className = 'kept';
      kept.textContent = word('kept');
      rows.push(kept);
    }
    box.replaceChildren(...rows);
    this.changed();
  }

  // ---- the window

  resize() {
    const dpr = this.dpr = window.devicePixelRatio || 1;
    const probe = getComputedStyle(this.el.probe);
    const insets = [probe.paddingLeft, probe.paddingTop, probe.paddingRight, probe.paddingBottom].map(v => parseFloat(v) || 0);
    this.textScale = Math.min(1.3, Math.max(1, (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16));
    // a window that is not on any screen yet has no size: nothing can be laid out in it
    const width = this.width = Math.max(200, document.documentElement.clientWidth || innerWidth);
    const height = this.height = Math.max(200, innerHeight);
    this.place = new Layout(width, height, ...insets);
    const c = this.el.canvas;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    c.style.width = `${c.width / dpr}px`;
    c.style.height = `${c.height / dpr}px`;
    const l = this.place;
    this.stageDust = new StageDust(Math.min(1800, Math.max(200, Math.round(520 * this.dustWidth() * this.dustHeight() / (370 * 366)))));
    this.crumbs.clear();
    this.changed();
  }

  // ---- what happens

  changed() {
    this.calm = false;
    this.show();
    const said = this.say();
    if (said !== this.spoken) {
      this.spoken = said;
      this.el.live.textContent = said;
    }
    document.documentElement.dataset.stage = this.phase;
    document.documentElement.dataset.look = Look.chosen.dark ? 'dark' : 'light';
    this.invalidate();
  }

  clearJob() {
    this.problem = null;
    this.finishing = null;
    this.leftFade.set(0);
    this.leftText = null;
    this.saving.clear();
    this.savingVideo.clear();
  }

  record() {
    const t = this.now();
    this.clearJob();
    this.sun.begin();
    this.timerSecond = 0;
    this.timeline.record(t);
    this.changed();
  }

  /** A file was picked or a recording has ended: the line begins. */
  begin() {
    const t = this.now();
    this.clearJob();
    this.heard = null;
    this.progress.begin(t);
    this.last = { percent: 0, at: t, step: 0.05, took: 1 };
    this.worked = true;
    this.noisesSince = t;
    this.there.set(0);
    this.timeline.go(t);
    this.leftText = word('network');
    this.leftFade.go(1, t, 0.45, 0.35);
    this.changed();
  }

  /** The work is at p (0..1). */
  progressed(p) {
    const t = this.now();
    const was = this.last;
    const step = p - was.percent, took = t - was.at;
    if (step <= 0) return;
    this.last = { percent: p, at: t, step, took };
    const elapsed = t - this.timeline.goAt;
    const left = p > 0.15 && elapsed > 1.5 ? elapsed * (1 - p) / p : null;
    this.progress.report(p, Math.min(1, p + step), t, took, left);
    this.invalidate();
  }

  /** The job is done: the number runs full, then `then` is called. */
  finish(then) {
    this.finishing = then;
    this.progress.finish();
    this.invalidate();
  }

  /** "Just your voice." for a moment, then the screen of the recording. */
  done() {
    const t = this.now();
    this.timeline.hear(t, STAYS);
    this.there.go(1, t, STAYS, 0.9);
    this.turnedAt = -100;
    if (navigator.userActivation?.hasBeenActive ?? true) navigator.vibrate?.(30);
    this.changed();
  }

  /** From the list. */
  open() {
    const t = this.now();
    this.clearJob();
    this.worked = false;
    this.turnedAt = -100;
    this.timeline.show(t);
    this.there.go(1, t, 0.25, 0.45);
    this.changed();
  }

  /** Back to the first screen: after Cancel, an error, or Back. */
  reset() {
    const t = this.now();
    this.finishing = null;
    if (this.phase === 'DONE') {
      this.there.go(0, t, 0, 0.3);
      this.timeline.leaveHearing();
    }
    this.timeline.reset(t);
    this.changed();
  }

  /** From "Hear the difference" straight into a new recording: the first screen is not seen in between. */
  leaveForRecording() {
    this.there.go(0, this.now(), 0, 0.3);
    this.timeline.leaveHearing();
    this.heard = null;
  }

  fail(problem) {
    if (this.phase !== 'OPEN') this.reset();
    this.problem = problem;
    this.changed();
  }

  side(clean) {
    const p = this.heard?.player;
    if (!p || p.clean === clean) return;
    this.actions.side(clean);
    this.turnedAt = this.now();
    if (!this.saving.writing) this.saving.clear(); // the other side has not been saved
    this.changed();
  }

  savingAt(video, part, problem) {
    const t = this.now();
    const one = video ? this.savingVideo : this.saving;
    if (problem) {
      one.clear();
      this.notSaved = problem;
      this.notSavedUntil = t + 4;
      setTimeout(() => this.invalidate(), 4100);
    } else {
      if (part === 0 || one.startedAt < 0) one.begin(t);
      one.part = part;
    }
    this.changed();
  }

  // ---- which buttons are there

  get rows() { return this.heard?.hasVideo ? 3 : 2; }

  show() {
    const phase = this.phase, l = this.place, a = this.actions;
    const open = phase === 'OPEN', done = phase === 'DONE' && !!this.heard;
    const see = (id, yes) => {
      const b = this.buttons[id];
      b.el.hidden = !yes;
      if (yes) {
        const label = b.label ? b.label() : '';
        if (label && b.el.getAttribute('aria-label') !== label) b.el.setAttribute('aria-label', label);
      }
    };
    see('sun', open);
    see('licences', open);
    see('cup', open && a.offersCoffee);
    see('install', open && this.install !== null);
    see('record', open);
    see('import', open);
    see('stop', phase === 'RECORDING');
    see('cancel', phase === 'WORKING');
    for (const id of ['back', 'play', 'share', 'rename', 'delete', 'save', 'new']) see(id, done);
    see('share', done && a.offersShare);
    for (const id of ['before', 'after']) see(id, done && this.heard.player && this.heard.hasClean);
    see('video', done && this.heard.hasVideo);
    see('coffee', done && a.offersCoffee && !this.heard.note);
    for (const id of ['before', 'after']) if (done) this.buttons[id].el.setAttribute('aria-pressed', String(this.heard.player.clean === (id === 'after')));
    this.line.hidden = !done;
    if (done) this.line.setAttribute('aria-label', `${clock(this.heard.player.position)}, ${clock(this.heard.player.seconds)}`);
    this.el.list.hidden = !(open && this.entries.length);
    this.lay();
  }

  /** The buttons lie where things are drawn. */
  lay() {
    const l = this.place;
    const put = (el, x, y, w, h, round = h / 2) => {
      const s = el.style;
      s.left = `${x - w / 2}px`;
      s.top = `${y - h / 2}px`;
      s.width = `${w}px`;
      s.height = `${h}px`;
      s.borderRadius = `${round}px`;
    };
    const b = id => this.buttons[id].el;
    put(b('sun'), l.logoX, l.logoY - SUN_RADIUS, 48, 48);
    put(b('licences'), l.dareX, l.dareY - 5, 260, 44);
    put(b('cup'), l.cupX, l.cupY, 48, 48);
    put(b('install'), l.installX, l.cupY, 48, 48);
    put(b('record'), l.columnX, l.startY, l.columnWidth, 2 * BUTTON_RADIUS + 4);
    put(b('import'), l.columnX, l.checkY, l.columnWidth, 44);
    put(b('stop'), l.soloX, l.sunY, 190, 190);
    put(b('cancel'), l.columnX, l.smallY - 5, Math.min(l.columnWidth, 240), 48);
    put(b('back'), l.stageX - Math.min(l.columnWidth, l.stageWidth) / 2 + 6, l.switchY, 48, 48);
    put(b('before'), l.stageX - SWITCH_WIDTH / 4, l.switchY, SWITCH_WIDTH / 2, 48);
    put(b('after'), l.stageX + SWITCH_WIDTH / 4, l.switchY, SWITCH_WIDTH / 2, 48);
    if (this.heard) {
      const h = this.hear = hearLayout(l, this.rows);
      put(this.line, l.stageX, h.lineY, l.columnWidth, Math.min(56, 2 * h.dust + 10), 8);
      put(b('play'), l.stageX, h.playY, 2 * h.playRadius + 8, 2 * h.playRadius + 8);
      ['share', 'rename', 'delete'].forEach((id, n) => put(b(id), this.toolX(n), h.toolY + 10, Math.min(96, l.columnWidth / 3), 64, 16));
      const rows = this.rows;
      put(b('save'), l.columnX, l.rowY(rows === 3 ? 1 : 0, rows), l.columnWidth, 2 * l.rowHalf + 4);
      put(b('video'), l.columnX, l.rowY(0, rows), l.columnWidth, 2 * l.rowHalf + 4);
      put(b('new'), l.columnX, l.rowY(rows - 1, rows), l.columnWidth, 2 * l.rowHalf + 4);
    }
    put(b('coffee'), l.columnX, l.smallY - 4, 200, 44);
    const s = this.el.list.style;
    s.left = `${l.stageX - this.listWidth / 2 - 12}px`;
    s.top = `${this.listTop}px`;
    s.width = `${this.listWidth + 24}px`;
    s.height = `${Math.max(0, this.listBottom - this.listTop)}px`;
  }

  toolX(n) { const l = this.place; return l.stageX + (n - 1) * Math.min(100, l.columnWidth / 3); }
  get listWidth() { return Math.min(this.place.columnWidth, this.place.stageWidth + 24); }
  get listTop() { return this.place.underLogo - 6; }
  get listBottom() { const l = this.place; return l.landscape ? l.stageBottom : l.startY - BUTTON_RADIUS - 16; }

  // ---- drawing

  invalidate() {
    if (this.queued) return;
    this.queued = requestAnimationFrame(() => {
      this.queued = 0;
      this.paint();
    });
  }

  style(size, weight, spacing = -0.1, steady = false) { const k = this.textScale; return style(size * k, weight, spacing * k, steady); }

  paint() {
    if (document.hidden) return;
    // full rate only while something comes, goes or is under a finger; else 30 times a second are enough
    if (this.calm && performance.now() - this.paintedAt < 30) return this.invalidate();
    this.paintedAt = performance.now();
    const t = this.now();
    const dt = clamp(t - this.lastFrame, 0, 0.1);
    this.lastFrame = t;
    this.advance(t, dt);

    const ctx = this.ctx, l = this.place;
    const p = this.palette = Look.chosen;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = css(p.background);
    ctx.fillRect(0, 0, this.width + 1, this.height + 1);
    const tl = this.timeline, phase = this.phase;
    const open = tl.open.at(t);
    if (open > 0) {
      this.drawOpen(t, open);
      this.drawLogo(t, open);
    } else if (!this.el.list.hidden) this.el.list.hidden = true;
    const there = this.there.at(t);
    if (this.worked && (phase === 'WORKING' || phase === 'DONE')) {
      this.drawStageDust(t);
      this.drawNoises(t, 1 - open);
    }
    this.drawNumber(t);
    if (!(there > 0)) this.drawLine(t);
    this.drawSmall(t, open);
    if (there > 0 && this.heard) this.drawDone(t, there);
    this.drawRecording(t);
    centred(ctx, word('dare'), this.style(13.5, 400), l.dareX, l.dareY, p.dare, 1, this.width - 24);

    const playing = this.heard?.player.playing;
    const drifting = phase === 'OPEN' && !this.still.matches;
    const busy = tl.changing(t) || this.there.moving(t) || t < this.turnedAt + 1.2 || this.saving.moving(t) || this.savingVideo.moving(t);
    this.calm = !busy;
    const moving = busy || drifting || tl.moving(t) || playing || this.playingEntry !== null || this.dragged >= 0 ||
      (phase === 'DONE' && !this.still.matches);
    if (moving) this.invalidate();
  }

  advance(t, dt) {
    this.saving.update(t, dt);
    this.savingVideo.update(t, dt);
    if (this.phase === 'RECORDING') this.sun.update(t, dt, this.actions.level());
    if (this.phase !== 'WORKING') return;
    this.progress.update(t);
    // the recorder's own line keeps its place for a moment before the time takes it
    const kind = this.progress.timeLeft, minutes = this.progress.minutes;
    if (t >= this.timeline.goAt + 3.6 && kind !== 'UNKNOWN') {
      const said = kind === 'MINUTES' ? minutesLeft(minutes) : word(kind === 'ABOUT_ONE' ? 'one_minute' : kind === 'UNDER_ONE' ? 'under_a_minute' : 'almost');
      if (said !== this.leftText) {
        if (this.leftFade.to > 0) this.leftFade.go(0, t, 0, 0.3);
        else if (!this.leftFade.moving(t)) {
          this.leftText = said;
          this.leftFade.go(1, t, 0, 0.35);
        }
      }
    }
    if (this.finishing && this.progress.full && t > this.timeline.goAt + 3.1) {
      const then = this.finishing;
      this.finishing = null;
      then();
    }
  }

  /** The first screen: the promise and the moving sign, or the list of recordings; the two ways to begin. */
  drawOpen(t, open) {
    const ctx = this.ctx, l = this.place, p = this.palette;
    if (!this.entries.length) {
      const promiseY = l.landscape ? l.stageY + 20 : l.underLogo + 0.37 * (l.openHigh - l.underLogo) + 31;
      const st = this.style(28, 600, -0.6);
      centred(ctx, word('promise_one'), st, l.stageX, promiseY - 18.5, p.text, open, l.stageWidth);
      centred(ctx, word('promise_two'), st, l.stageX, promiseY + 18.5, p.text, open, l.stageWidth);
      this.drawPreview(t, open, promiseY + 18.5);
    } else {
      this.el.list.hidden = this.phase !== 'OPEN';
      this.drawList(open);
    }
    const ink = open * this.press('import');
    const st = this.style(15, 400);
    const x = l.columnX + 13;
    const w = Math.min(l.columnWidth - 40, widthOf(ctx, word('import_any'), st));
    centred(ctx, word('import_any'), st, x, l.checkY + 5.5, p.labelOff, ink, l.columnWidth - 40);
    icon(ctx, 'import', x - w / 2 - 17, l.checkY, 19, p.labelOff, ink);
  }

  /** The moving sign between the promise and the button; from its beginning whenever the first screen comes back. */
  drawPreview(t, alpha, under) {
    const l = this.place, p = this.palette;
    if (!(t - this.signSeen < 0.5)) this.signFrom = t;
    this.signSeen = t;
    // in the middle of what is free under the promise, never far from it; as large as that place allows
    const free = (l.landscape ? l.stageBottom : l.startY - BUTTON_RADIUS) - under;
    const y = under + Math.min(free / 2, l.landscape ? 104 : 190) + 3;
    const u = Math.max(1.5, Math.min(4.6, l.columnWidth / 78, (y - under) / 16));
    drawSign(this.ctx, l.stageX, y, u, t - this.signFrom, (name, a) => css(p[name], a * alpha), this.still.matches);
  }

  drawList(open) {
    const ctx = this.ctx, l = this.place, p = this.palette;
    const wide = this.listWidth;
    const x0 = l.stageX - wide / 2, x1 = x0 + wide;
    const top = this.listTop + 8, bottom = this.listBottom;
    const height = bottom - this.listTop - 8;
    const at = this.el.list.scrollTop;
    const farthest = Math.max(0, this.el.list.scrollHeight - this.el.list.clientHeight);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 - 20, this.listTop, wide + 40, Math.max(0, bottom - this.listTop));
    ctx.clip();
    const name = this.style(17, 600, -0.25), sub = this.style(13.5, 400);
    const first = Math.max(0, Math.floor(at / ROW_STEP));
    const last = Math.min(this.entries.length, first + Math.trunc(height / ROW_STEP) + 2);
    const fade = y => {
      // near an edge a row fades only if there is more behind that edge
      const up = at <= 0 ? 1 : clamp((y - top + 8) / LIST_FADE);
      const down = at >= farthest - 1 ? 1 : clamp((bottom - y - 8) / LIST_FADE);
      return open * up * down;
    };
    for (let i = first; i < last; i++) {
      const entry = this.entries[i];
      const y = top + (i + 0.5) * ROW_STEP - at;
      const seen = fade(y);
      const ink = seen * (this.pressed === `row ${entry.id}` ? 0.6 : 1);
      this.called(entry.name, name, x0, y - 4, p.text, ink, wide - 64);
      draw(ctx, entry.about, sub, x0, y + 16, p.grey, ink, wide - 64);
      icon(ctx, this.playingEntry === entry.id ? 'pause' : 'play', x1 - 11, y, 20, p.arrow, seen * this.press(`play ${entry.id}`));
      ctx.strokeStyle = css(p.outline, 0.10 * seen);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x0, y + ROW_STEP / 2);
      ctx.lineTo(x1, y + ROW_STEP / 2);
      ctx.stroke();
    }
    const after = top + this.entries.length * ROW_STEP - at + 24;
    if (after < bottom + 10) centred(ctx, word('kept'), this.style(12.5, 400), l.stageX, after, p.aboutOff, open * clamp((bottom - after) / 12), wide);
    ctx.restore();
  }

  /** A name shrinks to fit, but not below 14 of 17; what does not fit then ends in "…". */
  called(name, st, x, y, colour, alpha, room, least = 14 / 17) {
    const ctx = this.ctx;
    let said = name;
    if (widthOf(ctx, name, st) > room / least) {
      const letters = 'Segmenter' in Intl ? [...new Intl.Segmenter().segment(name)].map(s => s.segment) : [...name];
      while (letters.length > 1 && widthOf(ctx, `${letters.join('').trimEnd()}…`, st) > room / least) letters.pop();
      said = `${letters.join('').trimEnd()}…`;
    }
    draw(ctx, said, st, x, y, colour, alpha, room);
  }

  drawLogo(t, open) {
    const ctx = this.ctx, l = this.place, p = this.palette;
    const x = l.logoX, y = l.logoY;
    // while it is on its way to listen or back, the sun belongs to the recording
    if (this.timeline.sun.at(t) === 0) this.drawLogoSun(x, y - SUN_RADIUS, 1, t, open);
    const letters = style(LOGO_SIZE, 300, 0);
    draw(ctx, 'S', letters, x - LETTER_GAP - widthOf(ctx, 'S', letters), y, p.text, open);
    draw(ctx, 'L', letters, x + LETTER_GAP, y, p.text, open);
    const few = style(14.5, 400, -0.1), name = style(12.5, 600, 1.4);
    const fw = widthOf(ctx, word('for_what'), few), nw = widthOf(ctx, word('for_name'), name);
    const left = x - (fw + 7 + nw - 1.4) / 2;
    draw(ctx, word('for_what'), few, left, y + 24, p.dust, open);
    draw(ctx, word('for_name'), name, left + fw + 7, y + 23.6, p.text, open);
  }

  /** The light around a sun at this moment: stops of a radial gradient, kept for a few dozen moments. */
  lights(x, y, reach, light, b, scale, alpha) {
    if (alpha <= 0.004) return;
    const ctx = this.ctx, p = this.palette;
    const step = Math.round(b * 46);
    this.suns ??= new Map();
    const key = `${reach} ${step}`;
    let stops = this.suns.get(key);
    if (!stops) {
      stops = Array.from({ length: 25 }, (_, i) => [(i / 24) ** 2, i === 24 ? 0 : light(reach * (i / 24) ** 2, step / 46)]);
      this.suns.set(key, stops);
    }
    const strength = (p.dark ? 1 : 0.35) * alpha;
    const g = ctx.createRadialGradient(x, y, 0, x, y, reach * scale);
    for (const [at, a] of stops) g.addColorStop(at, css(p.halo, a * strength));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, reach * scale, 0, 2 * Math.PI);
    ctx.fill();
  }

  disc(x, y, r, colour, alpha) {
    const ctx = this.ctx;
    ctx.fillStyle = css(colour, alpha);
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0, r), 0, 2 * Math.PI);
    ctx.fill();
  }

  drawLogoSun(x, y, scale, t, alpha) {
    const p = this.palette;
    const b = this.still.matches ? 0.5 : breath(t);
    this.lights(x, y, SUN_REACH, sunlight, b, scale, alpha);
    this.disc(x, y, scale * SUN_RADIUS * (1 + 0.035 * b), mix(p.sunLow, p.sunHigh, b), alpha);
  }

  red(x, y, alpha, glow = 1) {
    if (alpha <= 0.004) return;
    const ctx = this.ctx, p = this.palette;
    if (glow > 0) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, 15);
      for (let i = 0; i <= 8; i++) {
        const q = Math.max(0, i / 8 * 15 - 4.6) / 4.5;
        g.addColorStop(i / 8, css(p.red, i === 8 ? 0 : 0.42 * Math.exp(-q * q / 2) * alpha * glow));
      }
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, 15, 0, 2 * Math.PI);
      ctx.fill();
    }
    this.disc(x, y, 4.6, p.red, alpha);
  }

  /** The sun leaves the logo, listens in the middle, and after the tap sinks into a point that opens as the line. */
  drawRecording(t) {
    const ctx = this.ctx, l = this.place, p = this.palette, tl = this.timeline;
    const m = tl.sun.at(t);
    if (m > 0) {
      const f = tl.setting(t);
      const seen = tl.sunSeen(t);
      const alive = m * (1 - f);
      const radius = between(between(SUN_RADIUS, BIG_SUN_RADIUS, m) * between(1, this.sun.size, alive) * (1 - 0.06 * tl.stopPress(t)), 3, ease((f - 0.35) / 0.65));
      const x = between(between(l.logoX, l.soloX, m), l.columnX, f);
      const y = between(between(l.logoY - SUN_RADIUS, l.sunY, m), l.buttonY, f);
      const b = clamp(between(0.15 + breath(t) * (1 - m), this.sun.glow, alive));
      const grown = ease(m * 3); // the logo's light turns into the bigger one
      this.lights(x, y, SUN_REACH, sunlight, b, radius / SUN_RADIUS, (1 - grown) * seen);
      this.lights(x, y, BIG_SUN_REACH, bigSunlight, b, radius / BIG_SUN_RADIUS, grown * seen);
      this.disc(x, y, radius, mix(p.sunLow, p.sunHigh, b), seen);
    }
    const shown = tl.listening.at(t);
    if (shown <= 0) return;
    const second = this.phase === 'RECORDING' ? this.actions.seconds() : this.timerSecond;
    if (this.phase === 'RECORDING') this.timerSecond = second;
    const timer = clock(second);
    const st = this.style(46, 300, -1, true);
    const width = widthOf(ctx, timer, st);
    centred(ctx, timer, st, l.soloX, l.timerY, p.text, shown);
    const pulse = this.still.matches ? 1 : 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(second * 2 * Math.PI));
    this.red(l.soloX - width / 2 - 19, l.timerY - 16, shown * pulse);

    // "Tap SOL to stop.", with the logo itself as the word
    const note = this.style(15, 400), few = style(LOGO_SIZE / 2, 300, 0);
    const gap = LETTER_GAP / 2;
    const y = l.timerY + 36;
    const a = widthOf(ctx, word('stop_before'), note), s = widthOf(ctx, 'S', few), el = widthOf(ctx, 'L', few), z = widthOf(ctx, word('stop_after'), note);
    const whole = a + s + 2 * gap + el + z + 14;
    const left = l.soloX - whole / 2;
    const sunX = left + a + 7 + s + gap;
    draw(ctx, word('stop_before'), note, left, y, p.grey, shown);
    this.drawLogoSun(sunX, y - SUN_RADIUS / 2, 0.5, t, shown);
    draw(ctx, 'S', few, sunX - gap - s, y, p.text, shown);
    draw(ctx, 'L', few, sunX + gap, y, p.text, shown);
    draw(ctx, word('stop_after'), note, left + whole - z, y, p.grey, shown);
    centred(ctx, word('listening'), this.style(14, 400), l.soloX, l.listenY, p.grey, shown, this.width - 24);
  }

  // ---- dust

  /**
   * One grain of dust: a tiny square with a dot's area. Thousands of them are drawn in every frame while the cleaning
   * runs, and a square is the cheapest thing a canvas can draw.
   */
  grain(x, y, radius, alpha) {
    if (alpha <= 0.01) return;
    const side = 1.77 * radius;
    this.ctx.globalAlpha = Math.min(1, alpha);
    this.ctx.fillRect(x - side / 2, y - side / 2, side, side);
  }

  dusty(colour) { this.ctx.fillStyle = css(colour); }

  /** The dust of the cleaning screen around a line; [gone] tells for every place along it how far it is swept off. */
  drawDust(x0, y, w, spread, alpha, count, t, gone) {
    const d = this.dust;
    const time = this.still.matches ? 0 : t;
    this.dusty(this.palette.dust);
    for (let i = 0; i < count; i++) {
      const k = gone(d.x[i]);
      if (k >= 0.99) continue;
      this.grain(x0 + w * d.x[i] + d.dx(i, time, k), y + d.dy(i, time, k, spread), d.radius(i, k), alpha * d.alpha(i, k));
    }
    this.ctx.globalAlpha = 1;
  }

  dustWidth() { const l = this.place; return l.landscape ? l.stageX * 2 : this.width; }
  dustTop() { const l = this.place; return l.stageTop + (l.landscape ? 0 : 60); }
  dustHeight() { const l = this.place; return (l.landscape ? l.stageBottom : l.stageBottom - 15) - this.dustTop(); }

  drawStageDust(t) {
    const seen = ease((t - this.timeline.goAt - 0.2) / 0.9) * this.timeline.work.at(t);
    if (seen <= 0) return;
    const d = this.stageDust;
    const top = this.dustTop(), high = this.dustHeight(), wide = this.dustWidth();
    const time = this.still.matches ? 0 : t;
    this.dusty(this.palette.dust);
    for (let i = 0; i < d.count; i++) {
      const gone = d.gone(i, this.progress.shown);
      if (gone >= 1) continue;
      const y = d.y(i, time, gone, top, high);
      this.grain(d.x(i, time, gone, 0, wide), y, d.size[i], seen * d.alpha(i, y, gone, top, high));
    }
    this.ctx.globalAlpha = 1;
  }

  // ---- cleaning: every noise crumbles at the bright place, from left to right, into the same dust

  crumble(text, st) {
    let kept = this.crumbs.get(text);
    if (kept) return kept;
    const size = st.size;
    const wide = widthOf(this.ctx, text, st);
    const c = document.createElement('canvas');
    c.width = Math.ceil(wide * 2) + 8;
    c.height = Math.ceil(size * 2.4);
    const pen = c.getContext('2d', { willReadFrequently: true });
    pen.scale(2, 2);
    draw(pen, text, st, 2, size * 0.95, 0xffffff, 1);
    const data = pen.getImageData(0, 0, c.width, c.height).data;
    const random = sameRandom(7);
    const x = [], y = [];
    for (let py = 0; py < c.height; py += 2) {
      for (let px = 0; px < c.width; px += 2) {
        if (data[4 * (py * c.width + px) + 3] > 120 && random() < 0.62) {
          x.push(px / 2 - 2);
          y.push(py / 2 - size * 0.95);
        }
      }
    }
    kept = { width: wide, x, y, nature: Float32Array.from({ length: x.length * 4 }, random) };
    this.crumbs.set(text, kept);
    return kept;
  }

  /** [k]: how far the word is gone (0..1). */
  drawCrumbling(text, st, centre, y, k, alpha) {
    if (alpha <= 0.004 || k >= 1) return;
    const ctx = this.ctx, p = this.palette;
    const w = this.crumble(text, st);
    const x0 = centre - w.width / 2;
    if (k <= 0) return draw(ctx, text, st, x0, y, p.text, alpha);
    const edge = between(x0 - 14, x0 + w.width + 14, Math.min(1, k / 0.62));
    ctx.save();
    ctx.beginPath();
    ctx.rect(edge - 9, y - st.size * 1.4, x0 + w.width - edge + 30, st.size * 2);
    ctx.clip();
    draw(ctx, text, st, x0, y, p.text, alpha); // what is still whole, cut at the edge
    ctx.restore();
    this.dusty(p.arrow);
    for (let i = 0; i < w.x.length; i++) {
      const begins = (w.x[i] + 14) / (w.width + 28) * 0.62;
      const z = (k - begins) / 0.36;
      if (z <= 0 || z >= 1) continue;
      const fast = 0.5 + w.nature[4 * i];
      const turn = w.nature[4 * i + 1] * 6.28;
      const far = z * z;
      this.grain(x0 + w.x[i] + far * 16 * fast + Math.sin(turn + z * 3) * 3 * z, y + w.y[i] - far * 20 * fast + Math.cos(turn + z * 2) * 3 * z,
        (0.38 + 0.42 * w.nature[4 * i + 2]) * (1 - 0.3 * z), alpha * (0.35 + 0.6 * w.nature[4 * i + 3]) * (1 - z) * (1 - z));
    }
    ctx.globalAlpha = 1;
  }

  drawNoises(t, alpha) {
    if (alpha <= 0) return;
    const ctx = this.ctx, l = this.place, p = this.palette;
    const st = this.style(21, 400, -0.2);
    const bottom = l.landscape ? l.stageBottom : l.numberY;
    const middle = l.stageY;
    const ended = this.timeline.list.at(t);
    const seen = alpha * (1 - this.there.at(t));
    const noises = word('noises');
    const at = this.still.matches ? 0 : 0.1 + (t - this.noisesSince) * NOISE_SPEED;
    const first = Math.max(0, Math.floor(at) - 2);
    for (let i = first; i <= first + 6; i++) {
      const y = middle + (i - at) * WORD_STEP;
      const k = clamp((middle + 6 - y) / 92);
      const slow = k > 0 ? Math.max(y, middle - 8 + (y - middle) * 0.25) : y; // while it falls to dust it hardly moves on
      const mask = l.mask(y, middle, bottom);
      this.drawCrumbling(noises[i % noises.length], st, l.stageX, slow + 7, k, seen * Math.max(0, 1 - 2.2 * ended) * (k > 0 ? Math.max(mask, 0.9) : mask));
    }
    const alone = clamp((ended - 0.45) / 0.55); // the last noise is gone before the voice is named
    if (alone > 0) centred(ctx, word('just_voice'), st, l.stageX, middle + (1 - alone) * (this.still.matches ? 0 : 14) + 7, p.text, alone * seen);
  }

  // ---- the number, the button that becomes the line, the small things

  drawNumber(t) {
    const ctx = this.ctx, l = this.place, p = this.palette;
    const alpha = this.timeline.number.at(t);
    if (alpha > 0) {
      const number = String(Math.min(100, Math.max(0, Math.trunc(this.progress.shown * 100 + 0.5))));
      const big = this.style(62, 300, -2.4), sign = this.style(27, 300, -0.25);
      const w = widthOf(ctx, number, big);
      centred(ctx, number, big, l.columnX - 10, l.numberY, p.text, alpha);
      draw(ctx, '%', sign, l.columnX - 10 + w / 2 + 4, l.numberY, p.grey, alpha);
    }
    if (this.leftText) centred(ctx, this.leftText, this.style(15, 400), l.columnX, l.leftY, p.grey, this.timeline.work.at(t) * this.leftFade.at(t), l.columnWidth);
  }

  trace(x0, y, w, points, half) {
    const ctx = this.ctx;
    const h = new Float32Array(points);
    for (let i = 0; i < points; i++) h[i] = half(i);
    ctx.beginPath();
    ctx.moveTo(x0, y);
    for (let i = 0; i < points; i++) ctx.lineTo(x0 + w * i / (points - 1), y - h[i]);
    for (let i = points - 1; i >= 0; i--) ctx.lineTo(x0 + w * i / (points - 1), y + h[i]);
    ctx.closePath();
  }

  /** Solid on the left, fading out over a little stretch: where the line's light ends. */
  light(colour, x0, w, part, alpha) {
    const from = x0 + w * between(-0.057, 1.02, part);
    const g = this.ctx.createLinearGradient(from, 0, from + w * 0.057, 0);
    g.addColorStop(0, css(colour, alpha));
    g.addColorStop(1, css(colour, 0));
    return g;
  }

  glow(x0, y, w, part, alpha) {
    const ctx = this.ctx, p = this.palette;
    const g = ctx.createLinearGradient(0, y - 12, 0, y + 12);
    g.addColorStop(0, css(p.halo, 0));
    g.addColorStop(0.5, css(p.halo, 0.10 * alpha));
    g.addColorStop(1, css(p.halo, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x0 + 2, y - 12, Math.max(0, part * (w - 4)), 24);
  }

  drawLine(t) {
    const ctx = this.ctx, l = this.place, p = this.palette, tl = this.timeline;
    const thin = tl.thin.at(t);
    const w = l.columnWidth;
    const x0 = l.columnX - w / 2;
    const y = between(l.startY, l.buttonY, tl.wide.at(t));
    const there = tl.button.at(t);
    const r = between(BUTTON_RADIUS, LINE_RADIUS, thin);
    const part = this.progress.shown;
    const pressed = this.press('record');
    halo(ctx, l.columnX, y, w, 2 * BUTTON_RADIUS, p.halo, 0.3 * (1 - thin) * there * (p.dark ? 1 : 0.35), this.dpr, 22);
    const opened = tl.opened(t);
    ctx.save();
    if (opened < 1) {
      ctx.beginPath();
      ctx.rect(l.columnX - opened * (w / 2 + 20), y - 90, opened * (w + 40), 180);
      ctx.clip();
    }
    if (thin > 0) {
      if (part > 0) this.glow(x0, y, w, part, 1 - tl.list.at(t));
      const points = Math.min(1024, Math.trunc(w) + 1);
      const alive = this.still.matches ? 0 : 1;
      this.trace(x0, y, w, points, i => {
        const x = i / (points - 1);
        const grown = tl.grown(x, t);
        let h = r;
        if (grown > 0) {
          const rise = part * 1.02 > x ? 0.9 : 0;
          const q = (x - part) / 0.06;
          const near = part > 0 && part < 1 ? Math.exp(-q * q) : 0;
          h += grown * rise * (1 + alive * near * (0.12 + 0.1 * Math.sin(t * 5.2))) * (1 + alive * 0.05 * Math.sin(t * 1.7 + x * 9));
        }
        return roundedEnd(h, Math.min(x, 1 - x) * w);
      });
      ctx.fillStyle = css(mix(p.button, p.unlit, thin));
      ctx.fill();
      if (part > 0) {
        ctx.fillStyle = this.light(p.button, x0, w, part, 1);
        ctx.fill();
      }
      this.drawDust(x0, y, w, 31, 1, this.dust.count, t, x => 1 - tl.dusty(x, t) * (1 - ease((part * 1.03 - x) / 0.05)));
    } else if (there > 0) {
      ctx.fillStyle = css(p.button, pressed * there);
      roundRect(ctx, x0, y - r, x0 + w, y + r, r);
      ctx.fill();
    }
    ctx.restore();
    const label = tl.importLabel.at(t) * pressed * there;
    if (label > 0.004) {
      const st = this.style(17, 600, -0.25);
      const width = widthOf(ctx, word('record'), st);
      centred(ctx, word('record'), st, l.columnX + 9, y + 6, p.onButton, label);
      this.red(l.columnX + 9 - width / 2 - 14.5, y, label, 0.3);
    }
  }

  round(name, x, y, colour, a) {
    const ctx = this.ctx, p = this.palette;
    this.disc(x, y, ROUND, p.row, a);
    ctx.lineWidth = 1;
    ctx.strokeStyle = css(p.outline, 0.12 * a);
    ctx.stroke();
    icon(ctx, name, x, y, 20, colour, a);
  }

  drawSmall(t, open) {
    const ctx = this.ctx, l = this.place, p = this.palette;
    if (this.problem && open > 0) centred(ctx, word(this.problem), this.style(14, 400), l.columnX, l.offerY, p.grey, open, this.width - 24);
    if (this.actions.offersCoffee) this.round('coffee', l.cupX, l.cupY, p.coffee, open * this.press('cup'));
    if (this.install) this.round('download', l.installX, l.cupY, p.text, open * this.press('install'));
    centred(ctx, word('cancel'), this.style(14, 400), l.columnX, l.smallY, p.grey, this.timeline.work.at(t) * this.press('cancel'));
  }

  // ---- hear the difference

  /** How far the dust is swept off the line at x: all there on Before, swept away from left to right on After. */
  gone(x, t, clean) {
    return clean ? ease((t - this.turnedAt - 0.05 - x * 0.75) / 0.35) : 1 - ease((t - this.turnedAt - 0.05 - x * 0.45) / 0.4);
  }

  thinLine(x0, y, w, part, alpha) {
    const ctx = this.ctx, p = this.palette;
    const points = Math.min(1024, Math.trunc(w) + 1);
    if (part > 0) this.glow(x0, y, w, part, alpha);
    this.trace(x0, y, w, points, i => {
      const x = i / (points - 1);
      return roundedEnd(LINE_RADIUS + (part * 1.02 > x && part > 0 ? 0.9 : 0), Math.min(x, 1 - x) * w);
    });
    ctx.fillStyle = css(p.unlit, alpha);
    ctx.fill();
    if (part > 0) {
      ctx.fillStyle = this.light(p.button, x0, w, part, alpha);
      ctx.fill();
    }
  }

  drawDone(t, moved) {
    const ctx = this.ctx, l = this.place, p = this.palette, now = this.heard, player = now.player;
    const h = this.hear = hearLayout(l, this.rows);
    // after cleaning, the line rises first; what it would cross on its way appears once it has passed
    const shown = this.worked && this.phase === 'DONE' ? ease((moved - 0.6) / 0.4) : moved;
    const turned = ease((t - this.turnedAt - 0.05) / 0.5);
    const side = player.clean ? turned : 1 - turned; // 1 = After
    const ink = id => shown * this.press(id);

    if (now.hasClean) this.drawSwitch(shown, side);
    icon(ctx, 'back', l.stageX - Math.min(l.columnWidth, l.stageWidth) / 2 + 6, l.switchY, 24, p.dust, ink('back'));

    // the line comes from where it was while cleaning; it is the same line
    const part = this.dragged >= 0 ? this.dragged : player.seconds > 0 ? clamp(player.position / player.seconds) : 0;
    const lineX = l.stageX - l.columnWidth / 2;
    const x0 = this.worked ? between(l.columnX - l.columnWidth / 2, lineX, moved) : lineX;
    const y = this.worked ? between(l.buttonY, h.lineY, moved) : h.lineY;
    if (this.worked && moved < 1 && this.phase === 'DONE') this.thinLine(x0, y, l.columnWidth, 1, 1 - moved);
    this.thinLine(x0, y, l.columnWidth, part, moved);
    this.drawDust(x0, y, l.columnWidth, h.dust, shown, this.dust.count, t, now.hasClean ? x => this.gone(x, t, player.clean) : () => 0);
    const times = this.style(13.5, 400, -0.1, true);
    draw(ctx, clock(part * player.seconds), times, lineX, h.timesY, p.grey, shown);
    const whole = clock(player.seconds);
    draw(ctx, whole, times, lineX + l.columnWidth - widthOf(ctx, whole, times), h.timesY, p.grey, shown);

    const q = (t - this.playedAt) / 0.12;
    this.disc(l.stageX, h.playY, h.playRadius * (1 - 0.06 * Math.exp(-q * q)), p.row, ink('play'));
    icon(ctx, player.playing ? 'pause' : 'play', l.stageX + (player.playing ? 0 : 1.5), h.playY, 27 * h.playRadius / 34, p.text, ink('play'));

    ctx.save();
    ctx.translate(l.stageX, h.nameY);
    ctx.scale(h.nameScale, h.nameScale);
    const title = this.style(34, 600, -1);
    const room = l.columnWidth;
    const width = Math.min(room, widthOf(ctx, now.name, title));
    this.called(now.name, title, -width / 2, 0, p.text, shown, room, 20 / 34);
    ctx.restore();
    centred(ctx, now.about, this.style(16, 400), l.stageX, h.aboutY, p.grey, shown, l.columnWidth);
    const tools = [['share', 'share', this.actions.offersShare], ['pencil', 'rename', true], ['trash', 'delete', true]];
    tools.forEach(([sign, what, there], n) => {
      if (!there) return;
      icon(ctx, sign, this.toolX(n), h.toolY, TOOL_ICON, p.text, ink(what));
      centred(ctx, word(what), this.style(13.5, 400), this.toolX(n), h.toolY + TOOL_WORDS, p.dust, ink(what), l.columnWidth / 3 - 8);
    });
    this.drawRows(t, shown, side);

    const said = this.notSaved && t < this.notSavedUntil ? this.notSaved : now.note;
    if (said) centred(ctx, word(said), this.style(14, 400), l.columnX, l.smallY, p.grey, shown, this.width - 24);
    else if (this.actions.offersCoffee) {
      const st = this.style(14, 500);
      const width = widthOf(ctx, word('coffee'), st);
      centred(ctx, word('coffee'), st, l.columnX + 9, l.smallY, p.coffee, ink('coffee'));
      icon(ctx, 'coffee', l.columnX + 9 - width / 2 - 17, l.smallY - 6, 17, p.coffee, ink('coffee'));
    }
  }

  drawSwitch(shown, side) {
    if (shown <= 0) return;
    const ctx = this.ctx, l = this.place, p = this.palette;
    const r = SWITCH_HEIGHT / 2;
    const x0 = l.stageX - SWITCH_WIDTH / 2;
    ctx.fillStyle = css(p.row, shown);
    roundRect(ctx, x0, l.switchY - r, x0 + SWITCH_WIDTH, l.switchY + r, r);
    ctx.fill();
    const knob = x0 + 3 + side * (SWITCH_WIDTH / 2 - 3);
    ctx.fillStyle = css(p.feeble, shown);
    roundRect(ctx, knob, l.switchY - r + 3, knob + SWITCH_WIDTH / 2 - 3, l.switchY + r - 3, r - 3);
    ctx.fill();
    const st = this.style(14, 600);
    centred(ctx, word('before'), st, l.stageX - SWITCH_WIDTH / 4 + 1, l.switchY + 5, mix(p.text, p.grey, side), shown * this.press('before'));
    centred(ctx, word('after'), st, l.stageX + SWITCH_WIDTH / 4 - 1, l.switchY + 5, mix(p.grey, p.text, side), shown * this.press('after'));
  }

  rowBody(y, white, saving, a) {
    const ctx = this.ctx, l = this.place, p = this.palette;
    const x0 = l.columnX - l.columnWidth / 2, x1 = x0 + l.columnWidth, r = l.rowHalf;
    const saved = !saving || saving.savedAt < 0 ? 0 : 1;
    halo(ctx, l.columnX, y, l.columnWidth, 2 * r, p.halo, (white ? 0.3 : 0.15 + 0.13 * saved) * a * (p.dark ? 1 : 0.35), this.dpr, white ? 22 : 18);
    ctx.fillStyle = css(white ? p.button : p.row, a);
    roundRect(ctx, x0, y - r, x1, y + r, r);
    ctx.fill();
    if (saving && saving.startedAt >= 0) {
      const fade = saving.savedAt < 0 ? 1 : 1 - ease((this.lastFrame - saving.savedAt) / 0.45);
      const colour = white ? mix(p.button, p.onButton, 0.14) : p.unlit;
      ctx.fillStyle = this.light(colour, x0, l.columnWidth, saving.shown, a * (white ? fade : 1));
      ctx.fill();
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = css(p.outline, 0.07 * a);
    ctx.stroke();
  }

  /** The arrow that becomes a tick. */
  rowEnd(t, y, white, saving, a, saved) {
    const ctx = this.ctx, l = this.place, p = this.palette;
    const x = l.columnX + l.columnWidth / 2 - 32;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (saved < 1) {
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = css(white ? p.onButton : p.arrow, a * (1 - saved));
      ctx.beginPath();
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x, y + 7);
      ctx.moveTo(x - 6, y + 1);
      ctx.lineTo(x, y + 7);
      ctx.lineTo(x + 6, y + 1);
      ctx.stroke();
    }
    if (saved > 0) {
      this.disc(x, y, 11 * (0.6 + 0.4 * saved), white ? p.onButton : p.button, a * saved);
      ctx.lineWidth = 2;
      ctx.strokeStyle = css(white ? p.button : p.onButton, a * saved);
      const part = ease((t - saving.savedAt - 0.12) / 0.3);
      const a1 = Math.min(1, part * 2.6);
      ctx.beginPath();
      ctx.moveTo(x - 4.6, y + 0.3);
      ctx.lineTo(x - 4.6 + 3.3 * a1, y + 0.3 + 3.3 * a1);
      if (part * 2.6 > 1) {
        const b = Math.min(1, (part * 2.6 - 1) / 1.6);
        ctx.moveTo(x - 1.3, y + 3.6);
        ctx.lineTo(x - 1.3 + 6.1 * b, y + 3.6 - 7.2 * b);
      }
      ctx.stroke();
    }
  }

  drawRows(t, shown, side) {
    const ctx = this.ctx, l = this.place, p = this.palette, now = this.heard;
    const rows = this.rows;
    const x0 = l.columnX - l.columnWidth / 2;
    const label = this.style(17, 600, -0.25), small = this.style(13.5, 400);
    const row = (n, white, saving, id, sign, name, abouts) => {
      const y = l.rowY(n, rows);
      const saved = saving.savedAt < 0 ? 0 : ease((t - saving.savedAt) / 0.45);
      const busy = saving.startedAt < 0 ? 0 : ease((t - saving.startedAt) / 0.25);
      const ink = white ? p.onButton : p.text;
      const quiet = white ? mix(p.onButton, p.button, 0.35) : p.aboutOn;
      const a = shown * this.press(id);
      this.rowBody(y, white, saving, shown);
      icon(ctx, sign, x0 + 30, y, 22, ink, a);
      draw(ctx, name, label, x0 + 54, y - 4, ink, a, l.columnWidth - 100);
      for (const [text, k] of abouts) draw(ctx, text, small, x0 + 54, y + 16, quiet, a * (1 - busy) * k, l.columnWidth - 110);
      draw(ctx, word('saving'), small, x0 + 54, y + 16, quiet, a * busy * (1 - saved));
      draw(ctx, word('saved'), small, x0 + 54, y + 16, quiet, a * saved);
      this.rowEnd(t, y, white, saving, a, saved);
    };
    // the dark ones first, so that the white one lies on top
    const y = l.rowY(rows - 1, rows);
    this.rowBody(y, false, null, shown);
    this.red(x0 + 30, y, shown * this.press('new'));
    draw(ctx, word('new_recording'), label, x0 + 54, y + 6, p.text, shown * this.press('new'), l.columnWidth - 90);
    // whoever brings a video wants the video back: it comes first, and the sound below it
    row(now.hasVideo ? 1 : 0, !now.hasVideo, this.saving, 'save', 'sound', word('save'),
      [[word('save_clean'), now.hasClean ? clamp(2 * side - 1) : 0], [word('save_original'), now.hasClean ? clamp(1 - 2 * side) : 1]]);
    if (now.hasVideo) row(0, true, this.savingVideo, 'video', 'video', word('save_video'), [[word('video_about'), 1]]);
  }

  /** What a screen reader hears about the screen. */
  say() {
    const parts = [];
    if (this.phase === 'OPEN') parts.push(this.entries.length ? word('app_name') : `${word('app_name')}. ${word('promise_one')} ${word('promise_two')}`);
    else if (this.phase === 'RECORDING') parts.push(word('recording'));
    else if (this.phase === 'WORKING') parts.push(word('network'));
    else if (this.heard) {
      parts.push(`${this.heard.name}, ${this.heard.about}`);
      if (this.heard.note) parts.push(word(this.heard.note));
    }
    if (this.problem) parts.push(word(this.problem));
    if (this.notSaved && this.now() < this.notSavedUntil) parts.push(word(this.notSaved));
    return parts.join('. ');
  }
}
