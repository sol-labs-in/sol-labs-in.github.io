// Endless numbers that only look random (SplitMix64, core/Blip.kt `Dice`). A 64-bit number is two 32-bit halves here:
// no BigInt, this runs for every blip.

const TWO32 = 4294967296;

/** The upper 32 bits of a * b, both taken as unsigned 32-bit numbers. */
export function mulHigh(a, b) {
  const al = a & 0xffff, ah = a >>> 16, bl = b & 0xffff, bh = b >>> 16;
  const low = al * bl, x = al * bh, y = ah * bl;
  const middle = (low >>> 16) + (x & 0xffff) + (y & 0xffff);
  return (ah * bh + (x >>> 16) + (y >>> 16) + (middle >>> 16)) >>> 0;
}

/** out[0] = high half, out[1] = low half of the lower 64 bits of (ah:al) * (bh:bl). */
export function mul64(ah, al, bh, bl, out) {
  out[0] = (mulHigh(al, bl) + Math.imul(ah, bl) + Math.imul(al, bh)) >>> 0;
  out[1] = Math.imul(al, bl) >>> 0;
  return out;
}

/** The two halves of a whole number from 0 to 2^53. */
export const high = n => Math.floor(n / TWO32) >>> 0;
export const low = n => n >>> 0;

const product = new Uint32Array(2);

export class Dice {
  /** [hi], [lo]: the two halves of the 64-bit start. */
  constructor(hi, lo) {
    this.sh = hi >>> 0;
    this.sl = lo >>> 0;
    /** The number [next] made last. */
    this.hi = 0;
    this.lo = 0;
  }

  next() {
    const sum = this.sl + 0x7f4a7c15; // 0x9E3779B97F4A7C15
    this.sl = sum >>> 0;
    this.sh = (this.sh + 0x9e3779b9 + (sum >= TWO32 ? 1 : 0)) >>> 0;
    let h = this.sh, l = this.sl;
    l = (l ^ ((l >>> 30) | (h << 2))) >>> 0;
    h = (h ^ (h >>> 30)) >>> 0;
    mul64(h, l, 0xbf58476d, 0x1ce4e5b9, product);
    h = product[0]; l = product[1];
    l = (l ^ ((l >>> 27) | (h << 5))) >>> 0;
    h = (h ^ (h >>> 27)) >>> 0;
    mul64(h, l, 0x94d049bb, 0x133111eb, product);
    h = product[0]; l = product[1];
    this.lo = (l ^ ((l >>> 31) | (h << 1))) >>> 0;
    this.hi = (h ^ (h >>> 31)) >>> 0;
  }
}
