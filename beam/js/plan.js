// Port of core/Plan.kt: what both sides know from the file's size alone: how it is cut into pieces and blocks, and what
// blip number n holds. First every piece plain, one block after the other in turn; then mixes, again one block after
// the other. Every round is turned by another amount.
import { Tuning } from './tuning.js';
import { Dice, high, low, mul64 } from './dice.js';

const x = new Uint32Array(2);

/** A recipe is one bit a piece, 32 bits a word here: two words for each of the app's 64-bit ones, low one first. */
export class Plan {
  constructor(size) {
    this.size = size;
    this.pieces = Math.floor((size + Tuning.PIECE_BYTES - 1) / Tuning.PIECE_BYTES);
    this.blocks = Math.floor((this.pieces + Tuning.BLOCK_PIECES - 1) / Tuning.BLOCK_PIECES);
    this.small = this.blocks === 0 ? 0 : Math.floor(this.pieces / this.blocks);
    this.bigger = this.blocks === 0 ? 0 : this.pieces % this.blocks;
  }

  sizeOf(block) {
    return block < this.bigger ? this.small + 1 : this.small;
  }

  /** The first piece of a block, counted through the whole file. */
  startOf(block) {
    return block * this.small + Math.min(block, this.bigger);
  }

  /** 32-bit words in a recipe of a block. */
  words(block) {
    return 2 * Math.floor((this.sizeOf(block) + 63) / 64);
  }

  isPlain(number) {
    return number < this.pieces;
  }

  blockOf(number) {
    if (this.blocks === 0) throw new Error('no blocks');
    if (number < this.pieces) {
      const round = Math.floor(number / this.blocks);
      let at = number % this.blocks;
      let among = this.blocks;
      if (round === this.small) { // the last round has only the bigger blocks
        among = this.bigger;
        at = number - this.small * this.blocks;
      }
      return (at + this.turn(round, among)) % among;
    }
    const mix = number - this.pieces;
    return (mix % this.blocks + this.turn(Math.floor(mix / this.blocks) + 1_000_003, this.blocks)) % this.blocks;
  }

  /** For a plain blip: which piece of its block. */
  plainPiece(number) {
    return Math.floor(number / this.blocks);
  }

  /** For a mix: one bit for every piece of the block that is mixed in. [row] has words(block) numbers at least. */
  recipe(number, block, id, row) {
    const k = this.sizeOf(block);
    const words = this.words(block);
    mul64(high(number), low(number), 0x2545f491, 0x4f6cdd1d, x);
    const dice = new Dice(x[0] ^ (id << 8), x[1]); // xor (id << 40)
    let any = 0;
    for (let i = 0; i < words; i += 2) {
      dice.next();
      let lo = dice.lo, hi = dice.hi;
      if (i === words - 2 && k % 64 !== 0) {
        const bits = k % 64;
        if (bits <= 32) {
          hi = 0;
          if (bits < 32) lo &= (1 << bits) - 1;
        } else {
          hi &= (1 << (bits - 32)) - 1;
        }
      }
      row[i] = lo;
      row[i + 1] = hi;
      any |= lo | hi;
    }
    if (any === 0) row[0] = 1;
  }

  turn(round, among) {
    mul64(high(round), low(round), 0x9e3779b9, 0x7f4a7c15, x);
    const sum = x[1] + 0x5350;
    let l = sum >>> 0;
    let h = (x[0] + (sum >= 4294967296 ? 1 : 0)) >>> 0;
    l = (l ^ ((l >>> 30) | (h << 2))) >>> 0;
    h = (h ^ (h >>> 30)) >>> 0;
    mul64(h, l, 0xbf58476d, 0x1ce4e5b9, x);
    h = x[0]; l = x[1];
    l = (l ^ ((l >>> 31) | (h << 1))) >>> 0;
    h = (h ^ (h >>> 31)) >>> 0;
    return ((h % among) * (4294967296 % among) + l % among) % among; // the whole 64 bits, unsigned
  }
}

/** 32-bit words that hold one piece (472 bytes). */
Plan.WORDS = Math.floor((Tuning.PIECE_BYTES + 7) / 8) * 2;
