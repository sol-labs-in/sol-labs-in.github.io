// Port of core/Sender.kt: holds the file in memory and makes blip number n, any n, at any time.
import { Tuning } from './tuning.js';
import { Blip } from './blip.js';
import { Plan } from './plan.js';
import { Card } from './card.js';
import { Names } from './names.js';

export const sha256 = async bytes => new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));

export class Sender {
  /** [file]: a Uint8Array with all of it; [hash]: its SHA-256. Use [Sender.of] unless the hash is already known. */
  constructor(file, name, kind, id, hash) {
    const size = file.length;
    if (Names.problem(size) !== null) throw new Error(`size ${size}`);
    if (id < 0 || id > 0xffffff) throw new Error('id');
    this.id = id;
    this.plan = new Plan(size);
    // All pieces one after the other, the last one filled up with zeros. Block b's piece p is piece startOf(b) + p.
    const all = new Uint8Array(this.plan.pieces * Tuning.PIECE_BYTES);
    all.set(file);
    this.words = new Uint32Array(all.buffer);
    this.bytes = all;
    this.card = new Card(Names.clean(name), Names.kind(kind), size, hash);
  }

  static async of(file, name, kind, id) {
    return new Sender(file, name, kind, id, await sha256(file));
  }

  /** Writes blip [number] to out[at until at + Blip.BYTES]. */
  blip(number, out, at, desk = new Sender.Desk(), says = 0) {
    const plan = this.plan;
    const block = plan.blockOf(number);
    const start = plan.startOf(block);
    if (plan.isPlain(number)) {
      const from = (start + plan.plainPiece(number)) * Tuning.PIECE_BYTES;
      out.set(this.bytes.subarray(from, from + Tuning.PIECE_BYTES), at + Blip.HEAD);
    } else {
      const mix = desk.mix, words = this.words, row = desk.row;
      mix.fill(0);
      plan.recipe(number, block, this.id, row);
      for (let w = 0; w < plan.words(block); w++) {
        let bits = row[w];
        while (bits !== 0) {
          const bit = 31 - Math.clz32(bits & -bits);
          const from = (start + w * 32 + bit) * Plan.WORDS;
          for (let j = 0; j < Plan.WORDS; j++) mix[j] ^= words[from + j];
          bits = (bits & (bits - 1)) >>> 0;
        }
      }
      out.set(desk.bytes, at + Blip.HEAD);
    }
    Blip.close(out, at, Blip.DATA, this.id, this.card.size, number, says);
  }

  /** Writes the card as a blip. [number] only changes how it is scrambled. */
  cardBlip(number, out, at, says = 0, speeds = []) {
    out.fill(0, at + Blip.HEAD, at + Blip.BYTES);
    this.card.write(out, at + Blip.HEAD, speeds);
    Blip.close(out, at, Blip.CARD, this.id, this.card.size, number, says);
  }
}

/** Scratch of one maker. */
Sender.Desk = class {
  constructor() {
    this.row = new Uint32Array(2 * Math.floor((Tuning.BLOCK_PIECES + 63) / 64));
    this.mix = new Uint32Array(Plan.WORDS);
    this.bytes = new Uint8Array(this.mix.buffer);
  }
};
