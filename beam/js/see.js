// The reading itself, as the app's eyes do it (eyes/see.cpp): one rectangle of a brightness picture, sharpened or not,
// handed to zxing-cpp (here through zxing-wasm), and what it found turned into finds. No worker in here: node tests it.

// A value from -1024 to 2047 (all that sharpening can give) as a brightness, or as a grey RGBA dot: clamped to 0..255.
const OFFSET = 1024;
const CLAMPED = Uint8Array.from({ length: 3072 }, (_, i) => Math.min(255, Math.max(0, i - OFFSET)));
const GREY = Uint32Array.from(CLAMPED, v => 0xff000000 | (v * 0x10101));

/**
 * Every dot plus [amount] times its difference from the average of the square around it, in the same whole numbers as
 * the app's. [out] is a byte a dot, or a word a dot: then it is the grey RGBA picture the reader takes, made in the
 * same pass. The row is walked in three parts so that the long middle has no edges to watch: a browser has no
 * many-dots-at-a-time sums like the app's library.
 */
export function sharpened(from, w, h, amount, r, out = new Uint8Array(w * h)) {
  const to = out instanceof Uint32Array ? GREY : CLAMPED;
  const column = new Int32Array(w);
  for (let y = -r; y <= r; y++) {
    const at = Math.min(h - 1, Math.max(0, y)) * w;
    for (let x = 0; x < w; x++) column[x] += from[at + x];
  }
  const n = (2 * r + 1) * (2 * r + 1);
  const strength = Math.trunc(amount * 64);
  const scale = Math.floor(65536 / n);
  const last = w - 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let x = -r; x <= r; x++) sum += column[x < 0 ? 0 : x > last ? last : x];
    let x = 0;
    for (; x <= r && x < w; x++) {
      const v = from[row + x];
      out[row + x] = to[OFFSET + v + (((v - ((sum * scale) >>> 16)) * strength) >> 6)];
      sum += column[x + r + 1 > last ? last : x + r + 1] - column[x - r < 0 ? 0 : x - r];
    }
    for (const middle = w - r - 1; x < middle; x++) {
      const v = from[row + x];
      out[row + x] = to[OFFSET + v + (((v - ((sum * scale) >>> 16)) * strength) >> 6)];
      sum += column[x + r + 1] - column[x - r];
    }
    for (; x < w; x++) {
      const v = from[row + x];
      out[row + x] = to[OFFSET + v + (((v - ((sum * scale) >>> 16)) * strength) >> 6)];
      sum += column[x + r + 1 > last ? last : x + r + 1] - column[x - r < 0 ? 0 : x - r];
    }
    const gone = Math.max(y - r, 0) * w, come = Math.min(y + r + 1, h - 1) * w;
    for (let i = 0; i < w; i++) column[i] += from[come + i] - from[gone + i];
  }
  return out;
}

/** Camera frames whose first plane is the brightness, one byte a dot: what the app's camera gives, too. */
export const WITH_BRIGHTNESS = new Set(['I420', 'I420A', 'I422', 'I444', 'NV12']);

/**
 * One rectangle [box] of such a [frame] (a VideoFrame), straight from the camera: no drawing, no colour sums. The frame
 * is copied out on even edges, as its half-size colour planes want, and the box cut from the first plane.
 */
export async function lumaOf(frame, box) {
  const seen = frame.visibleRect;
  const left = seen.x + box.left, top = seen.y + box.top, w = box.right - box.left, h = box.bottom - box.top;
  const x = left - (left & 1), y = top - (top & 1);
  const rect = { x, y, width: Math.min(frame.codedWidth - x, left + w - x + ((left + w) & 1)), height: Math.min(frame.codedHeight - y, top + h - y + ((top + h) & 1)) };
  const all = new Uint8Array(frame.allocationSize({ rect }));
  const [first] = await frame.copyTo(all, { rect });
  const from = first.offset + (top - y) * first.stride + (left - x);
  if (first.stride === w) return all.subarray(from, from + w * h);
  const out = new Uint8Array(w * h);
  for (let row = 0; row < h; row++) out.set(all.subarray(from + row * first.stride, from + row * first.stride + w), row * w);
  return out;
}

/** The brightness of an RGBA picture, one byte a dot. */
export function brightness(rgba, w, h, out = new Uint8Array(w * h)) {
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2]) >> 8;
  return out;
}

export function options(way) {
  return {
    formats: ['QRCode'], tryHarder: way.harder, tryRotate: false, tryInvert: false, tryDownscale: false, maxNumberOfSymbols: 255,
    returnErrors: true, binarizer: way.local ? 'LocalAverage' : 'GlobalHistogram',
  };
}

const NONE = new Uint8Array(0);

/** The picture at half its width and height, every dot the average of four: a quarter of the work for the reader. */
export function halved(from, w, h, out = new Uint8Array((w >> 1) * (h >> 1))) {
  const hw = w >> 1, hh = h >> 1;
  for (let y = 0, i = 0; y < hh; y++) {
    for (let x = 0, at = 2 * y * w; x < hw; x++, i++, at += 2) out[i] = (from[at] + from[at + 1] + from[at + w] + from[at + w + 1] + 2) >> 2;
  }
  return out;
}

/**
 * What zxing found, as the app hands it on: corners in the whole picture's pixels, bytes, and whether it is whole.
 * [scale] = camera pixels for one of the pixels that were read (2 when the picture was halved).
 */
export function toFinds(results, left, top, broken, scale = 1) {
  const finds = [];
  for (const code of results) {
    // A damaged code still holds good blips: their own seals tell which. `broken` only asks where codes are.
    const bytes = code.isValid || !broken ? code.bytes : NONE;
    if (!code.isValid && !broken && bytes.length < 400) continue; // a chance likeness
    if ((!bytes.length && !broken) || finds.length >= 255) continue;
    const p = code.position;
    finds.push({
      corners: [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft].flatMap(q => [Math.round(q.x * scale) + left, Math.round(q.y * scale) + top]),
      bytes, whole: code.isValid,
    });
  }
  return finds;
}

/**
 * Reads the part of the brightness picture [plane] (the crop itself: w x h, taken at left, top) the way [way].
 * [read] is zxing-wasm's readBarcodes.
 */
export async function see(read, plane, w, h, left, top, way, scale = 1) {
  if (w < 21 || h < 21) return [];
  // one buffer for every picture of this reader: a new one each time is tens of megabytes to clear away
  if (room.length < w * h) room = new Uint32Array(w * h);
  const words = room.subarray(0, w * h);
  if (way.sharpen > 0) sharpened(plane, w, h, way.sharpen, Math.min(7, Math.max(1, way.radius)), words);
  else for (let i = 0; i < words.length; i++) words[i] = GREY[OFFSET + plane[i]];
  const data = new Uint8ClampedArray(words.buffer, 0, words.length * 4);
  const results = await read({ data, width: w, height: h, colorSpace: 'srgb' }, options(way));
  return toFinds(results, left, top, way.broken, scale);
}

let room = new Uint32Array(0);
