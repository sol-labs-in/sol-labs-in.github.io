// Port of core/Blip.kt. One blip = 20 bytes head + PIECE_BYTES. Head, big-endian: kind (1), file id (3), file size (4),
// number (4), what the sender says about itself (4), seal (4). The seal is the CRC-32 of everything except itself. What
// follows the head is scrambled, so that a code never gets big empty areas, whatever the file holds.
import { Tuning } from './tuning.js';
import { Dice, high, low } from './dice.js';

const HEAD = 20;
const SAYS = 12;
const SEAL = 16;
const BYTES = HEAD + Tuning.PIECE_BYTES;

const CRC = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC[n] = c >>> 0;
}

function crc(c, raw, from, to) {
  for (let i = from; i < to; i++) c = CRC[(c ^ raw[i]) & 255] ^ (c >>> 8);
  return c;
}

export function putInt(out, at, v) {
  out[at] = v >>> 24;
  out[at + 1] = v >>> 16;
  out[at + 2] = v >>> 8;
  out[at + 3] = v;
}

export function getInt(raw, at) {
  return (raw[at] << 24) | (raw[at + 1] << 16) | (raw[at + 2] << 8) | raw[at + 3];
}

export const Blip = {
  HEAD,
  BYTES,
  /** A mix of the file, and the card. */
  DATA: 0xb7,
  CARD: 0xb8,

  seal(raw, from) {
    return ~crc(crc(-1, raw, from, from + SEAL), raw, from + HEAD, from + BYTES) | 0;
  },

  /** Writes the head over [out], whose body is already there, scrambles the body and seals it all. */
  close(out, at, kind, id, size, number, says = 0) {
    out[at] = kind;
    out[at + 1] = id >>> 16;
    out[at + 2] = id >>> 8;
    out[at + 3] = id;
    putInt(out, at + 4, size);
    putInt(out, at + 8, low(number));
    Blip.scramble(out, at + HEAD, BYTES - HEAD, id, kind, number);
    putInt(out, at + SAYS, says);
    putInt(out, at + SEAL, Blip.seal(out, at));
  },

  /** The head of the blip at [at], or null if it isn't ours or a single bit is wrong. The body stays scrambled. */
  open(raw, at = 0) {
    if (at < 0 || raw.length - at < BYTES) return null;
    const kind = raw[at];
    if (kind !== Blip.DATA && kind !== Blip.CARD) return null;
    if (getInt(raw, at + SEAL) !== Blip.seal(raw, at)) return null;
    const id = (raw[at + 1] << 16) | (raw[at + 2] << 8) | raw[at + 3];
    return { kind, id, size: getInt(raw, at + 4) >>> 0, number: getInt(raw, at + 8) >>> 0, says: getInt(raw, at + SAYS) };
  },

  /** XOR with numbers that only look random; doing it twice gives the bytes back. */
  scramble(bytes, from, length, id, kind, number) {
    // number xor (id << 32) xor (kind << 56) xor "SOL"
    const dice = new Dice(high(number) ^ id ^ (kind << 24), low(number) ^ 0x534f4c);
    let i = from;
    const end = from + length;
    while (i < end) {
      dice.next();
      let r = dice.lo;
      for (let n = 0; n < 8 && i < end; n++, i++) {
        if (n === 4) r = dice.hi;
        bytes[i] ^= r;
        r >>>= 8;
      }
    }
  },
};
