// The heavy work, one job at a time (the app's Workshop.kt and CleanUp.kt): cleaning a recording, packing its original,
// unpacking an import, putting the clean sound into a video. The page ends this worker to cancel a job, and between
// jobs to give its memory back.
import { loadNets } from '../engine/runtime.js';
import { cleanUp } from '../engine/chain.js';
import { shelf } from '../engine/shelf.js';
import { take, takeSource, wavHead, pcm16, TAKE_HEAD } from '../engine/take.js';
import { resampled, oneVoice, stereo, SidesDiffer } from '../engine/audio.js';
import { writeM4a, openSound, openMovie, onTimeline } from '../engine/mp4.js';
import { canPack, aacWriter, trackSource, decodeFrames, bitsFor, AAC } from '../engine/codec.js';
import { wavFile } from '../engine/wavread.js';
import { openFile, fileAt, readJson, writeJson, blobFile, folder, remove, lockOf } from '../store.js';

const PACKED_DIFFERS_DB = 1.5;
let nets = null;

const code = e => e?.name === 'QuotaExceededError' || e?.message === 'NO_SPACE' ? 'NO_SPACE'
  : e instanceof RangeError || /memory/i.test(e?.message ?? '') ? 'NO_MEMORY'
  : ['NO_SOUND', 'CANNOT_READ', 'NO_VIDEO', 'TOO_BIG'].includes(e?.message) ? e.message : 'STOPPED';

const takeOf = async at => {
  const file = await fileAt(`${at}/take.wav`);
  return file && file.size > TAKE_HEAD ? blobFile(file) : null;
};

/** Sound into `name`.m4a where the browser can pack it, else into `name`.wav. */
async function soundWriter(at, name, rate, channels) {
  if (await canPack(rate, channels)) {
    const raw = await openFile(`${at}/${name}.aac`, { empty: true });
    const writer = await aacWriter(raw, rate, channels);
    return {
      append: block => writer.append(block),
      async finish() {
        const track = await writer.finish();
        raw.flush();
        const out = await openFile(`${at}/${name}.m4a`, { empty: true });
        writeM4a(track, bytes => out.append(bytes));
        out.flush();
        const bytes = out.size;
        out.close();
        await raw.remove();
        return { type: 'm4a', bytes, seconds: track.samples / rate, rate, channels };
      },
      async abort() {
        writer.abort();
        await raw.remove();
        await remove(`${at}/${name}.m4a`);
      },
    };
  }
  const out = await openFile(`${at}/${name}.wav`, { empty: true });
  let frames = 0;
  out.append(wavHead(rate, 0, channels));
  return {
    append(block) {
      out.append(pcm16(block));
      frames += block.length / channels;
    },
    finish() {
      out.write(wavHead(rate, out.size - TAKE_HEAD, channels), 0);
      out.flush();
      const bytes = out.size;
      out.close();
      return { type: 'wav', bytes, seconds: frames / rate, rate, channels };
    },
    abort: () => out.remove(),
  };
}

async function clean({ id }, say) {
  const at = `rec/${id}`;
  const input = await takeOf(at);
  if (!input) throw new Error('CANNOT_READ');
  const size = input.size;
  await remove(`${at}/clean.json`);
  nets ??= await loadNets();
  let waiting = null, writer = null, info = null;
  try {
    const done = await cleanUp({
      open: () => takeSource(input),
      nets,
      progress: p => say({ progress: p }),
      async shelf() {
        waiting = await openFile(`${at}/shelf`, { empty: true });
        return shelf(waiting);
      },
      sink: () => ({
        async begin(rate, channels) { writer = await soundWriter(at, 'clean', rate, channels); },
        append: block => writer.append(block),
        async finish() { info = await writer.finish(); },
        async abort() { await writer?.abort(); },
      }),
    });
    // Whatever might go wrong on the way: a clean sound that is shorter than the original never passes for finished.
    const whole = take(input).samples / take(input).sampleRate;
    if (input.size !== size || Math.abs(info.seconds - whole) > 0.1) throw new Error('CANNOT_READ');
    info.voice = done.loudness?.voice ?? false;
    await writeJson(`${at}/clean.json`, info);
    return info;
  } finally {
    await remove(`${at}/shelf`).catch(() => {});
  }
}

// ---- the original, from .wav to .m4a

/** All that is quieter than a silent room counts as silence: there, packing may well leave nothing. */
const level = sound => {
  let sum = 0;
  for (let i = 0; i < sound.length; i++) sum += sound[i] * sound[i];
  return Math.max(-60, 10 * Math.log10(sum / Math.max(1, sound.length) + 1e-12));
};

/** Is the .m4a good? Its length must be right, and seconds at the beginning, the end and between as loud as the .wav. */
async function alike(file, wav) {
  const sound = openSound(file);
  if (!sound || sound.sampleRate !== wav.sampleRate || sound.edits.length !== 1) return false;
  const skip = Math.round(sound.edits[0].from * wav.sampleRate);
  const heard = Math.round(sound.edits[0].seconds * wav.sampleRate);
  if (Math.abs(heard - wav.samples) > wav.sampleRate / 500 || sound.sizes.length * 1024 < skip + wav.samples) return false;
  const second = Math.min(wav.sampleRate, wav.samples);
  const places = new Set([0, wav.samples - second]);
  for (let s = wav.sampleRate * 30; s < wav.samples - second; s += wav.sampleRate * 30) places.add(s);
  const settings = { codec: AAC, sampleRate: sound.sampleRate, channels: sound.channels, config: sound.config };
  for (const from of places) {
    const first = Math.max(0, Math.floor((skip + from) / 1024) - 2);
    const last = Math.min(sound.sizes.length, Math.ceil((skip + from + second) / 1024) + 1);
    const frames = [];
    for (let i = first; i < last; i++) frames.push(file.read(sound.places[i], sound.sizes[i]).slice());
    const decoded = await decodeFrames(settings, frames);
    const start = (skip + from - first * 1024) * decoded.channels;
    const there = decoded.data.subarray(start, start + second * decoded.channels);
    const apart = level(wav.read(from, second)) - level(there);
    if (there.length < second * decoded.channels || Math.abs(apart) >= PACKED_DIFFERS_DB) {
      console.warn(`packing: at ${(from / wav.sampleRate).toFixed(0)} s the .m4a is ${apart.toFixed(2)} dB from the .wav`);
      return false;
    }
  }
  return true;
}

async function pack({ id }) {
  const at = `rec/${id}`;
  const input = await takeOf(at);
  if (!input || !await readJson(`${at}/clean.json`)) return { packed: false };
  const wav = take(input);
  const rate = [44100, 48000].includes(wav.sampleRate) ? wav.sampleRate : 48000;
  if (!await canPack(rate, wav.channels)) return { packed: false };
  const writer = await soundWriter(at, 'original', rate, wav.channels);
  let info;
  try {
    const source = resampled(takeSource(input), rate);
    for (let block; (block = await source.next());) await writer.append(block);
    info = await writer.finish();
  } catch (e) {
    await writer.abort();
    throw e;
  }
  const packed = blobFile(await fileAt(`${at}/original.m4a`));
  if (info.type !== 'm4a' || (rate === wav.sampleRate && !await alike(packed, wav))) {
    await remove(`${at}/original.m4a`);
    return { packed: false };
  }
  await writeJson(`${at}/original.json`, info);
  await remove(`${at}/take.wav`);
  return { packed: true, ...info };
}

// ---- imports

/** A source of the picked file's sound, on the film's own timeline; null if only the page itself can decode it. */
async function sourceOf(data) {
  if (data.planes) { // decoded by the page
    const { planes, rate } = data;
    let at = 0;
    return {
      sampleRate: rate,
      channels: planes.length,
      expectedFrames: planes[0].length,
      next() {
        if (at >= planes[0].length) return null;
        const n = Math.min(rate >> 1, planes[0].length - at);
        const out = new Float32Array(n * planes.length);
        for (let c = 0; c < planes.length; c++) for (let i = 0; i < n; i++) out[i * planes.length + c] = planes[c][at + i];
        at += n;
        return out;
      },
      close() {},
    };
  }
  const file = blobFile(data.blob);
  const wav = wavFile(file);
  if (wav) return wav;
  const sound = openSound(file);
  if (!sound) {
    if (openMovie(file)?.sounds === 0) throw new Error('NO_SOUND');
    return null;
  }
  const source = await trackSource(file, sound);
  return source && onTimeline(source, sound.edits);
}

async function unpack({ id, blob, planes, rate }, say) {
  const at = `rec/${id}`;
  const data = { blob, planes, rate };
  const out = await openFile(`${at}/take.wav`, { empty: true });
  let done = false;
  try {
    const write = async (sound, channels) => {
      out.truncate(0);
      out.append(wavHead(sound.sampleRate, 0, channels));
      let frames = 0;
      for (let block; (block = await sound.next());) {
        out.append(pcm16(block));
        frames += block.length / channels;
        if (sound.expectedFrames) say({ progress: Math.min(0.99, frames / sound.expectedFrames) });
      }
      if (!frames) throw new Error('NO_SOUND');
      out.write(wavHead(sound.sampleRate, out.size - TAKE_HEAD, channels), 0);
      out.flush();
      return { seconds: frames / sound.sampleRate, channels };
    };
    let source = await sourceOf(data);
    if (!source) return { needsPage: true };
    // said once it is whole, while the recording is still held
    const whole = async () => {
      const meta = await readJson(`${at}/meta.json`);
      await writeJson(`${at}/meta.json`, { ...meta, unpacked: true });
    };
    try {
      const one = await write(oneVoice(source), 1);
      await whole();
      done = true;
      return one;
    } catch (e) {
      if (!(e instanceof SidesDiffer)) throw e;
      source.close();
      source = await sourceOf(data);
      const two = await write(stereo(source), Math.min(2, source.channels));
      await whole();
      done = true;
      return two;
    } finally {
      source.close();
    }
  } catch (e) {
    if (['NO_SOUND', 'NO_SPACE'].includes(e.message) || e.name === 'QuotaExceededError') throw e;
    throw new Error(e instanceof RangeError ? 'NO_MEMORY' : 'CANNOT_READ');
  } finally {
    if (done) out.close();
    else await out.remove();
  }
}

// ---- video

/** Can the picture of this file be taken over bit for bit? */
function probe({ blob }) {
  return { movie: openMovie(blobFile(blob)) !== null };
}

/** The clean sound as it lies in our own .m4a, to be put beside a picture. */
function trackOf(file) {
  const sound = openSound(file);
  const begins = sound.places[0];
  const size = sound.sizes.reduce((a, b) => a + b, 0);
  const edit = sound.edits[0];
  return {
    sampleRate: sound.sampleRate, channels: sound.channels, config: sound.config, sizes: sound.sizes,
    data: { size, read: (at, count) => file.read(begins + at, count) },
    priming: Math.round((edit.from ?? 0) * sound.sampleRate), samples: Math.round(edit.seconds * sound.sampleRate), startMs: 0, bitRate: bitsFor(sound.channels),
  };
}

async function video({ id, blob }, say) {
  const clean = await fileAt(`rec/${id}/clean.m4a`);
  const movie = clean && openMovie(blobFile(blob));
  if (!movie) throw new Error('NO_VIDEO');
  await folder('tmp');
  const out = await openFile('tmp/video.mp4', { empty: true });
  try {
    let told = 0;
    movie.write(trackOf(blobFile(clean)), bytes => out.append(bytes), p => {
      if (p - told >= 0.02) {
        told = p;
        say({ progress: p });
      }
    });
    out.flush();
  } catch (e) {
    await out.remove();
    throw e.message === 'NO_SPACE' || e.name === 'QuotaExceededError' ? e : new Error('CANNOT_READ');
  }
  out.close();
  return { path: 'tmp/video.mp4' };
}

const jobs = { clean, pack, unpack, probe, video };

let queue = Promise.resolve();
onmessage = ({ data }) => {
  const { n, job } = data;
  const say = message => postMessage({ n, ...message });
  queue = queue.then(() => navigator.locks.request(data.id ? lockOf(data.id) : 'sol-recorder:work', async () => {
    try {
      say({ result: await jobs[job](data, say) });
    } catch (e) {
      console.warn(job, String(e?.stack ?? e));
      say({ error: code(e) });
    }
  }));
};
