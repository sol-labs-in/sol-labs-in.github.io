// Files on this device, in the browser's private folder for this site (OPFS), under one folder of our own name. Every
// recording has a folder of its own: rec/<id>/. What the folders hold is the truth; there is no list file.
//   meta.json      number, name, when it began
//   take.wav       the sound as it was spoken (or unpacked from an import), until it is packed
//   original.m4a   the same packed; clean.m4a or clean.wav the cleaned sound
//   original.json, clean.json   written only once the file beside them is whole
// The synchronous handles exist only in workers; everything that writes is in a worker.

export const ROOT = 'sol-recorder';
/** Shorter than this is a tap too many (half a second at 48 kHz, 16 bits). */
export const SHORTEST_BYTES = 48_000;
/** Held while a recording is being worked on, and another while it is being spoken: no other page then takes it for one that
 *  was cut off, and nothing tidies it away. */
export const lockOf = id => `sol-recorder:${id}`;
export const takeLockOf = id => `sol-recorder:take:${id}`;

export async function folder(path, create = true) {
  let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT, { create });
  for (const part of path.split('/').filter(Boolean)) dir = await dir.getDirectoryHandle(part, { create });
  return dir;
}

async function handle(path, create) {
  const parts = path.split('/');
  const name = parts.pop();
  return (await folder(parts.join('/'), create)).getFileHandle(name, { create });
}

/** The file as it is now (a File, which lies on disk); null if there is none. */
export async function fileAt(path) {
  try {
    return await (await handle(path, false)).getFile();
  } catch (e) {
    if (e.name === 'NotFoundError' || e.name === 'TypeMismatchError') return null;
    throw e;
  }
}

export async function readJson(path) {
  try {
    const file = await fileAt(path);
    return file && JSON.parse(await file.text());
  } catch {
    return null;
  }
}

export async function remove(path) {
  const parts = path.split('/');
  const name = parts.pop();
  try {
    await (await folder(parts.join('/'), false)).removeEntry(name, { recursive: true });
  } catch (e) {
    if (e.name !== 'NotFoundError') throw e;
  }
}

// ---- in workers

/** A file a worker writes and reads in place. close() when done. */
export async function openFile(path, { create = true, empty = false } = {}) {
  const access = await (await handle(path, create)).createSyncAccessHandle();
  if (empty) access.truncate(0);
  let size = access.getSize();
  let open = true;
  return {
    get size() { return size; },
    append(bytes) { this.write(bytes, size); },
    write(bytes, at) {
      let done = 0;
      while (done < bytes.length) {
        const n = access.write(bytes.subarray(done), { at: at + done });
        if (!n) throw new Error('NO_SPACE');
        done += n;
      }
      size = Math.max(size, at + bytes.length);
    },
    read(at, count) {
      const out = new Uint8Array(count);
      let done = 0;
      while (done < count) {
        const n = access.read(out.subarray(done), { at: at + done });
        if (!n) break;
        done += n;
      }
      return out.subarray(0, done);
    },
    truncate(n) { access.truncate(n); size = n; },
    flush() { access.flush(); },
    close() {
      if (open) access.close();
      open = false;
    },
    async remove() {
      this.close();
      await remove(path);
    },
  };
}

export async function writeJson(path, value) {
  const file = await openFile(path);
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  file.write(bytes, 0);
  file.truncate(bytes.length);
  file.flush();
  file.close();
}

/** Any Blob as {size, read} for a worker: read at once, where it is asked for. A good piece is fetched at a time: an
 *  hour of sound is 170,000 little frames, and asking the browser for each of them on its own took minutes. */
export function blobFile(blob) {
  const PIECE = 1 << 20;
  const reader = new FileReaderSync();
  const fetch = (at, count) => new Uint8Array(reader.readAsArrayBuffer(blob.slice(at, at + count)));
  let from = 0, held = new Uint8Array(0);
  return {
    size: blob.size,
    read(at, count) {
      if (count >= PIECE) return fetch(at, count);
      if (at < from || at + count > from + held.length) {
        from = at;
        held = fetch(at, PIECE);
      }
      return held.subarray(at - from, at - from + count);
    },
  };
}
