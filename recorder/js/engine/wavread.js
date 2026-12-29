// Any ordinary .wav file as blocks: 8 to 32 bits, whole numbers or floating point. Null if it is none.
import { decodePcm } from './mp4.js';

export function wavFile(file) {
  if (file.size < 44) return null;
  const text = (b, at) => String.fromCharCode(...b.subarray(at, at + 4));
  const start = file.read(0, 12);
  if (text(start, 0) !== 'RIFF' || text(start, 8) !== 'WAVE') return null;
  let at = 12, fmt = null;
  while (at + 8 <= file.size) {
    const head = file.read(at, 8).slice();
    const n = new DataView(head.buffer).getUint32(4, true);
    const name = text(head, 0);
    if (name === 'fmt ') {
      const b = file.read(at + 8, Math.min(n, 40)).slice();
      const v = new DataView(b.buffer);
      let format = v.getUint16(0, true);
      if (format === 0xfffe && b.length >= 26) format = v.getUint16(24, true);
      fmt = { format, channels: v.getUint16(2, true), rate: v.getUint32(4, true), bits: v.getUint16(14, true) };
    }
    if (name === 'data') {
      if (!fmt || ![1, 3].includes(fmt.format) || ![8, 16, 24, 32, 64].includes(fmt.bits) || !fmt.channels || fmt.rate < 8000 || fmt.rate > 192000) return null;
      const width = (fmt.bits >> 3) * fmt.channels;
      const from = at + 8;
      const frames = Math.floor(Math.min(n || file.size, file.size - from) / width);
      const pcm = { bits: fmt.bits, float: fmt.format === 3, bigEndian: false, signed: fmt.bits !== 8 };
      let done = 0;
      return {
        sampleRate: fmt.rate,
        channels: fmt.channels,
        expectedFrames: frames,
        next() {
          if (done >= frames) return null;
          const count = Math.min(fmt.rate >> 1, frames - done);
          const out = decodePcm(pcm, file.read(from + done * width, count * width).slice());
          done += count;
          return out;
        },
        close() {},
      };
    }
    at += 8 + n + (n & 1);
  }
  return null;
}
