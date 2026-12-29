// The keeper of the recordings (the app's Library.kt): lists them, takes the sound of a recording as it is spoken and
// writes it away in small pieces, renames, deletes. It does no heavy work, so it always answers at once.
import { folder, fileAt, readJson, writeJson, openFile, remove, lockOf, takeLockOf, SHORTEST_BYTES } from '../store.js';
import { wavHead, TAKE_HEAD } from '../engine/take.js';

const SYNC_EVERY = 48000 * 2 * 5; // bytes: what a dead battery may cost at most
const YOUNG_MS = 10 * 60_000; // a folder without sound this young may be an import on its way

async function held() {
  try {
    return new Set((await navigator.locks.query()).held.map(l => l.name));
  } catch {
    return new Set();
  }
}

async function names(dir) {
  const out = [];
  for await (const [name, handle] of dir.entries()) out.push([name, handle]);
  return out;
}

async function highest() {
  const file = await fileAt('highest');
  return file ? parseInt(await file.text(), 10) || 0 : 0;
}

async function setHighest(n) {
  const file = await openFile('highest', { empty: true });
  file.append(new TextEncoder().encode(String(n)));
  file.close();
}

async function describe(id, busy) {
  const at = `rec/${id}`;
  let meta = await readJson(`${at}/meta.json`);
  const take = await fileAt(`${at}/take.wav`);
  const originalInfo = await readJson(`${at}/original.json`);
  const cleanInfo = await readJson(`${at}/clean.json`);
  const original = originalInfo && (await fileAt(`${at}/original.m4a`))?.size === originalInfo.bytes ? originalInfo : null;
  const clean = cleanInfo && (await fileAt(`${at}/clean.${cleanInfo.type}`))?.size === cleanInfo.bytes ? cleanInfo : null;
  const spoken = take && take.size > TAKE_HEAD ? take.size : 0;
  let seconds = original?.seconds ?? clean?.seconds ?? 0;
  if (!seconds && spoken) {
    const head = new DataView(await take.slice(0, TAKE_HEAD).arrayBuffer());
    seconds = (spoken - TAKE_HEAD) / (head.getUint32(24, true) * 2 * Math.max(1, head.getUint16(22, true)));
  }
  return { id, meta: meta ?? { number: 0, began: Number(id) }, take: spoken, original, clean, seconds, busy: busy.has(lockOf(id)), going: busy.has(takeLockOf(id)) };
}

/** The newest first, without the one being spoken. What holds no sound and is not being worked on goes: the leftovers
 *  of a page that was closed. */
async function list() {
  const busy = await held();
  const out = [];
  for (const [name, handle] of await names(await folder('rec'))) {
    if (handle.kind !== 'directory' || !/^\d+$/.test(name)) continue;
    const r = await describe(name, busy);
    if (r.going) continue;
    // an import counts only once it is unpacked to its end: half of one is no recording
    const half = r.meta.imported && !r.meta.unpacked && !r.original && !r.clean;
    const sound = !half && (r.original || r.clean || r.take >= SHORTEST_BYTES || (r.take && r.meta.imported));
    if (sound) out.push(r);
    else if (!r.busy && ((half && r.take) || Date.now() - Number(name) > YOUNG_MS)) await remove(`rec/${name}`).catch(() => {});
  }
  return out.sort((a, b) => Number(b.id) - Number(a.id));
}

/** A place for a new recording, called by the next number; no number is given twice, also after deletions. */
async function place(now, meta) {
  let id = now;
  for (;;) {
    try {
      await (await folder('rec')).getDirectoryHandle(String(id), { create: false });
      id++;
    } catch {
      break;
    }
  }
  await folder(`rec/${id}`);
  await writeJson(`rec/${id}/meta.json`, meta);
  return String(id);
}

async function create({ began, imported }) {
  if (imported) return { id: await place(began, { number: 0, began, name: imported.name, imported: true }) };
  const all = await list();
  const number = Math.max(0, await highest(), ...all.map(r => r.meta.number)) + 1;
  await setHighest(number);
  return { id: await place(began, { number, began }), number };
}

// ---- the recording that is going on

let take = null; // {id, file, unsynced, release}

/** Pieces of 16-bit sound come in through `port` and are written away at once. */
async function record({ rate }, [port]) {
  const made = await create({ began: Date.now() });
  let release;
  const locked = new Promise(resolve => navigator.locks.request(takeLockOf(made.id), () => new Promise(done => {
    release = done;
    resolve();
  })));
  await locked;
  const file = await openFile(`rec/${made.id}/take.wav`, { empty: true });
  file.append(wavHead(rate, 0));
  let end;
  const ended = new Promise(resolve => { end = resolve; });
  take = { id: made.id, file, rate, unsynced: 0, release, port, full: false, ended };
  port.onmessage = ({ data }) => {
    if (!take || take.port !== port) return;
    if (data.end) return end();
    if (take.full) return;
    try {
      take.file.append(new Uint8Array(data.pcm));
      take.unsynced += data.pcm.byteLength;
      if (take.unsynced >= SYNC_EVERY) {
        take.file.flush();
        take.unsynced = 0;
      }
    } catch {
      take.full = true;
      postMessage({ event: 'full' });
    }
  };
  return made;
}

/** The recording is over; it is in the library either way. A tap too many is dropped. */
async function stop() {
  const now = take;
  if (!now) return null;
  // the last pieces are still on their way through the port: the microphone's end says when they are all here
  await Promise.race([now.ended, new Promise(done => setTimeout(done, 1500))]);
  take = null;
  now.port.close();
  const bytes = now.file.size;
  try {
    now.file.write(wavHead(now.rate, bytes - TAKE_HEAD), 0); // so that the file is a proper .wav also on its own
    now.file.flush();
  } catch { /* a full device: its length is the file's own */ }
  now.file.close();
  now.release();
  const stray = bytes < SHORTEST_BYTES;
  if (stray) await remove(`rec/${now.id}`);
  return { id: now.id, stray, full: now.full };
}

async function mark({ id, change }) {
  const meta = await readJson(`rec/${id}/meta.json`) ?? { number: 0, began: Number(id) };
  await writeJson(`rec/${id}/meta.json`, { ...meta, ...change });
}

// A file that a just-ended worker was writing is let go a moment later: tried again until then.
async function removeRecording(id) {
  for (let tries = 0; ; tries++) {
    try {
      return await remove(`rec/${id}`);
    } catch (e) {
      if (tries >= 40) throw e;
      await new Promise(done => setTimeout(done, 100));
    }
  }
}

const jobs = {
  list, create, record, stop, mark,
  remove: ({ id }) => removeRecording(id),
  /** What an unfinished clean-up leaves behind. */
  async tidy({ id }) {
    for (const name of ['shelf', 'clean.aac']) await remove(`rec/${id}/${name}`).catch(() => {});
  },
  clearTemporary: () => remove('tmp').catch(() => {}),
};

let queue = Promise.resolve(); // one after the other: two of them would otherwise meet on one file
onmessage = ({ data, ports }) => {
  const { n, job } = data; // `job` names what is asked for, the rest of `data` says of what
  queue = queue.then(async () => {
    try {
      postMessage({ n, result: await jobs[job](data, ports) });
    } catch (e) {
      postMessage({ n, error: e.name === 'QuotaExceededError' || e.message === 'NO_SPACE' ? 'NO_SPACE' : String(e.message ?? e) });
    }
  });
};
