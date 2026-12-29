// Kept for offline use; taken over by a new version as soon as nothing is under way; one quiet line about installing.
// Never a pop-up.

/** While a new version waits, or waits to be shown: how often the page looks whether it may. */
const AGAIN_MS = 1000;
/** A new version is asked for on coming back to the front, at most this often. */
const LOOK_EVERY_MS = 3 * 60_000;
/** No second reload of its own within this (a server answering with two versions in turn must not spin the page). */
const ONCE_IN_MS = 60_000;
const MARK = 'sol-recorder updated';

/**
 * [changed](kind): 'install' = the browser offers it, 'ios' = Safari on a phone or tablet, null = nothing to say.
 * [idle](): the first screen, no question open, nothing being chosen. Only then is the page ever reloaded.
 */
export function pwa(changed, idle) {
  let offer = null;
  const installed = () => matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: fullscreen)').matches || navigator.standalone === true;
  const version = 'serviceWorker' in navigator && window.isSecureContext ? keep(navigator.serviceWorker, idle) : Promise.resolve(null);
  addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    offer = e;
    if (!installed()) changed('install');
  });
  addEventListener('appinstalled', () => {
    offer = null;
    changed(null);
  });
  // `standalone` is only there where "Add to Home Screen" is the one way in.
  if (navigator.standalone === false && !installed()) changed('ios');
  return {
    /** The first letters of the version that served this page (sw.js has the one copy), or null. */
    version,
    install() {
      if (!offer) return;
      offer.prompt();
      offer = null;
      changed(null);
    },
  };
}

/** Registers the service worker and lets a new one take over when it may. Resolves to the running version. */
function keep(sw, idle) {
  const served = sw.controller; // none on the very first visit: nothing is reloaded then
  let registration = null, looked = 0, timer = 0, due = false;

  const recent = () => {
    try {
      return Date.now() - Number(sessionStorage.getItem(MARK)) < ONCE_IN_MS;
    } catch {
      return false;
    }
  };
  const step = () => {
    clearTimeout(timer);
    if (due) {
      if (idle()) {
        due = false;
        try { sessionStorage.setItem(MARK, String(Date.now())); } catch { /* private window */ }
        location.reload();
        return;
      }
    } else if (registration?.waiting && sw.controller) {
      // the new one asks every open page of ours before it takes over
      if (idle() && !recent()) registration.waiting.postMessage({ recorder: 'take over' });
    } else {
      return;
    }
    timer = setTimeout(step, AGAIN_MS);
  };

  sw.addEventListener('message', e => {
    if (e.data?.recorder === 'idle?') e.ports[0]?.postMessage(idle());
  });
  sw.startMessages();
  sw.addEventListener('controllerchange', () => {
    if (!served) return;
    due = true;
    step();
  });
  // relative: the page may stand in any folder, and keeps to it
  sw.register(new URL('../../sw.js', import.meta.url), { scope: new URL('../../', import.meta.url).pathname }).then(r => {
    registration = r;
    looked = performance.now();
    const follow = worker => worker?.addEventListener('statechange', step);
    r.addEventListener('updatefound', () => follow(r.installing));
    follow(r.installing);
    step();
  }).catch(() => {});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !registration) return;
    if (performance.now() - looked >= LOOK_EVERY_MS) {
      looked = performance.now();
      registration.update().catch(() => {});
    }
    step();
  });

  return (served ? Promise.resolve(served) : sw.ready.then(r => r.active)).then(worker => new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = e => resolve(String(e.data).slice(0, 7));
    setTimeout(() => resolve(null), 3000);
    worker.postMessage({ recorder: 'version' }, [port2]);
  })).catch(() => null);
}
