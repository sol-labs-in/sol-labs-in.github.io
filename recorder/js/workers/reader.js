// Reads any stretch of a recording for the player, both sides at 48 kHz, two channels, never the whole file at once.
import { fileAt, readJson, blobFile } from '../store.js';
import { take } from '../engine/take.js';
import { openSound } from '../engine/mp4.js';
import { decodeFrames, AAC } from '../engine/codec.js';
import { resampled } from '../engine/audio.js';

const RATE = 48000;
const PIECE = RATE; // a second at a time

const gcd = (a, b) => b ? gcd(b, a % b) : a;

/** One side as {rate, length, read(from, to) -> interleaved floats of its own rate and channels}. */
function wavSide(file) {
  const t = take(file);
  return {
    rate: t.sampleRate,
    channels: t.channels,
    length: t.samples,
    read: async (from, to) => t.read(from, to - from),
  };
}

function aacSide(file) {
  const sound = openSound(file);
  const skip = Math.round((sound.edits[0]?.from ?? 0) * sound.sampleRate);
  const length = sound.edits.length ? Math.round(sound.edits[0].seconds * sound.sampleRate) : sound.sizes.length * 1024 - skip;
  const settings = { codec: AAC, sampleRate: sound.sampleRate, channels: sound.channels, config: sound.config };
  return {
    rate: sound.sampleRate,
    channels: sound.channels,
    length,
    async read(from, to) {
      // two frames before: a decoder needs the run-up
      const first = Math.max(0, Math.floor((skip + from) / 1024) - 2);
      const last = Math.min(sound.sizes.length, Math.ceil((skip + to) / 1024) + 1);
      const frames = [];
      for (let i = first; i < last; i++) frames.push(file.read(sound.places[i], sound.sizes[i]).slice());
      const decoded = await decodeFrames(settings, frames);
      // counted from the end, so that a decoder that leaves out its own run-up changes nothing
      const start = decoded.data.length / decoded.channels - (last * 1024 - (skip + from));
      const out = new Float32Array((to - from) * sound.channels);
      const have = decoded.data.subarray(Math.max(0, start) * decoded.channels, (start + to - from) * decoded.channels);
      for (let i = 0; i < have.length / decoded.channels; i++) {
        for (let c = 0; c < sound.channels; c++) out[i * sound.channels + c] = have[i * decoded.channels + Math.min(c, decoded.channels - 1)];
      }
      return out;
    },
  };
}

/** [from, from + count) at 48 kHz, two channels. */
async function at48(side, from, count) {
  const out = new Float32Array(count * 2);
  const put = (data, offset, n) => {
    for (let i = 0; i < n; i++) {
      out[2 * i] = data[(offset + i) * side.channels] ?? 0;
      out[2 * i + 1] = data[(offset + i) * side.channels + side.channels - 1] ?? 0;
    }
  };
  if (side.rate === RATE) {
    const to = Math.min(side.length, from + count);
    if (to > from) put(await side.read(from, to), 0, to - from);
    return out;
  }
  // another rate: resample a stretch that begins where both clocks meet, with some sound before it
  const g = gcd(side.rate, RATE);
  const inStep = side.rate / g, outStep = RATE / g;
  const k = Math.max(0, Math.floor(from / outStep) - Math.ceil(64 / inStep));
  const first = k * inStep;
  const last = Math.min(side.length, Math.ceil((from + count) * side.rate / RATE) + 64);
  if (last <= first) return out;
  let given = false;
  const source = resampled({ sampleRate: side.rate, channels: side.channels, expectedFrames: last - first, data: await side.read(first, last), next() {
    if (given) return null;
    given = true;
    return this.data;
  } }, RATE);
  const parts = [];
  for (let block; (block = await source.next());) parts.push(block.slice());
  const all = new Float32Array(parts.reduce((a, p) => a + p.length, 0));
  parts.reduce((at, p) => (all.set(p, at), at + p.length), 0);
  const offset = from - k * outStep;
  put(all, offset, Math.min(count, all.length / side.channels - offset));
  return out;
}

async function open(id) {
  const at = `rec/${id}`;
  const originalInfo = await readJson(`${at}/original.json`);
  const original = originalInfo && await fileAt(`${at}/original.m4a`);
  const before = original ? aacSide(blobFile(original)) : wavSide(blobFile(await fileAt(`${at}/take.wav`)));
  const info = await readJson(`${at}/clean.json`);
  const clean = info && await fileAt(`${at}/clean.${info.type}`);
  const after = clean ? (info.type === 'm4a' ? aacSide : wavSide)(blobFile(clean)) : before;
  const frames = Math.floor(after.length * RATE / after.rate);
  return { before, after, frames, hasClean: !!clean };
}

onmessage = async ({ data, ports: [port] }) => {
  let sides;
  try {
    sides = await open(data.id);
  } catch (e) {
    console.warn('reader', String(e?.stack ?? e));
    return postMessage({ error: 'CANNOT_READ' });
  }
  const { before, after, frames, hasClean } = sides;
  let queue = Promise.resolve(); // the original may be packed under our feet: then it is opened anew
  port.onmessage = ({ data: { need, gen } }) => {
    queue = queue.then(async () => {
      try {
        const count = Math.max(0, Math.min(PIECE, frames - need));
        if (!count) return;
        let b, a;
        try {
          [b, a] = [await at48(sides.before, need, count), await at48(sides.after, need, count)];
        } catch {
          sides = await open(data.id);
          [b, a] = [await at48(sides.before, need, count), await at48(sides.after, need, count)];
        }
        port.postMessage({ gen, from: need, before: b, after: a }, [b.buffer, a.buffer]);
      } catch (e) {
        console.warn('reader', String(e?.stack ?? e));
        postMessage({ error: 'CANNOT_READ' });
      }
    });
  };
  postMessage({ ready: true, frames, hasClean, seconds: frames / RATE, rates: [before.rate, after.rate] });
};
