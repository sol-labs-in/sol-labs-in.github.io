// Sound in a file for a while, port of the app's FileShelf.kt: 16 bits a sample, every block stored as loud as it goes
// and remembering by how much, so that a very quiet recording can be made louder later without its steps being heard.
// `file` has append(Uint8Array), read(at, count) -> Uint8Array, size, remove(); append and read are synchronous.

const PART = 4800;

export function shelf(file) {
  return {
    append(block) {
      for (let from = 0; from < block.length; from += PART) {
        const n = Math.min(PART, block.length - from);
        let most = 0;
        for (let i = from; i < from + n; i++) if (Math.abs(block[i]) > most) most = Math.abs(block[i]);
        const unit = Math.fround(Math.max(most, 1e-9) / 32767);
        const bytes = new Uint8Array(8 + n * 2);
        const head = new DataView(bytes.buffer);
        head.setUint32(0, n, true);
        head.setFloat32(4, unit, true);
        const shorts = new Int16Array(bytes.buffer, 8, n);
        for (let i = 0; i < n; i++) shorts[i] = Math.floor(Math.fround(block[from + i] / unit) + 0.5);
        file.append(bytes);
      }
    },
    async read(each) {
      let at = 0;
      let blocks = 0;
      while (at + 8 <= file.size) {
        const head = new DataView(file.read(at, 8).slice().buffer);
        const n = head.getUint32(0, true);
        const unit = head.getFloat32(4, true);
        const shorts = new Int16Array(file.read(at + 8, n * 2).slice().buffer);
        at += 8 + n * 2;
        const out = new Float32Array(n);
        for (let i = 0; i < n; i++) out[i] = shorts[i] * unit;
        await each(out);
        if (++blocks % 100 === 0) await new Promise(done => setTimeout(done)); // room for a Cancel to get in
      }
    },
    delete() {
      file.remove();
    },
  };
}

// The same file kept in memory: for tests and short sounds.
export function memoryFile() {
  const parts = [];
  const starts = [];
  return {
    size: 0,
    append(bytes) {
      starts.push(this.size);
      parts.push(bytes.slice());
      this.size += bytes.length;
    },
    read(at, count) {
      let lo = 0, hi = starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid] <= at) lo = mid; else hi = mid - 1;
      }
      const out = new Uint8Array(count);
      let done = 0;
      while (done < count) {
        const part = parts[lo];
        const from = at + done - starts[lo];
        const n = Math.min(count - done, part.length - from);
        out.set(part.subarray(from, from + n), done);
        done += n;
        lo++;
      }
      return out;
    },
    remove() {
      parts.length = 0;
      starts.length = 0;
      this.size = 0;
    },
  };
}
