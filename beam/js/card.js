// Port of core/Card.kt: what is coming: name, kind, size and the fingerprint (SHA-256) the arrived file must fit.
import { Names } from './names.js';
import { Rung } from './says.js';

const VERSION = 2;
const SPEEDS = 36 + Names.NAME_BYTES + Names.KIND_BYTES;
const utf8 = new TextEncoder();
const text = new TextDecoder('utf-8', { ignoreBOM: true });

export function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export class Card {
  constructor(name, kind, size, sha256) {
    this.name = name;
    this.kind = kind;
    this.size = size;
    this.sha256 = sha256;
  }

  /** The bytes of the card's body: version, fingerprint, name, kind; the rest zero but for the speeds at SPEEDS. */
  write(out, at, speeds = []) {
    const n = utf8.encode(this.name);
    const k = utf8.encode(this.kind);
    if (n.length > Names.NAME_BYTES || k.length > Names.KIND_BYTES || this.sha256.length !== 32) throw new Error('card too long');
    out[at] = VERSION;
    out.set(this.sha256, at + 1);
    out[at + 33] = n.length;
    out.set(n, at + 34);
    out[at + 34 + n.length] = k.length;
    out.set(k, at + 35 + n.length);
    Rung.write(speeds, out, at + SPEEDS);
  }

  same(other) {
    return this.name === other.name && this.kind === other.kind && this.size === other.size && sameBytes(this.sha256, other.sha256);
  }

  /** Null if it isn't a card we understand. Name and kind are cleaned: they come from outside. */
  static read(body, at, size) {
    if (body[at] !== VERSION) return null;
    const n = body[at + 33];
    if (n > Names.NAME_BYTES) return null;
    const k = body[at + 34 + n];
    if (k > Names.KIND_BYTES) return null;
    const name = text.decode(body.subarray(at + 34, at + 34 + n));
    const kind = text.decode(body.subarray(at + 35 + n, at + 35 + n + k));
    return new Card(Names.clean(name), Names.kind(kind), size, new Uint8Array(body.subarray(at + 1, at + 33))); // a copy
  }
}

Card.SPEEDS = SPEEDS;
