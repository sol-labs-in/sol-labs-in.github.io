// Runs the story (the app's MainActivity): what is sent or received, saving and sharing, and what happens when the page
// is left, returned to or resized. It holds no maths; that is in js/.
import { Names } from '../names.js';
import { Say } from '../screen/say.js';
import { Tuning } from '../tuning.js';
import { DOT_COLUMNS } from '../screen/layout.js';
import { Model, Screen } from './screen.js';
import { Sending } from './sending.js';
import { Receiving } from './receiving.js';
import { Pages } from './pages.js';
import { Look, css, loadFonts } from './ink.js';
import { word } from './words.js';
import { wake, output } from './audio.js';
import { pixelsPerMm, refreshRate } from './device.js';
import { pwa } from './pwa.js';
import { CONFIG } from '../config.js';

/** After Cancel the sender shows codes that say so for this long, then leaves. */
const STOP_SHOWN_MS = 1500;

const $ = id => document.getElementById(id);
const el = { under: $('under'), over: $('over'), codes: $('codes'), window: $('window'), video: $('sight'), hits: $('hits'), live: $('live'), probe: $('probe') };

const model = new Model();
const NUMBERS = new URLSearchParams(location.search).has('numbers');
const pages = new Pages($('app'));
let sending = null;
let receiving = null;
let source = null; // the file sent last, for "Send again"
let job = 0; // tells a late answer from the current one
let shared = false;
let refresh = 60;
let wakeLock = null;
let choosing = false; // the system's file window is up
let version = null;

const actions = {
  get offersCoffee() { return !!CONFIG.tipUpiId; },
  get offersShare() { return canShare; },
  flipLook, send, receive, stop, again, another, cancel, done: () => home(), flipCamera, save, share, receiveAnother,
  licences: () => pages.licences(), coffee: () => pages.coffee(), install: () => (model.install === 'ios' ? pages.addToHome() : app.install()),
  allowCamera: () => receiving?.look(),
};

let canShare = false;
try {
  canShare = !!navigator.canShare?.({ files: [new File(['a'], 'a.txt', { type: 'text/plain' })] });
} catch { /* no share sheet here */ }

Look.load();
const screen = new Screen(model, el, actions);
if (NUMBERS) {
  import('./numbers.js').then(({ numbers, BAND }) => {
    screen.band = BAND;
    numbers($('app'), () => ({ model, screen, sending, receiving, version, display: { refresh, pixelsPerMm: pixelsPerMm() }, sound: output() }));
  });
}

// ---- the screen's state

function show(stage, trouble = null) {
  model.stage = stage;
  model.trouble = trouble;
  screen.changed();
  theme();
  awake();
  history_();
}

/** The colour of the window's own frame, where the browser paints one. */
function theme() {
  const colour = model.stage === 'SENDING' ? 0 : Look.chosen.background;
  $('theme').setAttribute('content', `#${colour.toString(16).padStart(6, '0')}`);
  document.body.style.background = css(colour);
}

/** Awake while showing or looking; given back on leaving. */
async function awake() {
  const wanted = !document.hidden && ['SENDING', 'LOOKING', 'BUILDING', 'PREPARING'].includes(model.stage);
  try {
    if (wanted && !wakeLock && navigator.wakeLock) {
      wakeLock = 'asking';
      const lock = await navigator.wakeLock.request('screen');
      wakeLock = lock;
      lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
      awake();
    } else if (!wanted && wakeLock && wakeLock !== 'asking') {
      const lock = wakeLock;
      wakeLock = null;
      await lock.release();
    }
  } catch {
    wakeLock = null;
  }
}

// ---- Back: the browser's button and a phone's gesture are Cancel where something is under way

let deeper = false;
let ignore = false;

function history_() {
  if (model.stage !== 'HOME' && !deeper) {
    history.pushState({ beam: 1 }, '');
    deeper = true;
  } else if (model.stage === 'HOME' && deeper) {
    deeper = false;
    ignore = true;
    history.back();
  }
}

addEventListener('popstate', () => {
  if (ignore) {
    ignore = false;
    return;
  }
  if (!deeper) return;
  deeper = false;
  if (pages.close()) return history_();
  leaveOpen();
});

function leaveOpen() {
  if (model.stage === 'ARRIVED') unlessUnsaved(() => home());
  else if (model.stage === 'LOOKING' || model.stage === 'BUILDING') cancel();
  else if (model.stage === 'SENDING') stop();
  else home();
  history_();
}

addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (pages.close()) return;
  if (model.stage !== 'HOME') leaveOpen();
});

addEventListener('beforeunload', e => {
  if (model.stage === 'ARRIVED' && !model.saved && !shared) e.preventDefault();
});

function endAll() {
  pages.close();
  job++;
  sending?.stop();
  sending = null;
  receiving?.stop();
  receiving = null;
  screen.eye = null;
  screen.beforePaint = null;
}

function home(trouble = null) {
  endAll();
  show('HOME', trouble);
}

function clearFile() {
  model.clear();
  shared = false;
}

function flipLook() {
  const [x, y] = [screen.place.logoX, screen.place.logoY - 11];
  // A picture of the old look lies on top and a circle opens in it; under it everything goes on as it was.
  let cover = null;
  if (!screen.still.matches) {
    cover = document.createElement('canvas');
    cover.className = 'cover';
    cover.width = el.under.width;
    cover.height = el.under.height;
    cover.style.width = el.under.style.width;
    cover.style.height = el.under.style.height;
    const pen = cover.getContext('2d');
    pen.drawImage(el.under, 0, 0);
    pen.drawImage(el.over, 0, 0);
    $('app').append(cover);
  }
  Look.flip();
  screen.changed();
  screen.paint();
  theme();
  if (!cover) return;
  const farthest = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) / 0.88;
  const from = performance.now();
  const grow = now => {
    const k = Math.min(1, Math.max(0, (now - from) / 500));
    const r = farthest * (0.5 - 0.5 * Math.cos(Math.PI * k));
    const mask = `radial-gradient(circle at ${x}px ${y}px, transparent ${r * 0.88}px, #000 ${r}px)`;
    cover.style.webkitMaskImage = cover.style.maskImage = mask;
    if (k < 1) requestAnimationFrame(grow);
    else cover.remove();
  };
  requestAnimationFrame(grow);
  setTimeout(() => cover.remove(), 900);
}

// ---- sending

const chooser = $('chooser');
chooser.addEventListener('cancel', () => { choosing = false; });
chooser.addEventListener('change', () => {
  choosing = false;
  const file = chooser.files?.[0];
  chooser.value = '';
  if (file) startSending(file);
});

function send() {
  wake();
  choosing = true;
  chooser.click();
}

// A browser that doesn't say when the file window is closed: the next touch or key on the page says so.
for (const kind of ['pointerdown', 'keydown']) addEventListener(kind, () => { choosing = false; }, true);

async function startSending(file) {
  endAll();
  clearFile();
  source = file;
  model.name = Names.clean(file.name || 'file');
  model.size = Math.max(0, file.size);
  model.type = file.type;
  const problem = Names.problem(file.size);
  if (problem) return show('HOME', problem);
  show('PREPARING');
  const mine = job;
  let bytes;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch (e) {
    if (mine === job) home(e instanceof RangeError ? 'NO_MEMORY' : 'CANNOT_READ');
    return;
  }
  if (mine !== job) return;
  const problemNow = Names.problem(bytes.length);
  if (problemNow) return home(problemNow);
  const id = crypto.getRandomValues(new Uint32Array(1))[0] & 0xffffff;
  sending = new Sending({ bytes, name: file.name || 'file', type: file.type, id }, screen, { refresh, pixelsPerMm: pixelsPerMm() }, {
    ready(card) {
      if (mine !== job) return;
      model.name = card.name;
      model.size = card.size;
      model.type = card.kind;
      let last = 0;
      const period = 1000 / refresh;
      // one clock for the codes and the screen: a new screen of codes is put up and painted in the same frame
      screen.beforePaint = now => {
        if (now === last) return;
        last = now;
        sending?.frame(now, period);
      };
      show('SENDING');
      if (!document.hidden) sending.run();
    },
    heard: () => mine === job && heard(),
    trouble: t => mine === job && home(t),
  });
}

function heard() {
  const now = sending;
  if (!now || model.stopping) return; // this side has cancelled: whatever comes now changes nothing
  if (now.conductor.cancelled) {
    now.stop();
    sending = null;
    return show('NOT_SENT');
  }
  const percent = now.conductor.percent;
  model.heard = percent;
  if (percent !== null) {
    now.meter.note(Math.trunc(percent / 100 * now.pieces));
    model.speed = Say.speed(now.meter.speed());
    model.left = Say.left(now.meter.left(now.pieces));
  }
  if (now.conductor.arrived) {
    now.stop();
    sending = null;
    show('SENT');
    navigator.vibrate?.(40);
  } else {
    screen.changed();
  }
}

/** Cancel on the sender: the codes say so for a moment, so that the other side stops too. */
function stop() {
  const now = sending;
  if (model.stage !== 'SENDING' || !now) return home();
  if (model.stopping) return;
  model.stopping = true;
  now.cancel();
  screen.changed();
  const mine = job;
  setTimeout(() => mine === job && home(), STOP_SHOWN_MS);
}

function again() {
  wake();
  if (source) startSending(source);
  else home();
}

function another() {
  home();
  send();
}

// ---- receiving

function receive() {
  wake();
  endAll();
  clearFile();
  sit(false);
}

function sit(keep) {
  const mine = ++job;
  const dots = DOT_COLUMNS * Math.max(1, screen.place.buildDotsRows);
  try {
    receiving = new Receiving(screen, el.video, dots, {
      glance: (glance, far, signal) => mine === job && seen(glance, far, signal),
      trouble: t => mine === job && cameraTrouble(t),
    }, keep);
  } catch {
    return home('UNABLE');
  }
  screen.eye = receiving;
  show('LOOKING');
  if (!document.hidden) receiving.look();
}

function cameraTrouble(trouble) {
  if (model.stage === 'ARRIVED') return;
  if (trouble === 'UNABLE') return home(trouble);
  model.trouble = trouble;
  screen.changed();
}

function seen(glance, far, signal) {
  const now = receiving;
  if (!now || model.stage === 'ARRIVED') return;
  if (glance.card) {
    model.name = glance.card.name;
    model.size = glance.card.size;
    model.type = glance.card.kind;
  }
  model.percent = glance.percent;
  model.field = glance.field;
  model.speed = Say.speed(glance.speed);
  model.left = Say.left(glance.secondsLeft);
  model.closer = far;
  model.signal = signal;
  const camera = ['CAMERA_BUSY', 'CAMERA_REFUSED', 'NO_CAMERA'].includes(model.trouble) ? model.trouble : null;
  if (glance.stage === 'STOPPED') { // the sender cancelled: nothing is kept and nothing more is said
    endAll();
    return show('NOT_RECEIVED');
  }
  if (glance.stage === 'BROKEN') {
    // a fresh sitting that will not take this file again
    now.hand();
    clearFile();
    sit(true);
    model.trouble = 'BROKEN';
    return screen.changed();
  }
  const stage = glance.stage; // LOOKING, BUILDING, ARRIVED
  const trouble = camera ?? (stage === 'LOOKING' && glance.tooBig ? 'TOO_BIG' : stage === 'LOOKING' && model.trouble === 'BROKEN' ? 'BROKEN' : null);
  if (stage === 'ARRIVED') {
    now.lookAway();
    model.closer = false;
    show('ARRIVED');
    navigator.vibrate?.(40);
  } else if (stage !== model.stage || trouble !== model.trouble) {
    show(stage, trouble);
  } else {
    screen.changed();
  }
}

function flipCamera() {
  receiving?.flip();
}

/** Cancel on the receiver: the sender is told, by sound, and this side goes back at once. */
function cancel() {
  receiving?.cancel();
  receiving = null;
  home();
}

function receiveAnother() {
  wake();
  unlessUnsaved(() => {
    const before = receiving;
    if (!before) return home();
    before.hand();
    clearFile();
    sit(true);
  });
}

// ---- saving and sharing

let arrived = null; // the file, once taken out of the brain

async function theFile() {
  if (arrived?.job === job) return arrived.file;
  const mine = job;
  const bytes = await receiving?.file();
  if (mine !== job) return null;
  if (!bytes) return null;
  arrived = { job: mine, file: new File([bytes], model.name, { type: model.type }) };
  return arrived.file;
}

async function save() {
  if (model.stage !== 'ARRIVED' || model.saved || model.saving >= 0) return;
  const mine = job;
  model.saving = 0;
  model.trouble = null;
  screen.changed();
  try {
    const file = await theFile();
    if (mine !== job) return;
    if (!file) throw new Error('nothing to save');
    // the usual download: a kind of its own, so that no browser opens it instead of keeping it
    const url = URL.createObjectURL(new Blob([file], { type: 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = model.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    model.saving = 1;
    model.saved = true;
  } catch {
    if (mine !== job) return;
    model.saving = -1;
    model.trouble = 'NOT_SAVED';
  }
  screen.changed();
}

async function share() {
  if (model.stage !== 'ARRIVED' || model.sharing) return;
  model.sharing = true;
  const mine = job;
  try {
    const file = await theFile();
    if (file && mine === job) {
      await navigator.share({ files: [file] });
      shared = true;
    }
  } catch (e) {
    if (mine === job && e.name !== 'AbortError') {
      model.trouble = 'NOT_SAVED';
      screen.changed();
    }
  } finally {
    model.sharing = false;
  }
}

/** Asks before an arrived file that was neither saved nor shared is lost. */
function unlessUnsaved(then) {
  if (model.stage !== 'ARRIVED' || model.saved || shared) return then();
  pages.ask(word('leave_title'), word('leave_about'), [
    [word('leave_save'), true, save],
    [word('leave_go'), false, then],
    [word('leave_stay'), null, null],
  ]);
}

// ---- drag, drop and paste (on the first screen, and wherever a file was just sent)

const takes = () => !pages.open && (model.stage === 'HOME' || model.stage === 'SENT' || model.stage === 'NOT_SENT');
addEventListener('dragover', e => {
  e.preventDefault(); // or the browser opens the file itself
  const ok = takes() && [...(e.dataTransfer?.types ?? [])].includes('Files');
  e.dataTransfer.dropEffect = ok ? 'copy' : 'none';
  document.documentElement.classList.toggle('dropping', ok);
});
addEventListener('dragleave', e => {
  if (!e.relatedTarget) document.documentElement.classList.remove('dropping');
});
addEventListener('drop', e => {
  e.preventDefault();
  document.documentElement.classList.remove('dropping');
  const file = e.dataTransfer?.files?.[0];
  if (file && takes()) {
    wake();
    startSending(file);
  }
});
addEventListener('paste', e => {
  const file = e.clipboardData?.files?.[0];
  if (file && takes()) {
    e.preventDefault();
    wake();
    startSending(file);
  }
});

// A microphone that couldn't be opened is asked for once more at a tap on the sending screen.
addEventListener('pointerdown', () => sending?.listen());

// ---- leaving, returning, resizing

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (receiving) receiving.front = false;
    sending?.rest();
    if (model.stage !== 'ARRIVED') receiving?.lookAway();
  } else {
    if (receiving) receiving.front = true;
    sending?.run();
    if (model.stage === 'LOOKING' || model.stage === 'BUILDING') receiving?.look();
    screen.invalidate();
  }
  awake();
});

function resized() {
  screen.resize();
  sending?.resize();
  receiving?.dots(DOT_COLUMNS * Math.max(1, screen.place.buildDotsRows));
  screen.invalidate();
}
addEventListener('resize', resized);
visualViewport?.addEventListener('resize', resized);

/** Nothing under way and nothing to lose: the one time a new version may reload the page. */
const idle = () => model.stage === 'HOME' && !pages.open && !choosing && !document.documentElement.classList.contains('dropping');
const app = pwa(kind => {
  model.install = kind;
  screen.changed();
}, idle);
pages.version = app.version;
app.version.then(v => { version = v; });

theme();
show('HOME');
if (!window.isSecureContext || !window.Worker || !crypto.subtle) show('HOME', 'UNABLE');
loadFonts(new URL('../../lib/Inter.ttf', import.meta.url).href).then(() => {
  screen.codes.glow = null;
  screen.invalidate();
});
refreshRate().then(hz => { refresh = hz; });
// for the tests: what is on, in words and numbers
globalThis.beam = { model, screen, get sending() { return sending; }, get receiving() { return receiving; }, get refresh() { return refresh; }, Tuning };
