// A recording as a .wav file of 16 bits (port of Take, TakeSource and wavHead in the app's Recording.kt). Only its
// rate and channels come from the head; its length is what is really there, so that a recording that was cut short by
// a crash is still whole up to that moment.

export const TAKE_HEAD = 44;

export function wavHead(sampleRate, dataBytes, channels = 1) {
  const head = new Uint8Array(TAKE_HEAD);
  const view = new DataView(head.buffer);
  const text = (at, s) => { for (let i = 0; i < s.length; i++) head[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF');
  view.setUint32(4, dataBytes + TAKE_HEAD - 8, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, dataBytes, true);
  return head;
}

// `file` has size and read(at, count) -> Uint8Array.
export function take(file) {
  if (file.size < TAKE_HEAD + 2) throw new Error('NO_SOUND');
  const head = file.read(0, TAKE_HEAD).slice();
  const view = new DataView(head.buffer);
  const channels = Math.max(1, view.getUint16(22, true));
  const sampleRate = view.getUint32(24, true);
  if (sampleRate < 8000 || sampleRate > 192000) throw new Error('CANNOT_READ');
  const samples = Math.floor((file.size - TAKE_HEAD) / (2 * channels));
  return {
    sampleRate,
    channels,
    samples,
    // `count` samples of every channel, interleaved
    read(from, count) {
      const bytes = file.read(TAKE_HEAD + from * 2 * channels, count * 2 * channels).slice();
      const shorts = new Int16Array(bytes.buffer);
      const out = new Float32Array(count * channels);
      for (let i = 0; i < out.length; i++) out[i] = shorts[i] / 32768;
      return out;
    },
  };
}

// The recording's sound from sample `first` on, half a second at a time.
export function takeSource(file, first = 0) {
  const t = take(file);
  let at = Math.min(first, t.samples);
  return {
    sampleRate: t.sampleRate,
    channels: t.channels,
    expectedFrames: t.samples,
    next() {
      if (at >= t.samples) return null;
      const n = Math.min(t.sampleRate >> 1, t.samples - at);
      const out = t.read(at, n);
      at += n;
      return out;
    },
    close() {},
  };
}

// Samples -1..1 as the bytes of 16 bits.
export function pcm16(block) {
  const out = new Int16Array(block.length);
  for (let i = 0; i < block.length; i++) out[i] = Math.min(32767, Math.max(-32768, Math.floor(Math.fround(block[i] * 32768) + 0.5)));
  return new Uint8Array(out.buffer);
}
