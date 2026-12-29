// What the screen is painted with (the app's Ink.kt and Look.kt): the two looks, text in Inter, the icons, soft halos.
// As in SOL Beam, with the recorder's colours and a key of its own.
import { ICONS } from './icons.js';

export const DARK = Object.freeze({
  dark: true, background: 0x000000, text: 0xf5f5f7, grey: 0x86868b, unlit: 0x2c2c2e, dust: 0xa1a1a6, pillOff: 0x0e0e10,
  outline: 0xffffff, aboutOff: 0x636366, aboutOn: 0xa0a0a5, button: 0xf5f5f7, onButton: 0x000000, row: 0x1c1c1e,
  arrow: 0xd1d1d6, halo: 0xffffff, feeble: 0x48484a, coffee: 0x86b894, sunLow: 0xcdcdd2, sunHigh: 0xffffff, dare: 0x6e6e73,
  labelOff: 0x98989d, red: 0xff453a,
});
export const LIGHT = Object.freeze({
  dark: false, background: 0xffffff, text: 0x1d1d1f, grey: 0x6e6e73, unlit: 0xe8e8ed, dust: 0x86868b, pillOff: 0xfafafc,
  outline: 0x000000, aboutOff: 0x86868b, aboutOn: 0x6e6e73, button: 0x1d1d1f, onButton: 0xffffff, row: 0xf5f5f7,
  arrow: 0x6e6e73, halo: 0x000000, feeble: 0xc7c7cc, coffee: 0x4b8a5e, sunLow: 0x48484a, sunHigh: 0x1d1d1f, dare: 0x6e6e73,
  labelOff: 0x6e6e73, red: 0xff453a,
});

const KEPT = 'sol-recorder.look'; // the one thing kept: dark or light, and only on this device

/** Light on the web (the Android apps start dark), whatever the device says, until somebody finds out that the O in SOL can be tapped. */
export const Look = {
  chosen: LIGHT,
  load() {
    try {
      this.chosen = localStorage.getItem(KEPT) === 'dark' ? DARK : LIGHT;
    } catch { /* storage refused: light */ }
  },
  flip() {
    this.chosen = this.chosen === DARK ? LIGHT : DARK;
    try {
      localStorage.setItem(KEPT, this.chosen === LIGHT ? 'light' : 'dark');
    } catch { /* not kept */ }
  },
};

export const css = (colour, alpha = 1) => `rgba(${(colour >> 16) & 255},${(colour >> 8) & 255},${colour & 255},${Math.min(1, Math.max(0, alpha))})`;

export function mix(a, b, k) {
  const part = shift => Math.trunc(((a >>> shift) & 255) + (((b >>> shift) & 255) - ((a >>> shift) & 255)) * k + 0.5) << shift;
  return part(16) | part(8) | part(0);
}

/** Inter, from the folder. Text drawn before it is there would be measured in another font. */
export async function loadFonts(url) {
  try {
    const face = new FontFace('Inter', `url("${url}")`, { weight: '100 900' });
    document.fonts.add(await face.load());
  } catch { /* the system's own font will do */ }
}

export const style = (size, weight, spacing = -0.1, steady = false) => ({ size, weight, spacing, steady });

const fontOf = s => `${s.weight} ${s.size}px Inter, system-ui, sans-serif`;

function set(ctx, s) {
  ctx.font = fontOf(s);
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${s.spacing}px`;
}

export function widthOf(ctx, what, s) {
  set(ctx, s);
  if (s.steady) return steadyCells(ctx, what, s).reduce((a, c) => a + c.width, 0);
  return ctx.measureText(what).width;
}

/** All digits equally wide: a running number does not tremble. */
function steadyCells(ctx, what, s) {
  const digit = ctx.measureText('0').width;
  return [...what].map(ch => ({ ch, width: /\d/.test(ch) ? digit : ctx.measureText(ch).width }));
}

/** One line of text, its left edge at x, baseline y. Shrinks if it is wider than [room]. Returns how wide it came out. */
export function draw(ctx, what, s, x, y, colour, alpha, room = Infinity) {
  const width = widthOf(ctx, what, s);
  const scale = width > room ? room / width : 1;
  if (alpha <= 0.004) return width * scale;
  ctx.save();
  set(ctx, s);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = css(colour, alpha);
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if (s.steady) {
    let at = 0;
    for (const c of steadyCells(ctx, what, s)) {
      ctx.fillText(c.ch, at, 0);
      at += c.width;
    }
  } else {
    ctx.fillText(what, 0, 0);
  }
  ctx.restore();
  return width * scale;
}

export function centred(ctx, what, s, x, y, colour, alpha, room = Infinity) {
  if (alpha <= 0.004 || !what) return;
  const width = Math.min(room, widthOf(ctx, what, s));
  draw(ctx, what, s, x - width / 2, y, colour, alpha, room);
}

/** A sentence that may need two or three lines; y is the first baseline. */
export function paragraph(ctx, what, s, x, y, colour, alpha, room, step) {
  const lines = [];
  let line = '';
  for (const w of what.split(' ')) {
    const longer = line ? `${line} ${w}` : w;
    if (line && widthOf(ctx, longer, s) > room) {
      lines.push(line);
      line = w;
    } else {
      line = longer;
    }
  }
  lines.push(line);
  lines.forEach((l, i) => centred(ctx, l, s, x, y + i * step, colour, alpha, room));
  return lines.length;
}

/** [what] cut in the middle until it fits [room]. */
export function shortened(ctx, what, s, room) {
  if (widthOf(ctx, what, s) <= room) return what;
  const all = [...what];
  for (let keep = all.length - 1; keep > 1; keep--) {
    const cut = all.slice(0, Math.ceil(keep / 2)).join('') + '…' + all.slice(all.length - Math.floor(keep / 2)).join('');
    if (widthOf(ctx, cut, s) <= room) return cut;
  }
  return '…';
}

const paths = new Map();

export function icon(ctx, name, x, y, size, colour, alpha) {
  if (alpha <= 0.004) return;
  let path = paths.get(name);
  if (!path) paths.set(name, path = new Path2D(ICONS[name]));
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = css(colour, alpha);
  ctx.lineWidth = 1.7;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.stroke(path);
  ctx.restore();
}

export function roundRect(ctx, left, top, right, bottom, radius) {
  const r = Math.max(0, Math.min(radius, (right - left) / 2, (bottom - top) / 2));
  ctx.beginPath();
  ctx.moveTo(left + r, top);
  ctx.arcTo(right, top, right, bottom, r);
  ctx.arcTo(right, bottom, left, bottom, r);
  ctx.arcTo(left, bottom, left, top, r);
  ctx.arcTo(left, top, right, top, r);
  ctx.closePath();
}

/** A soft halo around a pill: the shadow of a pill drawn far off the canvas. [scale] = device pixels for one here. */
export function halo(ctx, x, y, width, height, colour, alpha, scale, blur = 22) {
  if (alpha <= 0.004) return;
  const away = 20000;
  ctx.save();
  ctx.shadowColor = css(colour, alpha);
  ctx.shadowBlur = blur * scale;
  ctx.shadowOffsetX = away * scale;
  ctx.fillStyle = '#000';
  roundRect(ctx, x - width / 2 - away, y - height / 2, x + width / 2 - away, y + height / 2, height / 2);
  ctx.fill();
  ctx.restore();
}
