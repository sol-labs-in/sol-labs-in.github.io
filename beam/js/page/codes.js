// The app's CodesView: one small picture of dots, drawn with every dot a whole number of device pixels and without any
// smoothing, on a white card that glows at its rim. The dots inside the letters S, O, L turn dark green as the file
// goes over; for a camera, which reads brightness only, they stay as good as black. Everything here is in device pixels.
import { Glow, NEON, NEON_PALE, CORNER_DOTS, between } from '../screen/glow.js';
import { Tuning } from '../tuning.js';
import { css, roundRect } from './ink.js';

function make(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** S, O and L in a grid of half the wall's dots: the O is the sun of the logo. */
function letters(w, h) {
  const out = new Uint8Array(w * h);
  const page = make(w, h);
  const pen = page.getContext('2d', { willReadFrequently: true });
  const tall = h >= w;
  const cell = (tall ? h : w) / 3;
  const size = Math.min(cell * 0.82, (tall ? w : h) * 0.82);
  ['S', 'O', 'L'].forEach((letter, i) => {
    const x = tall ? w / 2 : (i + 0.5) * cell;
    const y = tall ? (i + 0.5) * cell : h / 2;
    pen.clearRect(0, 0, w, h);
    pen.fillStyle = '#000';
    if (letter === 'O') {
      pen.beginPath();
      pen.arc(x, y, size / 2, 0, 2 * Math.PI);
      pen.fill();
    } else {
      pen.font = '600 100px Inter, system-ui, sans-serif';
      pen.textAlign = 'left';
      pen.textBaseline = 'alphabetic';
      const m = pen.measureText(letter);
      const tallness = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
      const k = size / tallness;
      pen.save();
      pen.translate(x, y);
      pen.scale(k, k);
      pen.fillText(letter, -(m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
      pen.restore();
    }
    const data = pen.getImageData(0, 0, w, h).data;
    for (let p = 0; p < out.length; p++) if (data[4 * p + 3] > 127) out[p] = i + 1;
  });
  return out;
}

export class Codes {
  constructor() {
    this.screen = null;
    this.clear();
  }

  clear() {
    this.screen = null;
    /** How much of the file is over there, 0 to 1; null = the other side isn't heard: black and white, a quiet rim. */
    this.share = null;
    /** The other side has trouble reading: nothing but black and white until this moment (performance.now()). */
    this.plainUntil = 0;
    this.shownShare = 0;
    this.colour = 0;
    this.heard = 0;
    this.last = 0;
  }

  /** [screen] = what the show worker drew: {dots, wall: {width, height, dot}}. */
  put(screen) {
    this.screen = screen;
    this.fresh = true;
  }

  prepare(wall) {
    const gw = (wall.width + 1) >> 1, gh = (wall.height + 1) >> 1;
    if (!this.glow || this.glow.width !== gw || this.glow.height !== gh) {
      this.glow = new Glow(gw, gh, letters(gw, gh));
      this.inks = new Int32Array(gw * gh);
      this.mixed = 0;
      this.light = null;
    }
    if (!this.picture || this.picture.width !== wall.width || this.picture.height !== wall.height) {
      this.picture = make(wall.width, wall.height);
      this.pen = this.picture.getContext('2d');
      this.image = this.pen.createImageData(wall.width, wall.height);
    }
  }

  /**
   * Draws onto [ctx] (identity transform, device pixels) in the room {left, top, width, height}, whole device pixels.
   * [dpr] sizes the halo. Returns where the dots stand {left, top, dot} or null.
   */
  draw(ctx, room, dpr, now, alpha) {
    const screen = this.screen;
    if (!screen) return null;
    const w = screen.wall;
    // The dot as large as this room takes, never more than the screen was drawn for.
    const dot = Math.min(w.dot, Math.floor(room.width / w.width), Math.floor(room.height / w.height));
    if (dot < 1) return null;
    this.prepare(w);
    const dt = Math.min(200, Math.max(0, now - this.last)) / 1000;
    this.last = now;
    const target = this.share;
    if (target !== null) this.shownShare += (target - this.shownShare) * Math.min(1, dt * 1.8);
    this.heard = Math.min(1, Math.max(0, this.heard + (target !== null ? dt / 0.8 : -dt / 0.8)));
    this.colour = Math.min(1, Math.max(0, this.colour + (target !== null && now >= this.plainUntil ? dt / 1.2 : -dt / 0.5)));
    const t = (now % 3_600_000) / 1000;

    const left = room.left + Math.floor((room.width - w.width * dot) / 2);
    const top = room.top + Math.floor((room.height - w.height * dot) / 2);
    const bw = w.width * dot, bh = w.height * dot;
    const round = Math.min(CORNER_DOTS * dot, 0.1 * Math.min(bw, bh));
    const tall = w.height >= w.width;

    ctx.save();
    ctx.globalAlpha = alpha;
    this.halo(ctx, left, top, bw, bh, dpr);
    ctx.fillStyle = '#fff';
    roundRect(ctx, left, top, left + bw, top + bh, round);
    ctx.fill();
    // the rim: white, and neon as far as the file has gone
    const lit = this.shownShare * this.heard;
    if (lit > 0.001) {
      const length = 0.45 * (tall ? bh : bw);
      const along = (t * 0.3 % 1) * length;
      const from = (tall ? top : left) + along - 2 * length;
      const span = (tall ? bh : bw) + 4 * length;
      const periods = Math.ceil(span / length);
      const g = tall ? ctx.createLinearGradient(0, from, 0, from + periods * length) : ctx.createLinearGradient(from, 0, from + periods * length, 0);
      for (let i = 0; i < periods; i++) {
        g.addColorStop(i / periods, css(NEON));
        g.addColorStop((i + 0.5) / periods, css(NEON_PALE));
      }
      g.addColorStop(1, css(NEON));
      const wide = Tuning.QUIET_DOTS * dot;
      // Four strips, cut to the card's round shape. No ring with a hole: an iPhone filled the hole as well, and the whole
      // card turned green behind the codes (28 Dec).
      ctx.save();
      roundRect(ctx, left, top, left + bw, top + bh, round);
      ctx.clip();
      ctx.fillStyle = g;
      const far = tall ? bh * lit : bw * lit; // how far down (or across) the file has gone
      const strip = (x, y, w, h) => {
        const right = tall ? x + w : Math.min(x + w, left + far), bottom = tall ? Math.min(y + h, top + far) : y + h;
        if (right > x && bottom > y) ctx.fillRect(x, y, right - x, bottom - y);
      };
      strip(left, top, bw, wide);
      strip(left, top + bh - wide, bw, wide);
      strip(left, top + wide, wide, bh - 2 * wide);
      strip(left + bw - wide, top + wide, wide, bh - 2 * wide);
      ctx.restore();
    }
    // the codes
    const coloured = this.colour > 0.001 && lit > 0.001;
    const remix = coloured && now - this.mixed >= 80;
    if (remix) {
      this.mixed = now;
      this.glow.mix(this.inks, this.shownShare, this.colour, t);
    }
    if (this.fresh || remix || coloured !== this.coloured) {
      this.fresh = false;
      this.coloured = coloured;
      const out = new Uint32Array(this.image.data.buffer);
      const gw = this.glow.width, dots = screen.dots;
      for (let y = 0, i = 0; y < w.height; y++) {
        const row = (y >> 1) * gw;
        for (let x = 0; x < w.width; x++, i++) {
          if (!dots[i]) out[i] = 0;
          else {
            const c = coloured ? this.inks[row + (x >> 1)] : 0;
            out[i] = 0xff000000 | ((c & 255) << 16) | (c & 0xff00) | (c >> 16); // ImageData is R, G, B, A in memory
          }
        }
      }
      this.pen.putImageData(this.image, 0, 0);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.picture, 0, 0, w.width, w.height, left, top, bw, bh);
    ctx.restore();
    return { left, top, dot };
  }

  /** A soft light around the card, on the black. */
  halo(ctx, left, top, bw, bh, dpr) {
    const step = Math.max(1, Math.round(16 * dpr / 2));
    const reach = Math.max(2, Math.round(26 * dpr / step));
    const w = Math.max(1, Math.trunc(bw / step)), h = Math.max(1, Math.trunc(bh / step));
    const tint = between(0xffffff, NEON, this.heard);
    if (!this.light || this.light.key !== `${w} ${h} ${reach}`) {
      const made = Glow.halo(w, h, reach);
      const canvas = make(made.width, made.height);
      const image = canvas.getContext('2d').createImageData(made.width, made.height);
      for (let i = 0; i < made.alpha.length; i++) image.data.set([255, 255, 255, made.alpha[i]], 4 * i);
      canvas.getContext('2d').putImageData(image, 0, 0);
      this.light = { key: `${w} ${h} ${reach}`, white: canvas, tinted: make(made.width, made.height), tint: -1 };
    }
    const light = this.light;
    if (light.tint !== tint) {
      light.tint = tint;
      const pen = light.tinted.getContext('2d');
      pen.globalCompositeOperation = 'copy';
      pen.drawImage(light.white, 0, 0);
      pen.globalCompositeOperation = 'source-in';
      pen.fillStyle = css(tint);
      pen.fillRect(0, 0, light.tinted.width, light.tinted.height);
    }
    const pad = reach * step;
    const was = ctx.globalAlpha;
    ctx.globalAlpha = was * Math.min(1, 0.28 + 0.5 * this.heard);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(light.tinted, left - pad, top - pad, bw + 2 * pad, bh + 2 * pad);
    ctx.globalAlpha = was;
  }
}
