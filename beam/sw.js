// Keeps the whole page on the device, so that it opens and works without a network. Only this folder's own files, in a
// cache of its own name: other pages of the same address are never touched. VERSION and FILES come from tools/stamp.mjs.
const VERSION = '39025073bc0f';
const FILES = [
  'app.css',
  'icons/apple-touch-icon.png',
  'icons/favicon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'index.html',
  'js/blip.js',
  'js/card.js',
  'js/catcher.js',
  'js/chirp.js',
  'js/config.js',
  'js/dice.js',
  'js/flow.js',
  'js/gaze.js',
  'js/ladder.js',
  'js/looked.js',
  'js/meter.js',
  'js/names.js',
  'js/page/audio.js',
  'js/page/brain-worker.js',
  'js/page/camera.js',
  'js/page/codes.js',
  'js/page/device.js',
  'js/page/ear-worklet.js',
  'js/page/icons.js',
  'js/page/ink.js',
  'js/page/main.js',
  'js/page/numbers.js',
  'js/page/pages.js',
  'js/page/pwa.js',
  'js/page/read-worker.js',
  'js/page/receiving.js',
  'js/page/screen.js',
  'js/page/sending.js',
  'js/page/show-worker.js',
  'js/page/words.js',
  'js/plan.js',
  'js/qr.js',
  'js/receiver.js',
  'js/says.js',
  'js/screen/dots.js',
  'js/screen/flows.js',
  'js/screen/glow.js',
  'js/screen/layout.js',
  'js/screen/say.js',
  'js/screen/signal.js',
  'js/see.js',
  'js/sender.js',
  'js/show.js',
  'js/talk.js',
  'js/tuning.js',
  'js/wall.js',
  'lib/Inter.ttf',
  'lib/zxing/reader/index.js',
  'lib/zxing/share.js',
  'lib/zxing_reader.wasm',
  'licences/inter.txt',
  'licences/tabler.txt',
  'licences/zxing-cpp.txt',
  'licences/zxing-wasm.txt',
  'manifest.webmanifest',
];

const HERE = new URL('./', self.location.href);
const MINE = `sol-beam ${HERE.pathname} `;
const NAME = MINE + VERSION;

self.addEventListener('install', event => {
  // All or nothing, and fresh from the network. The new version then waits: a transfer is never cut.
  event.waitUntil(caches.open(NAME).then(cache => cache.addAll(FILES.map(f => new Request(new URL(f, HERE), { cache: 'reload' })))));
});

// A waiting version takes over at once only when every open page of ours says that nothing is under way in it: the old
// version's files go with the change, and a page at work may still need one. A page that doesn't answer counts as at
// work; with no page open the browser lets the new version in by itself.
self.addEventListener('message', event => {
  if (event.data?.beam === 'version') event.ports[0]?.postMessage(VERSION);
  if (event.data?.beam === 'take over') event.waitUntil(allIdle().then(yes => { if (yes) self.skipWaiting(); }));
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
    client.postMessage({ beam: 'idle?' }, [port2]);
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
