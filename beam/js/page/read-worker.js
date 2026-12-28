// One reader: takes a camera picture, asks the brain where and how to look, reads, hands the finds to the brain, and
// says it is free. Pictures are dropped before they get here when all readers are busy: never a queue.
import { readBarcodes, prepareZXingModule } from '../../lib/zxing/reader/index.js';
import { see, brightness, lumaOf, halved, WITH_BRIGHTNESS } from '../see.js';
import { readWays } from '../ladder.js';
import { Tuning } from '../tuning.js';

const wasm = new URL('../../lib/zxing_reader.wasm', import.meta.url).href;
const ready = prepareZXingModule({ overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasm : prefix + path) }, fireImmediately: true });

let brain = null;
let answer = null;
let canvas = null, pen = null;
let noFrames = false; // this browser's camera frames can't be copied out
let path = ''; // how the last picture's brightness was had (for the numbers)

const ask = message => new Promise(resolve => {
  answer = resolve;
  brain.postMessage(message);
});

/** The brightness of one rectangle of the picture. */
async function plane(picture, box) {
  if (WITH_BRIGHTNESS.has(picture.format)) {
    path = `brightness planes (${picture.format} ${picture.visibleRect.width} x ${picture.visibleRect.height})`;
    try {
      return await lumaOf(picture, box);
    } catch (e) {
      noFrames = true;
      throw e;
    }
  }
  const w = box.right - box.left, h = box.bottom - box.top;
  path = 'drawn pictures';
  if (picture.data) { // already brightness, or RGBA from a browser without OffscreenCanvas
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const from = ((box.top + y) * picture.width + box.left) * 4;
      brightness(picture.data.subarray(from, from + w * 4), w, 1, out.subarray(y * w, (y + 1) * w));
    }
    return out;
  }
  if (!canvas || canvas.width !== w || canvas.height !== h) {
    canvas = new OffscreenCanvas(w, h);
    pen = canvas.getContext('2d', { willReadFrequently: true });
  }
  pen.drawImage(picture, box.left, box.top, w, h, 0, 0, w, h);
  return brightness(pen.getImageData(0, 0, w, h).data, w, h);
}

async function work(picture, width, height, sitting) {
  const plan = await ask({ type: 'plan', width, height, sitting });
  if (!plan) return;
  const from = performance.now();
  const box = plan.look;
  let part = await plane(picture, box);
  let w = box.right - box.left, h = box.bottom - box.top, scale = 1;
  if (plan.half) {
    part = halved(part, w, h);
    w >>= 1;
    h >>= 1;
    scale = 2;
    path += ', read halved';
  }
  const read = await readWays(plan.ladder, Tuning.METHODS.length, way => see(readBarcodes, part, w, h, box.left, box.top, Tuning.METHODS[way], scale));
  const again = await ask({ type: 'read', read, sitting, ms: performance.now() - from });
  if (again) {
    const whole = { left: 0, top: 0, right: width, bottom: height };
    const finds = await see(readBarcodes, await plane(picture, whole), width, height, 0, 0, { ...Tuning.METHODS[0], broken: true });
    brain.postMessage({ type: 'broken', finds, width, height, sitting });
  }
}

onmessage = async ({ data: m }) => {
  if (m.type === 'port') {
    brain = m.port;
    brain.onmessage = e => answer?.(e.data.value);
    try {
      await ready;
      postMessage({ type: 'free' });
    } catch (e) {
      postMessage({ type: 'failed', why: String(e) });
    }
    return;
  }
  try {
    await work(m.picture, m.width, m.height, m.sitting);
    postMessage({ type: 'free', path });
  } catch (e) { // one bad picture must not end the reader
    postMessage({ type: 'free', why: String(e), noFrames });
  } finally {
    m.picture.close?.();
  }
};
