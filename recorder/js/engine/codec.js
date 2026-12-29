// AAC through the browser's own encoder and decoder (WebCodecs), where it has them. Elsewhere the sound stays .wav.
import { decodePcm } from './mp4.js';

export const AAC = 'mp4a.40.2';
export const BITS_PER_CHANNEL = 128_000;
/** 128 kbit/s a channel as in the app; some systems' encoders stop at 192 kbit/s altogether, so two channels get that. */
export const bitsFor = channels => Math.min(192_000, BITS_PER_CHANNEL * channels);
const FRAME = 1024;
const CLICK_AT = 6000;
const USUAL_PRIMING = 2112;

const encoderConfig = (sampleRate, channels) => ({ codec: AAC, sampleRate, numberOfChannels: channels, bitrate: bitsFor(channels), aac: { format: 'aac' } });

export async function canPack(sampleRate, channels) {
  try {
    if (typeof AudioEncoder === 'undefined' || typeof AudioDecoder === 'undefined') return false;
    return (await AudioEncoder.isConfigSupported(encoderConfig(sampleRate, channels))).supported === true;
  } catch {
    return false;
  }
}

/** Sound into AAC frames: append(block of interleaved floats), then finish(). `frame(bytes)` takes each raw frame. */
function encoder(sampleRate, channels, frame) {
  let config = null, failed = null, fed = 0;
  const enc = new AudioEncoder({
    output(chunk, meta) {
      const d = meta?.decoderConfig?.description;
      if (d) config = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      try {
        frame(bytes);
      } catch (e) {
        failed = e;
      }
    },
    error(e) { failed = e; },
  });
  enc.configure(encoderConfig(sampleRate, channels));
  return {
    async append(block) {
      if (failed) throw failed;
      const frames = block.length / channels;
      const planes = channels === 1 ? block : new Float32Array(block.length);
      if (channels > 1) for (let c = 0; c < channels; c++) for (let i = 0; i < frames; i++) planes[c * frames + i] = block[i * channels + c];
      const data = new AudioData({ format: 'f32-planar', sampleRate, numberOfFrames: frames, numberOfChannels: channels, timestamp: Math.round(fed * 1e6 / sampleRate), data: planes });
      fed += frames;
      enc.encode(data);
      data.close();
      while (enc.encodeQueueSize > 20 && !failed) await new Promise(done => setTimeout(done, 2));
    },
    async finish() {
      await enc.flush();
      if (failed) throw failed;
      enc.close();
      return { config, fed };
    },
    abort() {
      if (enc.state !== 'closed') enc.close();
    },
  };
}

/** Decodes the given raw frames in one go; interleaved floats. */
export async function decodeFrames({ codec, sampleRate, channels, config }, frames) {
  const parts = [];
  let failed = null, rate = sampleRate, count = channels, total = 0;
  const dec = new AudioDecoder({
    output(data) {
      rate = data.sampleRate;
      count = data.numberOfChannels;
      const out = interleaved(data);
      parts.push(out);
      total += out.length;
      data.close();
    },
    error(e) { failed = e; },
  });
  dec.configure({ codec, sampleRate, numberOfChannels: channels, description: config?.length ? config : undefined });
  for (let i = 0; i < frames.length; i++) dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: i * 20000, data: frames[i] }));
  await dec.flush();
  dec.close();
  if (failed) throw failed;
  const data = new Float32Array(total);
  let at = 0;
  for (const p of parts) {
    data.set(p, at);
    at += p.length;
  }
  return { sampleRate: rate, channels: count, data };
}

function interleaved(data) {
  const n = data.numberOfFrames, c = data.numberOfChannels;
  const out = new Float32Array(n * c);
  const plane = new Float32Array(n);
  for (let k = 0; k < c; k++) {
    data.copyTo(plane, { planeIndex: k, format: 'f32-planar' });
    if (c === 1) return plane;
    for (let i = 0; i < n; i++) out[i * c + k] = plane[i];
  }
  return out;
}

const primings = new Map();

/** The run-up of this browser's encoder in samples, measured: a click goes in, and where it comes out tells it. */
export async function priming(sampleRate, channels) {
  const key = `${sampleRate} ${channels}`;
  if (primings.has(key)) return primings.get(key);
  const click = new Float32Array(16384);
  for (let i = 0; i < 48; i++) click[CLICK_AT + i] = (i % 6 < 3 ? 0.7 : -0.7) * (1 - i / 48);
  const block = new Float32Array(click.length * channels);
  for (let i = 0; i < click.length; i++) for (let c = 0; c < channels; c++) block[i * channels + c] = click[i];
  const frames = [];
  const enc = encoder(sampleRate, channels, b => frames.push(b));
  await enc.append(block);
  const { config } = await enc.finish();
  const heard = await decodeFrames({ codec: AAC, sampleRate, channels, config }, frames);
  let best = 0, most = 0;
  for (let shift = 0; shift <= Math.min(5000, heard.data.length / heard.channels - CLICK_AT - 48); shift++) {
    let sum = 0;
    for (let i = 0; i < 48; i++) sum += click[CLICK_AT + i] * heard.data[(CLICK_AT + shift + i) * heard.channels];
    if (sum > most) {
      most = sum;
      best = shift;
    }
  }
  const found = most > 1 ? best : USUAL_PRIMING;
  primings.set(key, found);
  return found;
}

/**
 * Writes sound as AAC into `raw` (a file of a worker) while it is being made; finish() gives the track for the .m4a.
 */
export async function aacWriter(raw, sampleRate, channels) {
  const early = await priming(sampleRate, channels);
  const sizes = [];
  const enc = encoder(sampleRate, channels, bytes => {
    raw.append(bytes);
    sizes.push(bytes.length);
  });
  let samples = 0;
  // the encoder's run-up pushes the end out: silence after the last sound, so that all of it comes out
  return {
    async append(block) {
      samples += block.length / channels;
      await enc.append(block);
    },
    async finish() {
      await enc.append(new Float32Array((early + FRAME) * channels));
      const { config } = await enc.finish();
      if (sizes.length * FRAME - early < samples) throw new Error('CANNOT_READ'); // shorter than what went in: never for all of it
      return { sampleRate, channels, config, sizes, data: raw, priming: early, samples, startMs: 0, bitRate: bitsFor(channels) };
    },
    abort: () => enc.abort(),
  };
}

/** The codec's name for the browser, or null if this is nothing it could know. */
export function codecName(sound) {
  if (sound.codec === 'mp4a') {
    if (sound.objectType === 0x40) return `mp4a.40.${(sound.config[0] >> 3) || 2}`;
    if (sound.objectType === 0x66 || sound.objectType === 0x67 || sound.objectType === 0x68) return 'mp4a.40.2';
    if (sound.objectType === 0x69 || sound.objectType === 0x6b) return 'mp3';
    return null;
  }
  return { '.mp3': 'mp3', Opus: 'opus', 'ac-3': 'ac-3', 'ec-3': 'ec-3' }[sound.codec] ?? null;
}

/**
 * The sound of an MP4/MOV file (see mp4.openSound) as blocks, decoded as they are asked for. Null if this browser
 * cannot decode it.
 */
export async function trackSource(file, sound) {
  const count = sound.sizes.length;
  let at = 0;
  if (sound.pcm) {
    const channels = sound.channels;
    return {
      sampleRate: sound.sampleRate,
      channels,
      expectedFrames: Math.round(sound.mediaSeconds * sound.sampleRate),
      next() {
        if (at >= count) return null;
        const out = decodePcm(sound.pcm, file.read(sound.places[at], sound.sizes[at]));
        at++;
        return out;
      },
      close() {},
    };
  }
  const codec = codecName(sound);
  if (!codec || typeof AudioDecoder === 'undefined') return null;
  const description = codec.startsWith('mp4a') && sound.config.length ? sound.config : undefined;
  const settings = { codec, sampleRate: sound.sampleRate, numberOfChannels: sound.channels || 1, description };
  try {
    if (!(await AudioDecoder.isConfigSupported(settings)).supported) return null;
  } catch {
    return null;
  }
  const ready = [];
  let failed = null, wake = () => {}, ended = false, first = null;
  const dec = new AudioDecoder({
    output(data) {
      first ??= { rate: data.sampleRate, channels: data.numberOfChannels };
      ready.push(interleaved(data));
      data.close();
      wake();
    },
    error(e) {
      failed = e;
      wake();
    },
  });
  dec.addEventListener('dequeue', () => wake());
  dec.configure(settings);

  async function pull() {
    for (;;) {
      if (failed) throw new Error('CANNOT_READ');
      if (ready.length) return ready.shift();
      if (ended) return null;
      if (at < count) {
        if (dec.decodeQueueSize < 32) {
          dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: at * 20000, data: file.read(sound.places[at], sound.sizes[at]) }));
          at++;
          continue;
        }
        await new Promise(done => { wake = done; setTimeout(done, 20); });
      } else {
        await dec.flush().catch(e => { failed = e; });
        ended = true;
      }
    }
  }
  const head = await pull(); // its true rate and channels show only when something has come out
  if (!head) return null;
  let kept = head;
  return {
    sampleRate: first.rate,
    channels: first.channels,
    expectedFrames: Math.round(sound.mediaSeconds * first.rate),
    async next() {
      if (kept) {
        const out = kept;
        kept = null;
        return out;
      }
      return pull();
    },
    close() {
      if (dec.state !== 'closed') dec.close();
    },
  };
}
