// Port of core/Receiver.kt: takes blips, solves block by block, and never writes anything. It holds to one file. Before
// accept() another file is taken only when the first has been silent; refuse() turns the present one away for good.
import { Tuning } from './tuning.js';
import { Blip } from './blip.js';
import { Plan } from './plan.js';
import { Card, sameBytes } from './card.js';
import { Says, Rung } from './says.js';
import { Flow } from './flow.js';
import { sha256 } from './sender.js';

const now_ = () => Math.floor(performance.now());

/** XORs the bytes (from [from] on) of the first [count] rows into eq. */
function work(eq, from, rows, count) {
  const end = eq.length;
  let n = 0;
  for (; n + 4 <= count; n += 4) {
    const a = rows[n], b = rows[n + 1], c = rows[n + 2], d = rows[n + 3];
    for (let j = from; j < end; j++) eq[j] ^= a[j] ^ b[j] ^ c[j] ^ d[j];
  }
  for (; n < count; n++) {
    const a = rows[n];
    for (let j = from; j < end; j++) eq[j] ^= a[j];
  }
}

class Solving {
  constructor(plan, id) {
    this.plan = plan;
    this.id = id;
    this.blocks = new Array(plan.blocks).fill(null);
    this.solved = new Uint8Array(plan.pieces);
    this.card = null;
    this.rank = 0;
    this.done = 0;
    this.heard = 0;
    this.flow = new Flow();
    this.says = null;
    this.saidAt = -1;
    this.stopped = false;
    this.speeds = [];
  }
}

export class Receiver {
  constructor(clock = now_) {
    this.clock = clock;
    this.now = null;
    this.refused = new Set();
    this.row = new Uint32Array(2 * Math.floor((Tuning.BLOCK_PIECES + 63) / 64));
    this.used = new Array(Tuning.BLOCK_PIECES); // scratch: the rows an equation takes
    this.accepted = false;
    this.screen = 0; // of the blip taken last
    this.step = 0; // its sender's speed, and whether it was the card: for the page's Looked
    this.wasCard = false;
    this.bigAt = null;
    /** Blips that fitted their seal, and of those the ones that told nothing new. */
    this.caught = 0;
    this.useless = 0;
  }

  /** Another sender is showing a file beyond the limit; true for a few seconds after it was seen. */
  get tooBig() { return this.bigAt !== null && this.clock() - this.bigAt < 3000; }
  get card() { return this.now?.card ?? null; }
  get pieces() { return this.now?.plan.pieces ?? 0; }
  get id() { return this.now?.id ?? null; }
  /** How much of the file is known, 0 to 1. */
  get share() { const s = this.now; return !s || s.plan.pieces === 0 ? 0 : s.rank / s.plan.pieces; }
  get known() { return this.now?.rank ?? 0; }
  /** [blips the sender has shown, how many of them came in] since the first was seen. */
  get flow() { const f = this.now?.flow; return f ? [f.shown, f.got] : [0, 0]; }
  get says() { return this.now?.says ?? null; }
  get speeds() { return this.now?.speeds ?? []; }
  /** The sender of this file has said that it is stopping. */
  get stopped() { return this.now?.stopped ?? false; }
  /** Every piece solved and the card read. Whether it is the right file says exact(). */
  get done() { const s = this.now; return !!s && s.card !== null && s.done === s.plan.blocks; }

  /** Reads what one code held: blips one after the other. Returns how many were ours and whole. */
  takeCode(bytes, from = 0, length = bytes.length - from, screens = null) {
    let good = 0;
    for (let at = from; at + Blip.BYTES <= from + length; at += Blip.BYTES) {
      const took = this.take(bytes, at);
      if (took !== 'NOTHING' && took !== 'TOO_BIG') { // a file we won't take isn't "seen"
        good++;
        screens?.add(this.screen, this.step, this.wasCard);
      }
    }
    return good;
  }

  /** Takes the blip at [at]. The bytes are not changed and not kept. */
  take(raw, at = 0) {
    const head = Blip.open(raw, at);
    if (!head) return 'NOTHING';
    if (this.refused.has(head.id)) return 'NOTHING';
    if (head.size <= 0) return 'NOTHING';
    if (head.size > Tuning.MOST_BYTES) {
      this.bigAt = this.clock();
      return 'TOO_BIG';
    }
    const time = this.clock();
    let s = this.now;
    if (!s || s.id !== head.id || s.plan.size !== head.size) {
      if (s && (this.accepted || time - s.heard < Tuning.OTHER_SENDER_AFTER_MS)) return 'NOTHING';
      s = new Solving(new Plan(head.size), head.id);
      this.now = s;
      this.caught = 0;
      this.useless = 0;
    }
    s.heard = time;
    this.caught++;
    const says = Says.unpack(head.says);
    this.screen = says.screen;
    this.step = says.step;
    this.wasCard = head.kind === Blip.CARD;
    // Only what comes with a later blip is news. A card has numbers of its own. The stop mark is no speed.
    if (says.step === Says.STOP) s.stopped = true;
    else if (head.kind === Blip.DATA && head.number > s.saidAt) {
      s.saidAt = head.number;
      s.says = says;
    }
    // a copy whatever [raw] is (a Node Buffer's slice() is only a view): it is scrambled back and parts of it are kept
    const body = new Uint8Array(raw.subarray(at + Blip.HEAD, at + Blip.BYTES));
    if (head.kind === Blip.CARD) {
      Blip.scramble(body, 0, body.length, head.id, head.kind, head.number);
      const card = Card.read(body, 0, head.size);
      if (!card) return 'NOTHING';
      s.speeds = Rung.read(body, Card.SPEEDS);
      const had = s.card;
      if (had && (this.accepted || had.same(card))) return 'KNOWN'; // after the yes the card never changes
      s.card = card;
      return 'CARD';
    }
    s.flow.saw(head.number);
    const plan = s.plan;
    const b = plan.blockOf(head.number);
    let block = s.blocks[b];
    if (!block) {
      block = { rows: new Array(plan.sizeOf(b)).fill(null), pieces: null, rank: 0 };
      s.blocks[b] = block;
    }
    const rows = block.rows;
    if (!rows) {
      this.useless++;
      return 'KNOWN';
    }
    const k = rows.length;
    const words = plan.words(b);
    const row = this.row;
    // The recipe first, on its own: most of what tells nothing new is found without touching the bytes.
    const plain = plan.isPlain(head.number);
    if (plain) {
      row.fill(0, 0, words);
      const p = plan.plainPiece(head.number);
      row[p >>> 5] = 1 << (p % 32);
      if (s.solved[plan.startOf(b) + p]) {
        this.useless++;
        return 'KNOWN';
      }
    } else {
      plan.recipe(head.number, b, head.id, row);
    }
    Blip.scramble(body, 0, body.length, head.id, head.kind, head.number);
    const eq = new Uint32Array(words + Plan.WORDS);
    eq.set(row.subarray(0, words));
    new Uint8Array(eq.buffer, words * 4).set(body.subarray(0, Plan.WORDS * 4));
    // The recipe is worked down first, noting which rows it takes; their bytes are XORed only if something new is left,
    // four rows at a time. (The same sums as the app's, in another order: the page has no spare threads for them.)
    const used = this.used;
    let taken = 0;
    let w = 0;
    let reduced = false;
    while (w < words) {
      if (eq[w] === 0) {
        w++;
        continue;
      }
      const pivot = w * 32 + 31 - Math.clz32(eq[w] & -eq[w]);
      const have = rows[pivot];
      if (!have) {
        work(eq, words, used, taken);
        rows[pivot] = eq;
        block.rank++;
        s.rank++;
        if (plain && !reduced) s.solved[plan.startOf(b) + pivot] = 1;
        if (block.rank === k) this.solve(s, b, block);
        return 'NEW';
      }
      for (let j = w; j < words; j++) eq[j] ^= have[j];
      used[taken++] = have;
      reduced = true;
    }
    this.useless++;
    return 'KNOWN';
  }

  /** The block is full: work the equations from the last to the first, then forget them. */
  solve(s, b, block) {
    const rows = block.rows;
    const k = rows.length;
    const words = s.plan.words(b);
    const used = this.used;
    for (let i = k - 1; i >= 0; i--) {
      const eq = rows[i];
      let taken = 0;
      for (let w = i >>> 5; w < words; w++) {
        let bits = eq[w];
        if (w === i >>> 5) bits = (bits & (-2 << (i % 32))) >>> 0;
        while (bits !== 0) {
          used[taken++] = rows[w * 32 + 31 - Math.clz32(bits & -bits)];
          bits = (bits & (bits - 1)) >>> 0;
        }
      }
      work(eq, words, used, taken);
    }
    const pieces = new Uint32Array(k * Plan.WORDS);
    for (let i = 0; i < k; i++) pieces.set(rows[i].subarray(words), i * Plan.WORDS);
    block.pieces = pieces;
    block.rows = null;
    const from = s.plan.startOf(b);
    s.solved.fill(1, from, from + k);
    s.done++;
  }

  accept() { this.accepted = this.now !== null; }

  /** The person said no: forget it and don't take it again. */
  refuse() {
    if (this.now) this.refused.add(this.now.id);
    this.now = null;
    this.accepted = false;
    this.caught = 0;
    this.useless = 0;
  }

  /** Start over, for "Receive another". */
  another() { this.refuse(); }

  /** The share of solved pieces in each of [dots] equal parts of the file, in the file's order. */
  field(dots) {
    const out = new Float32Array(dots);
    const s = this.now;
    if (!s) return out;
    const n = s.plan.pieces;
    if (n === 0) return out;
    for (let d = 0; d < dots; d++) {
      const from = Math.floor(d * n / dots);
      const to = Math.max(from + 1, Math.floor((d + 1) * n / dots));
      let have = 0;
      for (let i = from; i < to; i++) have += s.solved[i];
      out[d] = have / (to - from);
    }
    return out;
  }

  /** The finished file in one piece. Only when [done]. */
  file() {
    if (!this.done) throw new Error('not done');
    const s = this.now;
    const out = new Uint8Array(s.plan.size);
    let at = 0;
    for (let b = 0; b < s.plan.blocks; b++) {
      const pieces = new Uint8Array(s.blocks[b].pieces.buffer);
      const n = Math.min(pieces.length, s.plan.size - at);
      out.set(pieces.subarray(0, n), at);
      at += n;
    }
    return out;
  }

  /** Is what arrived, byte for byte, what the card promised? False while not done. */
  async exact() {
    if (!this.done) return false;
    const promised = this.now.card.sha256;
    return sameBytes(await sha256(this.file()), promised);
  }
}
