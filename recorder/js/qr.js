// Port of core/Qr.kt: a standard QR code (byte mode, repair level L, mask 0), written for speed: everything that
// doesn't change is worked out once per size.

const ECC = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
const BLOCKS = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25];
const exp = new Uint8Array(512);
const log = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  exp[i] = exp[i + 255] = x;
  log[x] = i;
  x = x & 128 ? (x << 1) ^ 0x11d : x << 1;
}

const shapes = [];
const side = version => version * 4 + 17;

function shape(version) {
  if (shapes[version]) return shapes[version];
  const n = side(version);
  const dark = new Uint8Array(n * n);
  const fixed = new Uint8Array(n * n);
  const set = (x, y, d) => {
    if (x >= 0 && x < n && y >= 0 && y < n) {
      dark[y * n + x] = d ? 1 : 0;
      fixed[y * n + x] = 1;
    }
  };
  for (let i = 0; i < n; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, d !== 2 && d !== 4);
      }
    }
  }
  if (version > 1) {
    const many = Math.floor(version / 7) + 2;
    const step = Math.floor((version * 8 + many * 3 + 5) / (many * 4 - 4)) * 2;
    const at = new Array(many).fill(0);
    at[0] = 6;
    for (let i = many - 1, p = n - 7; i >= 1; i--, p -= step) at[i] = p;
    for (let i = 0; i < many; i++) {
      for (let j = 0; j < many; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === many - 1) || (i === many - 1 && j === 0)) continue;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(at[i] + dx, at[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  { // level L, mask 0
    const data = 1 << 3;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const b = i => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, b(i));
    set(8, 7, b(6));
    set(8, 8, b(7));
    set(7, 8, b(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, b(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, b(i));
    set(8, n - 8, true);
  }
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const a = n - 11 + (i % 3);
      const c = Math.floor(i / 3);
      set(a, c, ((bits >>> i) & 1) === 1);
      set(c, a, ((bits >>> i) & 1) === 1);
    }
  }
  const order = [];
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < n; v++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const up = ((right + 1) & 2) === 0;
        const y = up ? n - 1 - v : v;
        if (!fixed[y * n + x]) order.push(y * n + x);
      }
    }
  }
  const total = Math.floor(order.length / 8);
  const blocks = BLOCKS[version];
  const ecc = ECC[version];
  const short = Math.floor(total / blocks);
  const shorts = blocks - (total % blocks);
  const bytes = total - blocks * ecc;
  const gen = new Uint8Array(ecc);
  gen[ecc - 1] = 1;
  const mul = (a, b) => (a && b ? exp[log[a] + log[b]] : 0);
  for (let i = 0, r = 1; i < ecc; i++) {
    for (let j = 0; j < ecc; j++) {
      gen[j] = mul(gen[j], r);
      if (j + 1 < ecc) gen[j] ^= gen[j + 1];
    }
    r = mul(r, 2);
  }
  const path = Int32Array.from(order);
  const flip = Uint8Array.from(order, p => ((p % n) + Math.floor(p / n)) % 2 === 0 ? 1 : 0);
  const from = [], length = [];
  for (let i = 0, k = 0; i < blocks; i++) {
    const len = short - ecc + (i < shorts ? 0 : 1);
    from.push(k);
    length.push(len);
    k += len;
  }
  return (shapes[version] = { n, fixed: dark, order: path, flip, bytes, ecc, genLog: Uint8Array.from(gen, g => log[g]), from, length, total });
}

export const Qr = {
  side,

  /** Bytes a code of this version holds. */
  room(version) {
    return shape(version).bytes - (version < 10 ? 2 : 3);
  },

  /** The smallest version that holds [bytes]. */
  versionFor(bytes) {
    for (let v = 1; v <= 40; v++) if (Qr.room(v) >= bytes) return v;
    throw new Error(`${bytes} bytes fit in no code`);
  },

  /** Writes the code for data[0 until length] into [into], one byte a dot (1 = dark), top left at [at] in rows of [stride]. */
  draw(data, length, version, into, at = 0, stride = side(version)) {
    const p = shape(version);
    if (length > Qr.room(version)) throw new Error('too long for this size');
    const words = new Uint8Array(p.bytes);
    let w = 0;
    let half = 4; // mode 0100, the length, the data: everything is shifted by half a byte
    const push = b => {
      words[w++] = (half << 4) | (b >>> 4);
      half = b & 15;
    };
    if (version >= 10) {
      push(length >>> 8);
      push(length & 255);
    } else {
      push(length);
    }
    for (let i = 0; i < length; i++) push(data[i]);
    words[w++] = half << 4;
    for (let pad = 0xec; w < p.bytes; pad ^= 0xec ^ 0x11) words[w++] = pad;
    const all = new Uint8Array(p.total);
    const many = p.from.length;
    const longest = p.length[many - 1];
    let k = 0;
    for (let i = 0; i < longest; i++) for (let b = 0; b < many; b++) if (i < p.length[b]) all[k++] = words[p.from[b] + i];
    const e = p.ecc;
    const base = k;
    const rem = new Uint8Array(e);
    for (let b = 0; b < many; b++) {
      rem.fill(0);
      const from = p.from[b];
      for (let i = 0; i < p.length[b]; i++) {
        const f = words[from + i] ^ rem[0];
        rem.copyWithin(0, 1, e);
        rem[e - 1] = 0;
        if (f !== 0) {
          const l = log[f];
          for (let j = 0; j < e; j++) rem[j] ^= exp[p.genLog[j] + l];
        }
      }
      for (let i = 0; i < e; i++) all[base + i * many + b] = rem[i];
    }
    const n = p.n;
    for (let y = 0; y < n; y++) into.set(p.fixed.subarray(y * n, (y + 1) * n), at + y * stride);
    const order = p.order, flip = p.flip, bits = p.total * 8;
    for (let i = 0; i < order.length; i++) {
      const bit = i < bits ? (all[i >>> 3] >>> (7 - (i & 7))) & 1 : 0;
      const o = order[i];
      into[stride === n ? at + o : at + Math.floor(o / n) * stride + (o % n)] = bit ^ flip[i];
    }
  },

  /** The dots of the code, n x n, 1 = dark. */
  dots(data, version) {
    const out = new Uint8Array(side(version) * side(version));
    Qr.draw(data, data.length, version, out);
    return out;
  },
};
