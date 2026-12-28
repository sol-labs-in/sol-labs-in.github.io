// Port of core/Gaze.kt, Closeness.kt and Finds.kt's sizes. A box is {left, top, right, bottom} in pixels, right and
// bottom just outside. A find is {corners: [x, y × 4, clockwise from the code's top left], bytes, whole}.
import { Tuning } from './tuning.js';
import { Qr } from './qr.js';

export const box = (left, top, right, bottom) => ({ left, top, right, bottom });
const holds = (b, x, y) => x >= b.left && x < b.right && y >= b.top && y < b.bottom;

export function boxOf(find) {
  const c = find.corners;
  return box(Math.min(c[0], c[2], c[4], c[6]), Math.min(c[1], c[3], c[5], c[7]), Math.max(c[0], c[2], c[4], c[6]) + 1, Math.max(c[1], c[3], c[5], c[7]) + 1);
}

/** Camera pixels for one of the code's dots, if it is whole. */
export function pixelsADot(find) {
  if (!find.whole || !find.bytes.length || find.bytes.length > Qr.room(40)) return null;
  const c = find.corners;
  const edge = (a, b) => Math.hypot(c[2 * a] - c[2 * b], c[2 * a + 1] - c[2 * b + 1]);
  return (edge(0, 1) + edge(1, 2) + edge(2, 3) + edge(3, 0)) / 4 / Qr.side(Qr.versionFor(find.bytes.length));
}

/** Is the sender too far away? Judged from codes that were found but could not be read (their bytes are empty). */
export function tooFar(finds, width, height) {
  const short = Math.min(width, height);
  let biggest = 0;
  for (const f of finds) {
    if (f.bytes.length) return false;
    const b = boxOf(f);
    const w = b.right - b.left, h = b.bottom - b.top;
    const side = Math.min(w, h);
    // A real code is about square, also when seen at a slant.
    if (side < short * Tuning.CLOSER_NOISE || Math.max(w, h) > side * 1.6) continue;
    biggest = Math.max(biggest, side);
  }
  return biggest > 0 && biggest < short * Tuning.CLOSER_BELOW;
}

/** Where to look in the next picture: where the codes are, with a margin; the whole picture when they are lost. */
export class Gaze {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.seen = [];
    this.pictures = 0;
    this.looks = 0;
    this.misses = 0;
  }

  look() {
    const whole = box(0, 0, this.width, this.height);
    if (!this.seen.length || this.misses >= Tuning.GAZE_LOST_AFTER || ++this.looks % Tuning.GAZE_WHOLE_EVERY === 0) return whole;
    let left = this.width, top = this.height, right = 0, bottom = 0, biggest = 0;
    for (const { box: b } of this.seen) {
      left = Math.min(left, b.left);
      top = Math.min(top, b.top);
      right = Math.max(right, b.right);
      bottom = Math.max(bottom, b.bottom);
      biggest = Math.max(biggest, b.right - b.left, b.bottom - b.top);
    }
    const margin = Math.trunc(biggest * Tuning.GAZE_MARGIN);
    const out = box(Math.max(0, left - margin), Math.max(0, top - margin), Math.min(this.width, right + margin), Math.min(this.height, bottom + margin));
    if ((out.right - out.left) * (out.bottom - out.top) >= Tuning.GAZE_WHOLE_FROM * this.width * this.height) return whole;
    return out;
  }

  /** The box around the codes seen lately, with [room] of the biggest code's side around it; null = none. */
  codes(room) {
    if (!this.seen.length) return null;
    const margin = Math.trunc(Math.max(...this.seen.map(s => Math.max(s.box.right - s.box.left, s.box.bottom - s.box.top))) * room);
    return box(
      Math.max(0, Math.min(...this.seen.map(s => s.box.left)) - margin), Math.max(0, Math.min(...this.seen.map(s => s.box.top)) - margin),
      Math.min(this.width, Math.max(...this.seen.map(s => s.box.right)) + margin), Math.min(this.height, Math.max(...this.seen.map(s => s.box.bottom)) + margin));
  }

  /** What one picture held: the box around each code found, in the whole picture's pixels. */
  saw(found) {
    this.pictures++;
    this.misses = found.length ? 0 : this.misses + 1;
    for (const b of found) {
      const cx = Math.trunc((b.left + b.right) / 2);
      const cy = Math.trunc((b.top + b.bottom) / 2);
      const same = this.seen.find(s => holds(s.box, cx, cy));
      if (!same) {
        this.seen.push({ box: b, picture: this.pictures });
      } else {
        same.box = b;
        same.picture = this.pictures;
      }
    }
    this.seen = this.seen.filter(s => this.pictures - s.picture <= Tuning.GAZE_REMEMBERS);
  }
}
