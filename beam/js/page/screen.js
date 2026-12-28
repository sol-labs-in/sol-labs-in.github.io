// The whole page on canvas, as the app's BeamScreen: one screen whose contents change. All places come from
// screen/layout.js; this file only draws the model and passes taps on. Real buttons without a look of their own lie over
// the drawn ones, for taps, the keyboard and screen readers. Under the camera's window: #under; above it: #over.
import { Layout, DOT_COLUMNS, DOT_STEP, PERCENT_SIZE, PILL_HALF, ROW_HALF } from '../screen/layout.js';
import { Dots } from '../screen/dots.js';
import { breath, ease, sunlight, LOGO_SIZE, SUN_RADIUS, LETTER_GAP, SUN_REACH, NEON, GREEN_WARM } from '../screen/glow.js';
import { SignalLight, LIGHTS, blink } from '../screen/signal.js';
import { Say } from '../screen/say.js';
import { Names } from '../names.js';
import { Look, DARK, css, mix, style, draw, centred, paragraph, shortened, widthOf, icon, roundRect, halo } from './ink.js';
import * as W from './words.js';
import { Codes } from './codes.js';

const word = W.word;
const ICON_GAP = 9;
const FADE_S = 0.35;
const MAX_DOTS = DOT_COLUMNS * 18;
const CORNER = 32;
const ROUND = 21; // half of a round button in the corner
const SPEED_STEP = 20;
const WINDOW_DOTS = 14;
const NARROW = 130;
const WHITE = 0xffffff;
const ON_BLACK = DARK; // the sending screen is black whatever the look
const KIND_ICONS = { PHOTO: 'photo', VIDEO: 'video', SOUND: 'music', DOCUMENT: 'file_text', APP: 'package', ARCHIVE: 'file_zip', FILE: 'file' };

export class Model {
  constructor() {
    this.stage = 'HOME';
    this.trouble = null;
    this.clear();
    /** 'install' = the browser offers it; 'ios' = the hint "Share, then Add to Home Screen"; null. */
    this.install = null;
  }

  clear() {
    this.name = '';
    this.size = 0;
    this.type = '';
    this.heard = null; // percent the other side said
    this.stopping = false;
    this.percent = 0;
    this.field = new Float32Array(0);
    this.speed = null;
    this.left = null;
    this.closer = false;
    this.signal = 'NONE'; // how the codes come in: NONE, GOOD, WEAK, LOST
    this.saving = -1;
    this.saved = false;
    this.sharing = false;
  }

  get app() { return Names.isApp(this.name, this.type); }
}

export class Screen {
  /**
   * [el] = {under, over, window, video, hits, live}; [actions] = what the buttons do; [eye] = the camera's sitting, or
   * null: {shape (width by height of the camera's whole picture, or 0), pictured, mirrored, canFlip}.
   */
  constructor(model, el, actions) {
    this.model = model;
    this.el = el;
    this.actions = actions;
    this.under = el.under.getContext('2d');
    this.over = el.over.getContext('2d');
    this.codes = new Codes();
    this.dots = new Dots(MAX_DOTS);
    this.still = matchMedia('(prefers-reduced-motion: reduce)');
    this.shown = model.stage;
    this.was = model.stage;
    this.changedAt = -10;
    this.lastFrame = 0;
    this.savedAt = -100;
    this.writtenShown = 0;
    this.closerFade = 0;
    this.heardFade = 0;
    this.eye = null;
    this.rim = LIGHTS.GOOD;
    this.lostAt = 0;
    this.forgetAim();
    this.pressed = null;
    /** CSS pixels at the top of the sending screen that the codes keep out of (the numbers, when asked for). */
    this.band = 0;
    this.lastSpoken = '';
    this.queued = 0;
    this.calm = false;
    this.paintedAt = 0;
    this.buttons = {};
    this.makeButtons();
    this.resize();
  }

  forgetAim() {
    this.aimShape = this.eye?.shape || 0;
    this.pictureFade = 0;
    this.heldFade = 0;
  }

  makeButtons() {
    const a = this.actions;
    const list = {
      sun: ['', () => a.flipLook()], licences: [() => `${word('dare')} ${word('licences')}`, () => a.licences()],
      cup: [word('coffee'), () => a.coffee()], install: [word('install'), () => a.install()],
      send: [word('send_file'), () => a.send()], receive: [word('receive'), () => a.receive()],
      stop: [() => word(this.model.stage === 'SENDING' ? 'cancel' : 'stop'), () => a.stop()],
      again: [word('send_again'), () => a.again()], another: [word('send_another'), () => a.another()],
      cancel: [word('cancel'), () => a.cancel()], flip: [word('other_camera'), () => a.flipCamera()],
      save: [() => `${word('save')}. ${this.saveAbout()}`, () => a.save()], share: [`${word('share')}. ${word('share_about')}`, () => a.share()],
      receiveAnother: [word('receive_another'), () => a.receiveAnother()], coffee: [word('coffee'), () => a.coffee()],
      done: [word('done'), () => a.done()], cameraLine: [word('trouble_CAMERA_REFUSED'), () => a.allowCamera()],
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
      const press = down => () => {
        this.pressed = down ? id : this.pressed === id ? null : this.pressed;
        this.invalidate();
      };
      b.addEventListener('pointerdown', press(true));
      for (const e of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) b.addEventListener(e, press(false));
      this.el.hits.appendChild(b);
      this.buttons[id] = { el: b, label };
    }
  }

  // ---- the window

  resize() {
    const dpr = this.dpr = window.devicePixelRatio || 1;
    const probe = getComputedStyle(this.el.probe);
    const insets = [probe.paddingLeft, probe.paddingTop, probe.paddingRight, probe.paddingBottom].map(v => parseFloat(v) || 0);
    const text = Math.min(1.3, Math.max(1, (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16));
    // a window that is not on any screen yet has no size: nothing can be laid out in it
    const width = this.width = Math.max(200, document.documentElement.clientWidth || innerWidth);
    const height = this.height = Math.max(200, innerHeight);
    this.place = new Layout(width, height, ...insets, text);
    for (const c of [this.el.under, this.el.over, this.el.codes]) {
      // a canvas pixel is a device pixel: the codes are drawn without any smoothing
      c.width = Math.round(width * dpr);
      c.height = Math.round(height * dpr);
      c.style.width = `${c.width / dpr}px`;
      c.style.height = `${c.height / dpr}px`;
    }
    this.codes.light = null;
    this.codesPainted = null;
    this.changed();
  }

  /** The codes' room in device pixels. */
  codesRoom() {
    const c = this.place.codes, d = this.dpr;
    const left = Math.ceil(c.left * d), top = Math.ceil((c.top + this.band) * d);
    return { left, top, width: Math.floor(c.right * d) - left, height: Math.floor(c.bottom * d) - top };
  }

  // ---- what changes

  now() { return performance.now() / 1000; }

  changed() {
    const m = this.model;
    this.calm = false; // paint it now
    const t = this.now();
    if (m.stage !== this.shown) {
      this.was = this.shown;
      this.shown = m.stage;
      this.changedAt = t;
      if (this.shown === 'LOOKING') {
        this.dots.clear();
        if (this.was !== 'BUILDING') this.forgetAim();
      }
      if (this.shown === 'ARRIVED') {
        this.savedAt = -100;
        this.writtenShown = 0;
      }
    }
    if (m.saving < 0 && !m.saved) this.writtenShown = 0;
    if (!m.saved) this.savedAt = -100;
    this.codes.share = m.heard === null ? null : m.heard / 100;
    this.show();
    const said = this.spoken();
    if (said !== this.lastSpoken) {
      this.lastSpoken = said;
      this.el.live.textContent = said;
    }
    document.documentElement.dataset.stage = m.stage;
    document.documentElement.dataset.look = Look.chosen.dark ? 'dark' : 'light';
    this.invalidate();
  }

  get cameraShown() { return this.shown === 'LOOKING' || this.shown === 'BUILDING'; }
  get refused() { return this.model.trouble === 'CAMERA_REFUSED' || this.model.trouble === 'NO_CAMERA'; }
  get flipShown() { return this.cameraShown && !this.refused && !!this.eye?.canFlip; }

  show() {
    const s = this.shown, m = this.model, a = this.actions;
    const see = (id, yes) => {
      const b = this.buttons[id];
      b.el.hidden = !yes;
      if (yes) {
        const label = typeof b.label === 'function' ? b.label() : b.label;
        if (label && b.el.getAttribute('aria-label') !== label) b.el.setAttribute('aria-label', label);
      }
    };
    see('sun', s === 'HOME');
    see('licences', s === 'HOME');
    see('cup', s === 'HOME' && a.offersCoffee);
    see('install', s === 'HOME' && m.install !== null);
    see('send', s === 'HOME');
    see('receive', s === 'HOME');
    see('stop', s === 'SENDING' || s === 'PREPARING');
    see('again', s === 'SENT');
    see('another', s === 'SENT');
    see('cancel', s === 'LOOKING' || s === 'BUILDING');
    see('done', s === 'NOT_SENT' || s === 'NOT_RECEIVED');
    see('flip', this.flipShown);
    see('save', s === 'ARRIVED');
    see('share', s === 'ARRIVED' && a.offersShare);
    see('receiveAnother', s === 'ARRIVED');
    see('coffee', s === 'ARRIVED' && a.offersCoffee);
    see('cameraLine', s === 'LOOKING' && m.trouble === 'CAMERA_REFUSED');
    this.el.window.hidden = !(this.cameraShown && !this.refused);
    this.lay();
  }

  /** The buttons lie where things are drawn. */
  lay() {
    const l = this.place;
    const put = (id, x, y, w, h, round = h / 2) => {
      const s = this.buttons[id].el.style;
      s.left = `${x - w / 2}px`;
      s.top = `${y - h / 2}px`;
      s.width = `${w}px`;
      s.height = `${h}px`;
      s.borderRadius = `${round}px`;
    };
    const pill = (id, y) => put(id, l.columnX, y, l.column, 2 * PILL_HALF + 4);
    const quiet = (id, baseline, w = Math.min(l.column, 240)) => put(id, l.columnX, baseline - 5, w, 48);
    put('sun', l.logoX, l.logoY - SUN_RADIUS, 48, 48);
    put('licences', l.dareX, l.dareY - 5, 260, 44);
    put('cup', this.cornerX(false), l.cupY, 48, 48);
    put('install', this.cornerX(true), l.cupY, 48, 48);
    pill('send', l.sendY);
    pill('receive', l.receiveFirstY);
    if (this.shown === 'PREPARING') quiet('stop', l.readyStopY);
    else put('stop', l.strip ? l.stripStopX : l.sendingX, l.strip ? l.stripY : l.stopY - 5, l.strip ? 80 : 160, 48);
    pill('again', l.receiveY);
    quiet('another', l.noY);
    quiet('cancel', l.cancelY);
    put('done', l.stoppedX, l.doneY, l.column, 2 * PILL_HALF + 4);
    put('save', l.columnX, l.saveY, l.column, 2 * ROW_HALF + 6);
    put('share', l.columnX, l.shareY, l.column, 2 * ROW_HALF + 6);
    quiet('receiveAnother', l.anotherY);
    put('coffee', l.columnX, l.coffeeY - 4, 220, 36);
    const still = l.window(1);
    put('cameraLine', still.middleX, still.middleY, still.width, still.height, CORNER);
    this.layFlip(this.now());
  }

  /** The two round buttons beside the logo: coffee on the left, install on the right, their outer edges on the column's. */
  cornerX(right) {
    const l = this.place;
    const edge = l.wide ? 28 : l.columnX - l.column / 2;
    return right ? this.width - (l.wide ? 28 : this.width - l.columnX - l.column / 2) - ROUND : edge + ROUND;
  }

  round(ctx, name, x, y, colour, a) {
    const p = this.palette;
    ctx.beginPath();
    ctx.arc(x, y, ROUND, 0, 2 * Math.PI);
    ctx.fillStyle = css(p.row, a);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = css(p.outline, 0.12 * a);
    ctx.stroke();
    icon(ctx, name, x, y, 20, colour, a);
  }

  /** The camera's window: the same one while it looks and while the file comes. */
  windowAt() {
    // Until the camera has said its picture's shape: the shape the screen lies in, as a camera's picture does, so that
    // the window doesn't jump when the first picture comes.
    const lie = this.width > this.height ? 16 / 9 : 9 / 16;
    return this.place.window(this.refused ? 1 : this.aimShape || lie);
  }

  flipPlace(t) {
    const w = this.windowAt();
    return w.width < NARROW ? [w.right + 28, w.bottom - 22] : [w.right - 36, w.bottom - 36];
  }

  layFlip(t) {
    const [x, y] = this.flipPlace(t);
    const s = this.buttons.flip.el.style;
    s.left = `${x - 28}px`;
    s.top = `${y - 28}px`;
    s.width = s.height = '56px';
    s.borderRadius = '28px';
  }

  /** The camera's window shows all of its picture and stands still. */
  frame() {
    const w = this.windowAt();
    const s = this.el.window.style;
    s.left = `${w.left}px`;
    s.top = `${w.top}px`;
    s.width = `${w.width}px`;
    s.height = `${w.height}px`;
    this.el.video.style.transform = this.eye?.mirrored ? 'scaleX(-1)' : '';
  }

  // ---- drawing

  invalidate() {
    if (this.queued) return;
    this.queued = requestAnimationFrame(now => {
      this.queued = 0;
      this.beforePaint?.(now);
      this.paint();
    });
  }

  paint() {
    const l = this.place, m = this.model;
    if (document.hidden) return;
    // As the app: full rate only while something comes, goes or is written; else 30 times a second are enough, and the
    // readers get the rest of the machine. (The codes are put up on every frame of the display all the same.)
    if (this.calm && performance.now() - this.paintedAt < 30) {
      if (this.shown === 'SENDING') this.paintCodes(1);
      return this.invalidate();
    }
    this.paintedAt = performance.now();
    const t = this.now();
    const dt = Math.min(0.1, Math.max(0, t - this.lastFrame));
    this.lastFrame = t;
    const still = this.still.matches;
    const k = still ? 1 : ease((t - this.changedAt) / FADE_S);
    const palette = this.palette = Look.chosen;
    this.advance(t, dt);

    const ctx = this.under;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = css(palette.background);
    ctx.fillRect(0, 0, this.width + 1, this.height + 1);
    const blackness = this.shown === 'SENDING' ? k : this.was === 'SENDING' ? 1 - k : 0;
    if (blackness > 0) {
      ctx.fillStyle = css(ON_BLACK.background, blackness);
      ctx.fillRect(0, 0, this.width + 1, this.height + 1);
    }
    // The old screen leaves in the first half, the new one comes in the second: words never lie over words.
    if (k < 0.5 && this.was !== this.shown) this.stage(ctx, this.was, t, 1 - 2 * k);
    this.stage(ctx, this.shown, t, this.was === this.shown ? 1 : Math.max(0, 2 * k - 1));

    if (this.cameraShown && !this.refused) {
      this.el.video.style.opacity = String(this.pictureFade * (this.was === 'BUILDING' || this.was === 'LOOKING' ? 1 : k));
      this.frame();
      this.layFlip(t);
    }
    this.paintOver(t, k, still);
    this.paintCodes(k);

    const busy = k < 1 || (m.saving >= 0 && !m.saved) || (m.saved && t - this.savedAt < 1);
    this.calm = !busy;
    const s = this.shown;
    const moving = busy || (this.cameraShown && !this.refused) ||
      (!still && (s === 'HOME' || s === 'PREPARING' || (s === 'SENDING' && m.heard !== null))) ||
      s === 'SENDING' || (this.closerFade > 0.001 && this.closerFade < 0.999) ||
      (m.heard !== null && this.heardFade < 1) || (s === 'ARRIVED' && t - this.changedAt < 2);
    if (moving) this.invalidate();
  }

  paintCodes(k) {
    if (this.shown === 'SENDING' && k >= 1 && !this.codes.fresh && this.codesPainted === this.codes.screen) return;
    if (this.shown !== 'SENDING' && this.el.codes.hidden) return; // cleared when it was hidden
    this.codesPainted = this.codes.screen;
    const ctx = this.el.codes.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.el.codes.width, this.el.codes.height);
    this.el.codes.hidden = this.shown !== 'SENDING';
    if (this.shown !== 'SENDING') return;
    const at = this.codes.draw(ctx, this.codesRoom(), this.dpr, performance.now(), k);
    if (at) this.el.codes.dataset.at = `${at.left} ${at.top} ${at.dot}`;
  }

  /** Above the camera's picture: the green rim, the other camera's button, and the line at the bottom. */
  paintOver(t, k, still) {
    const ctx = this.over, l = this.place;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width + 1, this.height + 1);
    if (this.cameraShown && !this.refused) {
      const a = still || this.was === 'LOOKING' || this.was === 'BUILDING' ? 1 : k;
      const w = this.windowAt();
      if (this.heldFade > 0) {
        ctx.lineWidth = 4;
        ctx.strokeStyle = css(this.rim, this.heldFade * a);
        roundRect(ctx, w.left + 2, w.top + 2, w.right - 2, w.bottom - 2, CORNER - 2);
        ctx.stroke();
      }
      if (this.flipShown) {
        const alpha = a * this.press('flip');
        const [x, y] = this.flipPlace(t);
        ctx.fillStyle = css(0, 0.45 * alpha);
        ctx.beginPath();
        ctx.arc(x, y, 20, 0, 2 * Math.PI);
        ctx.fill();
        icon(ctx, 'camera_rotate', x, y, 20, WHITE, alpha);
      }
    }
    if (this.shown !== 'SENDING') centred(ctx, word('dare'), style(13.5 * l.text, 400, -0.1 * l.text), l.dareX, l.dareY, this.palette.dare, 1, l.column);
  }

  advance(t, dt) {
    const m = this.model;
    const step = dt / 0.25;
    this.closerFade = Math.min(1, Math.max(0, this.closerFade + (m.closer ? step : -step)));
    this.heardFade = m.heard === null ? 0 : Math.min(1, this.heardFade + step);
    if (this.shown === 'BUILDING') this.dots.follow(m.field, t, dt);
    if (m.saving >= 0 && !m.saved) this.writtenShown = Math.min(m.saving, this.writtenShown + dt * 2.5);
    if (m.saved && this.savedAt < 0) this.savedAt = t;
    if (!this.cameraShown) return;
    if (this.eye?.shape) this.aimShape = this.eye.shape;
    const fade = dt / 0.35;
    if (this.eye?.pictured) this.pictureFade = Math.min(1, this.pictureFade + fade);
    // Green = the codes come in, yellow = barely, blinking red = lost.
    const signal = m.signal;
    if (signal !== 'LOST') this.lostAt = t;
    if (signal !== 'NONE') this.rim = LIGHTS[signal];
    this.heldFade = signal === 'LOST' ? (this.still.matches ? 1 : blink(t - this.lostAt))
      : Math.min(1, Math.max(0, this.heldFade + (signal !== 'NONE' ? fade : -fade)));
  }

  stage(ctx, stage, t, a) {
    if (a <= 0.004) return;
    switch (stage) {
      case 'HOME': return this.drawHome(ctx, t, a);
      case 'PREPARING': return this.drawPreparing(ctx, t, a);
      case 'SENDING': return this.drawSending(ctx, a);
      case 'SENT': return this.drawSent(ctx, t, a);
      case 'LOOKING': return this.drawLooking(ctx, t, a);
      case 'BUILDING': return this.drawBuilding(ctx, t, a);
      case 'ARRIVED': return this.drawArrived(ctx, t, a);
      case 'NOT_SENT': return this.drawStopped(ctx, word('unsent_title'), W.unsentAbout(this.model.name), a);
      case 'NOT_RECEIVED': return this.drawStopped(ctx, word('stopped_title'), W.stoppedAbout(this.model.name), a);
    }
  }

  press(id) { return this.pressed === id ? 0.75 : 1; }

  s(size, weight, spacing = -0.1) { const k = this.place.text; return style(size * k, weight, spacing * k); }

  /** The white pill (the one thing to do) or the dark one, with a small drawing before its word. */
  pill(ctx, y, white, iconName, label, a, id, x = this.place.columnX) {
    const l = this.place, p = this.palette;
    const x0 = x - l.column / 2;
    const alpha = a * this.press(id);
    const r = PILL_HALF;
    if (white) {
      halo(ctx, x, y, l.column, 2 * r, p.halo, 0.3 * a * (p.dark ? 1 : 0.35), this.dpr);
      ctx.fillStyle = css(p.button, alpha);
      roundRect(ctx, x0, y - r, x0 + l.column, y + r, r);
      ctx.fill();
    } else {
      ctx.fillStyle = css(p.row, alpha);
      roundRect(ctx, x0, y - r, x0 + l.column, y + r, r);
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = css(p.outline, 0.10 * alpha);
      ctx.stroke();
    }
    const ink = white ? p.onButton : p.text;
    const st = this.s(17, 600, -0.25);
    const width = Math.min(l.column - 60, widthOf(ctx, label, st));
    const whole = width + (iconName ? 20 + ICON_GAP : 0);
    const left = x - whole / 2;
    if (iconName) icon(ctx, iconName, left + 10, y, 20, ink, alpha);
    draw(ctx, label, st, left + whole - width, y + 6 * l.text, ink, alpha, l.column - 60);
  }

  /** A text that can be tapped. */
  quiet(ctx, x, y, what, size, colour, a, id) {
    centred(ctx, what, this.s(size, 400), x, y, colour, a * this.press(id), 320);
  }

  logo(ctx, x, y, t, a) {
    const p = this.palette;
    const b = this.still.matches ? 0.5 : breath(t);
    const sunY = y - SUN_RADIUS;
    const strength = p.dark ? 1 : 0.35;
    // the light around the sun, at this moment of its breath
    const key = `${Math.round(b * 46)} ${p.dark} ${this.dpr}`;
    this.suns ??= new Map();
    let stops = this.suns.get(key);
    if (!stops) {
      stops = Array.from({ length: 25 }, (_, i) => {
        const d = SUN_REACH * (i / 24) ** 2;
        return [(i / 24) ** 2, i === 24 ? 0 : sunlight(d, Math.round(b * 46) / 46) * strength];
      });
      this.suns.set(key, stops);
    }
    const g = ctx.createRadialGradient(x, sunY, 0, x, sunY, SUN_REACH);
    for (const [at, alpha] of stops) g.addColorStop(at, css(p.halo, alpha * a));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, sunY, SUN_REACH, 0, 2 * Math.PI);
    ctx.fill();
    const low = p.dark ? p.sunLow : p.sunHigh;
    ctx.fillStyle = css(mix(low, p.sunHigh, b), a);
    ctx.beginPath();
    ctx.arc(x, sunY, SUN_RADIUS * (1 + 0.035 * b), 0, 2 * Math.PI);
    ctx.fill();
    const letters = style(LOGO_SIZE, 300, 0);
    draw(ctx, 'S', letters, x - LETTER_GAP - widthOf(ctx, 'S', letters), y, p.text, a);
    draw(ctx, 'L', letters, x + LETTER_GAP, y, p.text, a);
    // BEAM, centred by the ink of its letters: the spacing after the M does not count.
    const beam = style(12.5, 600, 0);
    const glyphs = [...word('beam_word')];
    const widths = glyphs.map(c => widthOf(ctx, c, beam));
    let at = x - (widths.reduce((s, w) => s + w, 0) + 9 * (glyphs.length - 1)) / 2;
    glyphs.forEach((c, i) => {
      draw(ctx, c, beam, at, y + 24, p.text, a);
      at += widths[i] + 9;
    });
  }

  /** The field of small dots. [stars]: the dots that shine do so in neon green (the file has arrived). */
  field(ctx, x, top, rows, a, stars, dot) {
    const l = this.place, p = this.palette;
    const scale = l.dotStep / DOT_STEP;
    const left = x - l.dotStep * (DOT_COLUMNS - 1) / 2;
    const star = p.dark ? mix(WHITE, NEON, 0.65) : mix(NEON, GREEN_WARM, 0.3);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < DOT_COLUMNS; c++) {
        const [lit, shine] = dot(r * DOT_COLUMNS + c);
        const cx = left + c * l.dotStep;
        const cy = top + l.dotRowStep / 2 + r * l.dotRowStep;
        if (shine > 0.01) {
          const reach = 10 * scale;
          const colour = stars ? NEON : p.halo;
          const [a0, a1] = stars ? [0.85, 0.35] : [0.75, 0.25];
          const strength = a * shine * (stars ? (p.dark ? 1 : 0.7) : p.dark ? 1 : 0.35);
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, reach);
          g.addColorStop(0, css(colour, a0 * strength));
          g.addColorStop(stars ? 0.45 : 0.4, css(colour, a1 * strength));
          g.addColorStop(1, css(colour, 0));
          ctx.fillStyle = g;
          ctx.fillRect(cx - reach, cy - reach, 2 * reach, 2 * reach);
        }
        const full = stars && shine > 0.01 ? star : p.dark ? WHITE : p.text;
        ctx.fillStyle = css(mix(p.unlit, full, lit), a);
        ctx.beginPath();
        ctx.arc(cx, cy, (2.2 + 0.7 * shine) * scale, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  }

  drawHome(ctx, t, a) {
    const l = this.place, p = this.palette, m = this.model;
    this.logo(ctx, l.logoX, l.logoY, t, a);
    if (this.actions.offersCoffee) this.round(ctx, 'coffee', this.cornerX(false), l.cupY, p.coffee, a * this.press('cup'));
    if (m.install) this.round(ctx, 'download', this.cornerX(true), l.cupY, p.text, a * this.press('install'));
    const time = this.still.matches ? 3 : t;
    this.field(ctx, l.stageX, l.homeDotsTop, l.homeDotsRows, a, false, i => [Dots.drift(i, time), Dots.spark(i, time)]);
    const head = this.s(27, 500, -0.3);
    centred(ctx, word('head_one'), head, l.stageX, l.head1Y, p.text, a, l.stage);
    centred(ctx, word('head_two'), head, l.stageX, l.head2Y, p.text, a, l.stage);
    centred(ctx, word('head_sub'), this.s(15, 400), l.stageX, l.subY, p.grey, a, l.stage);
    if (!m.trouble && l.showsBoth) centred(ctx, word('both_phones'), this.s(13, 400), l.columnX, l.bothY, p.aboutOff, a, l.column);
    if (m.trouble) paragraph(ctx, word(`trouble_${m.trouble}`), this.s(15, 400), l.columnX, l.problemY, p.dust, a, l.column, 20 * l.text);
    this.pill(ctx, l.sendY, true, 'arrow_up', word('send_file'), a, 'send');
    this.pill(ctx, l.receiveFirstY, false, 'camera', word('receive'), a, 'receive');
  }

  drawPreparing(ctx, t, a) {
    const l = this.place, p = this.palette;
    const time = this.still.matches ? 3 : t;
    this.field(ctx, l.stageX, l.arrivedDotsTop, l.arrivedDotsRows, a, false, i => [Dots.drift(i, time * 2), 0]);
    centred(ctx, this.model.name, this.s(27, 600, -0.4), l.columnX, l.arrivedNameY, p.text, a, l.column);
    centred(ctx, word('preparing'), this.s(16, 400), l.columnX, l.arrivedSubY, p.grey, a, l.column);
    this.quiet(ctx, l.columnX, l.readyStopY, word('stop'), 14, p.grey, a, 'stop');
  }

  /** The receiver's two lines under its percent, for the sender: "name, N seconds left" and the speed. */
  sendingLines(ctx, room) {
    const m = this.model;
    const st = this.s(15, 400);
    const whole = W.nameAndLeft(m.name, m.left);
    const lines = [];
    if (widthOf(ctx, whole, st) <= room) lines.push([whole, false]);
    else {
      lines.push([shortened(ctx, m.name, st, room), false]);
      const left = W.leftWords(m.left);
      if (left) lines.push([left, false]);
    }
    if (m.speed) lines.push([m.speed, true]);
    return lines;
  }

  drawCancel(ctx, x, y, a) {
    centred(ctx, word('cancel'), this.s(15, 400), x, y, ON_BLACK.dust, a * (this.model.stopping ? 0.35 : this.press('stop')), 160);
  }

  drawSending(ctx, a) {
    const l = this.place, m = this.model;
    const heard = m.heard;
    if (l.strip) {
      if (heard === null) {
        const room = l.stripRight - l.stripLeft;
        const name = this.s(15, 600, -0.2);
        draw(ctx, shortened(ctx, m.name, name, room), name, l.stripLeft, l.fileY, ON_BLACK.text, a, room);
        draw(ctx, W.sizeInView(m.size), this.s(13, 400), l.stripLeft, l.sizeY, ON_BLACK.grey, a, room);
      } else {
        const wide = this.bigPercent(ctx, l.stripLeft, l.stripPercentY, heard, ON_BLACK.text, ON_BLACK.grey, a * this.heardFade, true);
        const x = l.stripLeft + wide + 16;
        const room = l.stripRight - x;
        const lines = this.sendingLines(ctx, room);
        const from = lines.length === 1 ? [5] : lines.length === 2 ? [-3, SPEED_STEP - 2] : [-12, 5, 22];
        lines.forEach(([line, small], i) => draw(ctx, line, this.s(small ? 13 : 15, 400), x, l.stripY + from[i] * l.text, ON_BLACK.grey, a * this.heardFade, room));
      }
      return this.drawCancel(ctx, l.stripStopX, l.stopY, a);
    }
    const x = l.sendingX;
    const room = l.sendingWidth;
    if (heard === null) {
      centred(ctx, m.name, this.s(17, 600, -0.25), x, l.fileY, ON_BLACK.text, a, room);
      centred(ctx, Say.size(m.size), this.s(15, 400), x, l.sizeY, ON_BLACK.grey, a, room);
      paragraph(ctx, word('keep_in_view'), this.s(15, 400), x, l.quietY, ON_BLACK.grey, a, Math.min(room, 300), 21 * l.text);
    } else {
      this.bigPercent(ctx, x, l.heardY, heard, ON_BLACK.text, ON_BLACK.grey, a * this.heardFade);
      let y = l.heardLineY;
      for (const [line, small] of this.sendingLines(ctx, room)) {
        centred(ctx, line, this.s(small ? 13 : 15, 400), x, y, ON_BLACK.grey, a * this.heardFade, room);
        y += SPEED_STEP * l.text;
      }
    }
    this.drawCancel(ctx, x, l.stopY, a);
  }

  /** The big thin percent, the same on both sides; x is its middle, or its left edge. Returns how wide it is. */
  bigPercent(ctx, x, y, percent, colour, grey, a, fromLeft = false) {
    const number = style(PERCENT_SIZE, 300, -PERCENT_SIZE * 0.038, true);
    const sign = style(27, 300, -0.25);
    const nw = widthOf(ctx, String(percent), number), sw = widthOf(ctx, '%', sign);
    const gap = PERCENT_SIZE * 0.12;
    const wide = nw + gap + sw;
    const left = fromLeft ? x : x - wide / 2;
    draw(ctx, String(percent), number, left, y, colour, a);
    draw(ctx, '%', sign, left + nw + gap, y, grey, a);
    return wide;
  }

  drawSent(ctx, t, a) {
    const l = this.place, p = this.palette, m = this.model;
    this.field(ctx, l.stageX, l.arrivedDotsTop, l.arrivedDotsRows, a, true, i => [1, Dots.star(i) ? 1 : 0]);
    centred(ctx, word('sent'), this.s(27, 600, -0.4), l.stageX, l.arrivedNameY, p.text, a, l.stage);
    centred(ctx, W.sentAbout(m.name, m.size), this.s(16, 400), l.stageX, l.arrivedSubY, p.grey, a, l.stage);
    this.pill(ctx, l.receiveY, true, 'arrow_up', word('send_again'), a, 'again');
    this.quiet(ctx, l.columnX, l.noY, word('send_another'), 15, p.dust, a, 'another');
  }

  /** The camera's window under its picture: the green light once the speed is held; before a picture, drifting dots. */
  drawFrame(ctx, w, t, a) {
    const p = this.palette;
    const empty = this.refused ? 0 : 1 - this.pictureFade;
    if (this.heldFade > 0 && !this.refused) {
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 14; i++) { // rings, each fainter than the one inside it
        const out = 0.8 + 1.5 * i;
        ctx.strokeStyle = css(this.rim, 0.55 * Math.exp(-((i / 5.5) ** 2)) * this.heldFade * a);
        roundRect(ctx, w.left - out, w.top - out, w.right + out, w.bottom + out, CORNER + out);
        ctx.stroke();
      }
    }
    ctx.fillStyle = css(mix(p.row, p.pillOff, empty), a);
    roundRect(ctx, w.left, w.top, w.right, w.bottom, CORNER);
    ctx.fill();
    if (empty <= 0.004) return;
    ctx.lineWidth = 1;
    ctx.strokeStyle = css(p.dark ? 0x3a3a3c : p.feeble, a * empty);
    roundRect(ctx, w.left + 0.5, w.top + 0.5, w.right - 0.5, w.bottom - 0.5, CORNER);
    ctx.stroke();
    const inset = 22;
    const step = (w.width - 2 * inset) / (WINDOW_DOTS - 1);
    if (step <= 0) return;
    const rows = Math.trunc((w.height - 2 * inset) / step) + 1;
    const top = w.middleY - (rows - 1) * step / 2;
    const time = this.still.matches ? 3 : t;
    const lit = p.dark ? WHITE : p.text;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < WINDOW_DOTS; c++) {
        ctx.fillStyle = css(mix(p.unlit, lit, 0.7 * Dots.drift(r * WINDOW_DOTS + c, time)), a * empty);
        ctx.beginPath();
        ctx.arc(w.left + inset + c * step, top + r * step, Math.min(2.6, step * 0.14), 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  }

  drawLooking(ctx, t, a) {
    const l = this.place, p = this.palette, m = this.model;
    const w = this.windowAt();
    this.drawFrame(ctx, w, t, a);
    const trouble = m.trouble;
    if (this.refused) {
      paragraph(ctx, word(`trouble_${trouble}`), this.s(15, 400), w.middleX, w.middleY - 4, p.dust, a * this.press('cameraLine'), w.width - 40, 21 * l.text);
    } else {
      const x = l.wide ? l.columnX : l.stageX;
      const y = l.hintY(w);
      centred(ctx, word(m.signal === 'GOOD' ? 'hold_there' : 'fill_frame'), this.s(15, 400), x, y, p.dust, a, l.column);
      const said = trouble ? word(`trouble_${trouble}`) : this.closerFade > 0 ? word('closer') : '';
      if (said) paragraph(ctx, said, this.s(15, 600), x, y + 30 * l.text, p.text, a * (trouble ? 1 : this.closerFade), l.column, 21 * l.text);
    }
    this.quiet(ctx, l.columnX, l.cancelY, word('cancel'), 14, p.grey, a, 'cancel');
  }

  drawBuilding(ctx, t, a) {
    const l = this.place, p = this.palette, m = this.model;
    this.drawFrame(ctx, this.windowAt(), t, a);
    this.bigPercent(ctx, l.columnX, l.percentY, m.percent, p.text, p.grey, a);
    centred(ctx, W.nameAndLeft(m.name, m.left), this.s(15, 400), l.columnX, l.lineY, p.grey, a, l.column);
    const bold = !!m.trouble || m.closer;
    const note = m.trouble ? word(`trouble_${m.trouble}`) : m.closer ? word('closer') : m.signal === 'LOST' ? word('fill_frame') : m.speed;
    if (note) centred(ctx, note, this.s(13, bold ? 600 : 400), l.columnX, l.speedY, bold ? p.text : p.grey, a, l.column);
    const still = this.still.matches;
    this.field(ctx, l.columnX, l.buildDotsTop, l.buildDotsRows, a, false, i => {
      // Each dot is a part of the file; the field is asked for with exactly this many dots.
      if (i >= this.dots.lit.length) return [0, 0];
      const beat = still ? 0 : this.dots.twinkle(i, t);
      const lit = this.dots.lit[i];
      return lit >= 1 ? [1, Math.max(this.dots.fresh(i, t), 0.45 * beat)] : [Math.max(lit, 0.85 * beat), 0];
    });
    this.quiet(ctx, l.columnX, l.cancelY, word('cancel'), 14, p.grey, a, 'cancel');
  }

  /** The other side pressed Cancel. */
  drawStopped(ctx, title, about, a) {
    const l = this.place, p = this.palette;
    centred(ctx, title, this.s(27, 600, -0.4), l.stoppedX, l.stoppedY, p.text, a, l.column);
    paragraph(ctx, about, this.s(16, 400), l.stoppedX, l.stoppedSubY, p.grey, a, l.column, 22 * l.text);
    this.pill(ctx, l.doneY, true, null, word('done'), a, 'done', l.stoppedX);
  }

  saveAbout() {
    const m = this.model;
    return word(m.saved ? 'saved' : m.saving >= 0 ? 'saving' : 'save_about');
  }

  drawArrived(ctx, t, a) {
    const l = this.place, p = this.palette, m = this.model;
    this.field(ctx, l.stageX, l.arrivedDotsTop, l.arrivedDotsRows, a, true, i => [1, Dots.star(i) ? 1 : 0]);
    centred(ctx, m.name, this.s(27, 600, -0.4), l.stageX, l.arrivedNameY, p.text, a, l.stage);
    const st = this.s(16, 400);
    const exact = W.exactCopy(m.size);
    const from = l.stageX - (Math.min(l.stage - 28, widthOf(ctx, exact, st)) + 26) / 2;
    icon(ctx, 'circle_check', from + 10, l.arrivedSubY - 5.5 * l.text, 20, p.coffee, a);
    draw(ctx, exact, st, from + 26, l.arrivedSubY, p.grey, a, l.stage - 28);
    const note = m.trouble ? word(`trouble_${m.trouble}`) : m.app ? word('app_warning') : null;
    if (note) paragraph(ctx, note, this.s(13.5, 600), l.stageX, l.arrivedWarnY, p.text, a, l.stage, 18 * l.text);
    this.row(ctx, l.saveY, true, KIND_ICONS[Say.kind(m.name, m.type)], word('save'), this.saveAbout(), a, 'save', t);
    if (this.actions.offersShare) this.row(ctx, l.shareY, false, 'share', word('share'), word('share_about'), a, 'share', t);
    this.quiet(ctx, l.columnX, l.anotherY, word('receive_another'), 15, p.dust, a, 'receiveAnother');
    if (this.actions.offersCoffee) {
      const cs = this.s(15, 400);
      const width = widthOf(ctx, word('coffee'), cs);
      const alpha = a * this.press('coffee');
      const left = l.columnX - (17 + 8 + width) / 2;
      icon(ctx, 'coffee', left + 8.5, l.coffeeY - 5, 17, p.coffee, alpha);
      draw(ctx, word('coffee'), cs, left + 25, l.coffeeY, p.coffee, alpha);
    }
  }

  /** One row: a drawing, what it does, one line about it, and at the end an arrow (that becomes a tick once saved). */
  row(ctx, y, white, iconName, name, about, a, id, t) {
    const l = this.place, p = this.palette, m = this.model;
    const x0 = l.columnX - l.column / 2;
    const x1 = x0 + l.column;
    const r = ROW_HALF;
    const alpha = a * this.press(id);
    halo(ctx, l.columnX, y, l.column, 2 * r, p.halo, (white ? 0.3 : 0.15) * a * (p.dark ? 1 : 0.35), this.dpr);
    ctx.fillStyle = css(white ? p.button : p.row, alpha);
    roundRect(ctx, x0, y - r, x1, y + r, r);
    ctx.fill();
    const saved = !white || this.savedAt < 0 ? 0 : ease((t - this.savedAt) / 0.45);
    if (white && m.saving >= 0 && !m.saved) {
      // a slightly darker white wipes across while the file is written
      const wipe = mix(p.button, p.onButton, 0.14);
      const from = x0 + l.column * (-0.057 + 1.077 * this.writtenShown);
      const g = ctx.createLinearGradient(from, 0, from + l.column * 0.057, 0);
      g.addColorStop(0, css(wipe, a * (1 - saved)));
      g.addColorStop(1, css(wipe, 0));
      ctx.fillStyle = g;
      ctx.fill();
    }
    if (!white) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = css(p.outline, 0.07 * alpha);
      ctx.stroke();
    }
    const ink = white ? p.onButton : p.text;
    const quiet = white ? mix(p.onButton, p.button, 0.35) : p.aboutOn;
    icon(ctx, iconName, x0 + 30, y, 22, ink, alpha);
    draw(ctx, name, this.s(17, 600, -0.25), x0 + 54, y - 4, ink, alpha, l.column - 100);
    draw(ctx, about, this.s(13.5, 400), x0 + 54, y + 16 * l.text, quiet, alpha, l.column - 100);
    const x = x1 - 32;
    if (!white) return icon(ctx, 'chevron_right', x, y, 22, p.arrow, alpha);
    if (saved < 1) icon(ctx, 'arrow_down', x, y, 22, ink, alpha * (1 - saved));
    if (saved > 0) {
      ctx.fillStyle = css(p.onButton, alpha * saved);
      ctx.beginPath();
      ctx.arc(x, y, 11 * (0.6 + 0.4 * saved), 0, 2 * Math.PI);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.strokeStyle = css(p.button, alpha * saved);
      const part = ease((t - this.savedAt - 0.12) / 0.3);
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

  /** What a screen reader hears about the screen: the file, the numbers, the sentence. */
  spoken() {
    const m = this.model;
    const parts = [];
    switch (m.stage) {
      case 'HOME': parts.push(`${word('app_name')}. ${word('head_one')} ${word('head_two')}`); break;
      case 'PREPARING': parts.push(`${m.name}. ${word('preparing')}`); break;
      case 'SENDING': parts.push(`${m.name}, ${Say.size(m.size)}. ${m.heard !== null ? W.percentWords(m.heard) : word('keep_in_view')}`); break;
      case 'SENT': parts.push(`${word('sent')}. ${m.name}`); break;
      case 'LOOKING': parts.push(word(m.closer ? 'closer' : m.signal === 'GOOD' ? 'hold_there' : 'fill_frame')); break;
      case 'BUILDING': parts.push(`${W.percentWords(Math.floor(m.percent / 10) * 10)}. ${m.name}`); break;
      case 'ARRIVED': parts.push(`${m.name}. ${W.exactCopy(m.size)}${m.app ? `. ${word('app_warning')}` : ''}`); break;
      case 'NOT_SENT': parts.push(`${word('unsent_title')}. ${W.unsentAbout(m.name)}`); break;
      case 'NOT_RECEIVED': parts.push(`${word('stopped_title')}. ${W.stoppedAbout(m.name)}`); break;
    }
    if (m.trouble) parts.push(word(`trouble_${m.trouble}`));
    return parts.join('. ');
  }
}
