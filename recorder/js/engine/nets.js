// The ONNX Runtime side of the cleaning, port of the app's OrtStudio.kt. `ort` is handed in, so that the same code
// runs in the browser's worker and in the tests.
import { DEEP_BINS, ERB_BANDS } from './dfn.js';

const CELL = 256;
const WIDTH = 64;

// The three networks of DeepFilterNet 3, shared by all channels.
export async function openNets(ort, encoder, gainModel, filterModel, extra = {}) {
  const options = {
    executionProviders: ['wasm'], graphOptimizationLevel: 'all', intraOpNumThreads: 1, interOpNumThreads: 1,
    enableCpuMemArena: false, enableMemPattern: false, ...extra,
  };
  const enc = await ort.InferenceSession.create(encoder, options);
  const erbNet = await ort.InferenceSession.create(gainModel, options);
  const dfNet = await ort.InferenceSession.create(filterModel, options);
  return {
    channel: () => channel(ort, enc, erbNet, dfNet),
    async close() { await enc.release(); await erbNet.release(); await dfNet.release(); },
  };
}

// The last `keep` frames of `before` followed by `now`; both are parts x frames x width.
function last(before, now, parts, frames, width, keep) {
  const out = new Float32Array(parts * keep * width);
  for (let p = 0; p < parts; p++) for (let k = 0; k < keep; k++) {
    const at = (p * keep + k) * width;
    const k2 = frames - keep + k;
    if (k2 >= 0) out.set(now.subarray((p * frames + k2) * width, (p * frames + k2 + 1) * width), at);
    else out.set(before.subarray((p * keep + keep + k2) * width, (p * keep + keep + k2 + 1) * width), at);
  }
  return out;
}

// The networks for one channel, which remember where they stopped; they start from silence.
function channel(ort, enc, erbNet, dfNet) {
  const cells = Array.from({ length: 5 }, () => new Float32Array(CELL)); // encoder; gains, two; filters, two
  let erbBefore = new Float32Array(2 * ERB_BANDS);
  let specBefore = new Float32Array(2 * 2 * DEEP_BINS);
  let deepBefore = new Float32Array(WIDTH * 4 * DEEP_BINS);
  const tensor = (data, size, ...shape) => new ort.Tensor('float32', data.length === size ? data : data.subarray(0, size), shape);
  const cell = i => tensor(cells[i], CELL, 1, 1, CELL);

  return {
    async encode(erb, spec, frames) {
      const out = await enc.run({
        feat_erb: tensor(erb, frames * ERB_BANDS, 1, 1, frames, ERB_BANDS),
        feat_spec: tensor(spec, 2 * frames * DEEP_BINS, 1, 2, frames, DEEP_BINS),
        feat_erb_before: tensor(erbBefore, erbBefore.length, 1, 1, 2, ERB_BANDS),
        feat_spec_before: tensor(specBefore, specBefore.length, 1, 2, 2, DEEP_BINS),
        h0: cell(0),
      });
      cells[0] = out.h0_next.data.slice();
      erbBefore = last(erbBefore, erb, 1, frames, ERB_BANDS, 2);
      specBefore = last(specBefore, spec, 2, frames, DEEP_BINS, 2);

      // The chosen frames of an output; the output itself if all are chosen. Time is the last axis but one.
      const pick = (name, chosen) => {
        const from = out[name];
        if (chosen.length === frames) return from;
        const shape = from.dims;
        const axis = shape.length - 2;
        const width = shape[shape.length - 1];
        const parts = axis === 2 ? shape[1] : 1;
        const all = from.data;
        const some = new Float32Array(parts * chosen.length * width);
        let at = 0;
        for (let p = 0; p < parts; p++) for (const k of chosen) {
          some.set(all.subarray((p * frames + k) * width, (p * frames + k + 1) * width), at);
          at += width;
        }
        const picked = shape.slice();
        picked[axis] = chosen.length;
        return new ort.Tensor('float32', some, picked);
      };

      return {
        clean: out.lsnr.data.slice(), // how clean each frame is, dB
        async gains(chosen) {
          const inputs = {};
          for (const name of ['emb', 'e3', 'e2', 'e1', 'e0']) inputs[name] = pick(name, chosen);
          inputs.h0 = cell(1);
          inputs.h1 = cell(2);
          const r = await erbNet.run(inputs);
          cells[1] = r.h0_next.data.slice();
          cells[2] = r.h1_next.data.slice();
          return r.m.data.slice();
        },
        async filters(chosen) {
          const c0 = pick('c0', chosen);
          const inputs = {
            emb: pick('emb', chosen),
            c0,
            c0_before: tensor(deepBefore, deepBefore.length, 1, WIDTH, 4, DEEP_BINS),
            h0: cell(3),
            h1: cell(4),
          };
          const c0Data = c0.data.slice();
          const r = await dfNet.run(inputs);
          cells[3] = r.h0_next.data.slice();
          cells[4] = r.h1_next.data.slice();
          deepBefore = last(deepBefore, c0Data, WIDTH, chosen.length, DEEP_BINS, 4);
          return r.coefs.data.slice();
        },
        close() {},
      };
    },
    close() {},
  };
}
