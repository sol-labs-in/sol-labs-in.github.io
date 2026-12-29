// Keeps the whole page on the device, so that it opens and works without a network. Only this folder's own files, in a
// cache of its own name: other pages of the same address are never touched. VERSION and FILES come from tools/stamp.mjs.
const VERSION = 'f9bc64b8b8b1';
const FILES = [
  'app.css',
  'icons/apple-touch-icon.png',
  'icons/favicon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'index.html',
  'js/config.js',
  'js/engine/audio.js',
  'js/engine/chain.js',
  'js/engine/codec.js',
  'js/engine/dfn.js',
  'js/engine/fourier.js',
  'js/engine/loudness.js',
  'js/engine/mp4.js',
  'js/engine/nets.js',
  'js/engine/runtime.js',
  'js/engine/shelf.js',
  'js/engine/take.js',
  'js/engine/tuning.js',
  'js/engine/wavread.js',
  'js/page/icons.js',
  'js/page/ink.js',
  'js/page/main.js',
  'js/page/mic-worklet.js',
  'js/page/mic.js',
  'js/page/numbers.js',
  'js/page/pages.js',
  'js/page/play-worklet.js',
  'js/page/player.js',
  'js/page/pwa.js',
  'js/page/rpc.js',
  'js/page/said.js',
  'js/page/screen.js',
  'js/page/words.js',
  'js/qr.js',
  'js/screen/clocks.js',
  'js/screen/layout.js',
  'js/screen/shapes.js',
  'js/screen/sign.js',
  'js/store.js',
  'js/workers/files.js',
  'js/workers/reader.js',
  'js/workers/workshop.js',
  'lib/Inter.ttf',
  'lib/ort-wasm-simd-threaded.mjs',
  'lib/ort-wasm-simd-threaded.wasm',
  'lib/ort.wasm.min.mjs',
  'licences/deepfilternet.txt',
  'licences/inter.txt',
  'licences/onnxruntime.txt',
  'licences/tabler.txt',
  'manifest.webmanifest',
  'models/df_dec.onnx',
  'models/enc.onnx',
  'models/erb_dec.onnx',
];

const HERE = new URL('./', self.location.href);
const MINE = `sol-recorder ${HERE.pathname} `;
const NAME = MINE + VERSION;

self.addEventListener('install', event => {
  // All or nothing, and fresh from the network. The new version then waits: a recording is never cut.
  event.waitUntil(caches.open(NAME).then(cache => cache.addAll(FILES.map(f => new Request(new URL(f, HERE), { cache: 'reload' })))));
});

// A waiting version takes over at once only when every open page of ours says that nothing is under way in it: the old
// version's files go with the change, and a page at work may still need one. A page that doesn't answer counts as at
// work; with no page open the browser lets the new version in by itself.
self.addEventListener('message', event => {
  if (event.data?.recorder === 'version') event.ports[0]?.postMessage(VERSION);
  if (event.data?.recorder === 'take over') event.waitUntil(allIdle().then(yes => { if (yes) self.skipWaiting(); }));
});

async function allIdle() {
  const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const ours = open.filter(client => [HERE.pathname, `${HERE.pathname}index.html`].includes(new URL(client.url).pathname));
  return (await Promise.all(ours.map(idle))).every(Boolean);
}

function idle(client) {
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = e => resolve(e.data === true);
    setTimeout(() => resolve(false), 1000);
    client.postMessage({ recorder: 'idle?' }, [port2]);
  });
}

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(names.filter(n => n.startsWith(MINE) && n !== NAME).map(n => caches.delete(n)))));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== HERE.origin || !url.pathname.startsWith(HERE.pathname)) return;
  const wanted = request.mode === 'navigate' ? new URL('index.html', HERE) : url.origin + url.pathname;
  event.respondWith(caches.open(NAME).then(cache => cache.match(wanted)).then(kept => kept ?? fetch(request)));
});
