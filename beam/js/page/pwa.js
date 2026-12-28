// Kept for offline use, and one quiet line about installing. Never a pop-up.

/** [changed](kind): 'install' = the browser offers it, 'ios' = Safari on a phone or tablet, null = nothing to say. */
export function pwa(changed) {
  let offer = null;
  const installed = () => matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: fullscreen)').matches || navigator.standalone === true;
  if ('serviceWorker' in navigator && window.isSecureContext) {
    // relative: the page may stand in any folder, and keeps to it
    navigator.serviceWorker.register(new URL('../../sw.js', import.meta.url), { scope: new URL('../../', import.meta.url).pathname }).catch(() => {});
  }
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
    install() {
      if (!offer) return;
      offer.prompt();
      offer = null;
      changed(null);
    },
  };
}
