// ONNX Runtime in a worker: the plain wasm build, one thread (the site has no headers that would allow more).
import * as ort from '../../lib/ort.wasm.min.mjs';
import { openNets } from './nets.js';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('../../lib/', import.meta.url).href;
ort.env.logLevel = 'error';

// `threads` above 1 only where the page is cross-origin isolated (not as the page is served; for measuring).
export async function loadNets(threads = 1) {
  ort.env.wasm.numThreads = threads;
  const model = async name => {
    const response = await fetch(new URL(`../../models/${name}.onnx`, import.meta.url));
    if (!response.ok) throw new Error(`model ${name}: ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  };
  return openNets(ort, await model('enc'), await model('erb_dec'), await model('df_dec'), { intraOpNumThreads: threads });
}
