// Runs the story (the app's RecorderActivity): recording, cleaning, the list, hearing Before and After, saving and
// sharing, imports, and what happens when the page is left, returned to or resized. The maths is in js/engine; what is
// on the screen in js/page/screen.js; everything heavy runs in workers.
import { Screen } from './screen.js';
import { Pages } from './pages.js';
import { Look, css, loadFonts } from './ink.js';
import { word, numbered, about, clock } from './words.js';
import { rpc, Cancelled } from './rpc.js';
import { microphone } from './mic.js';
import { player, wakeSound } from './player.js';
import { pwa } from './pwa.js';
import { VoiceLevel } from '../screen/clocks.js';
import { fileAt } from '../store.js';
import { canPack } from '../engine/codec.js';
import { CONFIG } from '../config.js';

/** A file that only the page itself can decode is held whole in memory: no longer than this. */
const PAGE_DECODES_BYTES = 150_000_000;
/** The workshop is let go after this long without work: the cleaning's memory goes back to the device. */
const REST_MS = 20_000;
const PROBLEMS = { NO_SOUND: 'no_sound', CANNOT_READ: 'cannot_read', NO_SPACE: 'no_space', NO_MEMORY: 'no_memory', STOPPED: 'stopped', TOO_BIG: 'too_big', NO_VIDEO: 'no_video', NOT_SAVED: 'not_saved' };

const $ = id => document.getElementById(id);
const el = { canvas: $('screen'), hits: $('hits'), list: $('list'), live: $('live'), probe: $('probe') };
const NUMBERS = new URLSearchParams(location.search).has('numbers');

const files = rpc(new URL('../workers/files.js', import.meta.url), e => { if (e.event === 'full') stopRecording(); });
const shop = rpc(new URL('../workers/workshop.js', import.meta.url));
const pages = new Pages($('app'));

let all = []; // the recordings, newest first, as the keeper tells them
let mic = null; // the recording that is going on
let micInfo = null;
let spoken = 0; // seconds of it
let level = 0;
const voice = new VoiceLevel();
let shown = null; // id: being cleaned, or on "Hear the difference"
let big = null; // its player
let small = null; // the one that plays inside the list
let job = 0; // tells a late answer from the current one
const videos = new Map(); // id -> the picked video, for as long as this page is open
let lastClean = null; // for ?numbers
let aac = null;
let version = null;
let rest = 0;
let wakeLock = null;
let waitingFor = null; // {id, then, card}: an action that waits until the original is packed
const packing = new Map(); // id -> how far

let canShare = false;
try {
  canShare = !!navigator.canShare?.({ files: [new File(['a'], 'a.m4a', { type: 'audio/mp4' })] });
} catch { /* no share sheet here */ }

const actions = {
  offersCoffee: !!CONFIG.tipUpiId,
  offersShare: canShare,
  level: () => level,
  seconds: () => spoken,
  flipLook, record, stopRecording, cancel: leave, back, coffee: () => pages.coffee(), licences: () => pages.licences(),
  install: () => (screen.install === 'ios' ? pages.addToHome() : app.install()),
  pickFile, open: openRecording, playInList, ask, togglePlay, side: clean => { if (big) big.clean = clean; },
  seek: part => big?.seek(part * big.seconds), share, rename: () => rename(shown), delete: () => remove(shown),
  saveSound, saveVideo, newRecording,
};

Look.load();
const screen = new Screen(el, actions);

// ---- the screen and what goes with it

function moved() {
  theme();
  awake();
  history_();
}

/** The colour of the window's own frame, where the browser paints one. */
function theme() {
  $('theme').setAttribute('content', `#${Look.chosen.background.toString(16).padStart(6, '0')}`);
  document.body.style.background = css(Look.chosen.background);
}

/** Awake while recording and cleaning; given back afterwards. */
async function awake() {
  const wanted = !document.hidden && (screen.phase === 'RECORDING' || screen.phase === 'WORKING');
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

function flipLook() {
  const [x, y] = [screen.place.logoX, screen.place.logoY - 11];
  // A picture of the old look lies on top and a circle opens in it; under it everything goes on as it was.
  let cover = null;
  if (!screen.still.matches) {
    cover = document.createElement('canvas');
    cover.className = 'cover';
    cover.width = el.canvas.width;
    cover.height = el.canvas.height;
    cover.style.width = el.canvas.style.width;
    cover.style.height = el.canvas.style.height;
    cover.getContext('2d').drawImage(el.canvas, 0, 0);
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

// ---- the list

const nameOf = r => r.meta.name ?? numbered(r.meta.number);
const aboutOf = r => about(r.meta.began, r.seconds);
const find = id => all.find(r => r.id === id);

async function refresh() {
  try {
    all = await files.call('list');
  } catch (e) {
    console.warn('list', e.message);
    return screen.fail('unable');
  }
  screen.setList(all.map(r => ({ id: r.id, name: nameOf(r), about: aboutOf(r) })));
}

function stopSmall() {
  const old = small;
  if (!old) return;
  small = null;
  screen.playingEntry = null;
  old.close();
  screen.setList(screen.entries);
}

function playInList(id) {
  const same = screen.playingEntry === id;
  stopSmall();
  if (same) return;
  const mine = small = player(id, {
    changed: () => {
      if (small === mine && !mine.playing && mine.position === 0) stopSmall();
      else screen.invalidate();
    },
    failed: () => { stopSmall(); screen.fail('cannot_read'); },
  });
  screen.playingEntry = id;
  screen.setList(screen.entries);
  mine.play(); // the clean voice if there is one, else the original
}

function ask(id) {
  const r = find(id);
  if (!r) return;
  stopSmall();
  pages.ask(nameOf(r), aboutOf(r), [
    ...(canShare ? [[word('share'), true, () => shareOf(id, !!r.clean)]] : []),
    [word('rename'), false, () => rename(id)],
    [word('delete'), false, () => remove(id)],
    [word('not_now'), null, null],
  ]);
}

// ---- recording

async function record() {
  if (mic || screen.phase === 'RECORDING') return;
  stopSmall();
  closeBig();
  job++;
  spoken = 0;
  level = 0;
  const mine = mic = microphone(files, {
    level(db, seconds) {
      if (mic !== mine) return;
      level = voice.next(db);
      spoken = seconds;
    },
    ended: () => { if (mic === mine) stopRecording(); },
  });
  screen.record();
  moved();
  try {
    micInfo = await mine.started;
  } catch (e) {
    if (mic !== mine) return;
    mic = null;
    screen.fail(['NotReadableError', 'AbortError'].includes(e.name) ? 'microphone_busy' : e.message === 'NO_SPACE' || e.name === 'QuotaExceededError' ? 'no_space' : 'no_microphone');
    moved();
    return refresh();
  }
  // ask once to be spared when the device runs short of room; a browser that would ask the person about it is left alone
  if (matchMedia('(display-mode: standalone)').matches) navigator.storage.persist?.().catch(() => {});
}

async function stopRecording() {
  const mine = mic;
  if (!mine) return;
  mic = null;
  level = 0;
  let done = null;
  try {
    done = await mine.stop();
  } catch (e) {
    console.warn('stop', e.message);
  }
  if (!done || done.stray) { // a tap too many
    if (done?.full) screen.fail('no_space');
    else screen.reset();
    moved();
    return refresh();
  }
  await refresh();
  work(done.id);
}

// ---- cleaning

const workshop = (what, data, options) => {
  clearTimeout(rest);
  return shop.call(what, data, options).finally(() => {
    clearTimeout(rest);
    rest = setTimeout(() => { if (!shop.busy) shop.end(); }, REST_MS);
  });
};

/** Shows how recording [id] is cleaned. [unpacking]: what has to happen first. */
async function work(id, { unpacking = null, again = false } = {}) {
  const mine = ++job;
  shown = id;
  screen.begin();
  moved();
  try {
    if (unpacking) await unpacking();
    if (mine !== job) return;
    const began = performance.now();
    lastClean = null;
    const info = await workshop('clean', { id }, {
      progress: p => {
        if (mine !== job) return;
        screen.progressed(p);
        lastClean = { seconds: p * (find(id)?.seconds ?? 0), took: (performance.now() - began) / 1000 };
      },
    });
    if (mine !== job) return;
    lastClean = { seconds: info.seconds, took: (performance.now() - began) / 1000, done: true };
    await refresh();
    if (mine !== job) return;
    hearLater(id, mine);
    pack(id);
  } catch (e) {
    if (mine !== job || e instanceof Cancelled) return;
    console.warn('work', e.message);
    failed(id, e.message, again);
  }
}

/** The clean sound is there: the number runs full, then the recording's own screen comes. */
function hearLater(id, mine) {
  const opened = open(id);
  screen.finish(async () => {
    if (mine !== job) return;
    screen.done();
    moved();
    await opened;
  });
}

async function failed(id, problem, again) {
  await files.call('tidy', { id }).catch(() => {});
  await refresh();
  if (!find(id)) await files.call('remove', { id }).catch(() => {}); // an import nothing could be read of
  shown = null;
  // Nobody is ever locked out of his own voice: a second failure and the original is there to be heard.
  if (again && find(id)) return hear(id);
  screen.fail(PROBLEMS[problem] ?? 'stopped');
  moved();
}

/** "Cancel" stops only the cleaning; the recording stays in the list. */
async function leave() {
  const id = shown;
  if (!id || screen.phase !== 'WORKING') return;
  job++;
  shown = null;
  shop.end();
  closeBig();
  screen.reset();
  moved();
  await files.call('tidy', { id }).catch(() => {});
  await refresh();
  if (!find(id)) { // an import that was not yet unpacked is gone with its Cancel
    videos.delete(id);
    await files.call('remove', { id }).catch(() => {});
  }
  packOwed();
}

/** The original goes from .wav to .m4a, where the browser can. Nobody waits for it, unless he asks for that file. */
async function pack(id) {
  if (packing.has(id)) return;
  packing.set(id, 0);
  try {
    await workshop('pack', { id }, { progress: p => packing.set(id, p) });
  } catch (e) {
    if (!(e instanceof Cancelled)) console.warn('pack', e.message);
  }
  await refresh(); // first: whoever sees that nothing is being packed must see the .m4a too
  packing.delete(id);
  if (waitingFor?.id === id) {
    const { then, card } = waitingFor;
    waitingFor = null;
    if (!card.gone()) {
      card.close();
      then();
    }
  }
}

function packOwed() {
  for (const r of all) if (r.take && r.clean && !r.original && !r.busy) pack(r.id);
}

async function openRecording(id) {
  const r = find(id);
  if (!r) return refresh();
  stopSmall();
  wakeSound();
  if (r.clean) return hear(id);
  if (screen.phase === 'WORKING') return;
  work(id, { again: true });
}

// ---- hear the difference

function closeBig() {
  big?.close();
  big = null;
}

/** Opens the player of [id] and tells the screen about the recording. */
async function open(id) {
  closeBig();
  shown = id;
  const r = find(id);
  const mine = big = player(id, {
    changed: () => { if (big === mine) screen.changed(); },
    failed: () => { if (big === mine) screen.fail('cannot_read'); },
  });
  screen.notSaved = null;
  screen.saving.clear();
  screen.savingVideo.clear();
  const hasVideo = videos.has(id) && r.clean?.type === 'm4a';
  // a video whose picture cannot be had is said so, kindly: never possible here, or picked in an earlier visit
  const note = hasVideo || !r.meta.video ? null : r.meta.video === 'kept' && !videos.has(id) ? 'video_again' : 'no_video';
  screen.heard = { name: nameOf(r), about: aboutOf(r), hasClean: !!r.clean, hasVideo, note, player: mine };
}

function hear(id) {
  open(id);
  screen.open();
  moved();
}

function back() {
  job++;
  closeBig();
  shown = null;
  screen.reset();
  moved();
  refresh();
}

function togglePlay() {
  if (!big) return;
  if (big.playing) big.pause();
  else big.play();
}

async function newRecording() {
  closeBig();
  shown = null;
  screen.leaveForRecording();
  refresh();
  record();
}

// ---- rename and delete

function rename(id) {
  const r = find(id);
  if (!r) return;
  pages.rename(nameOf(r), async name => {
    await files.call('mark', { id, change: { name } });
    await refresh();
    if (shown === id && screen.heard) {
      screen.heard.name = name;
      screen.changed();
    }
  });
}

function remove(id) {
  const r = find(id);
  if (!r) return;
  pages.ask(word('delete_title').replace('{}', nameOf(r)), word('delete_about'), [
    [word('keep'), true, null],
    [word('delete'), false, async () => {
      const open = shown === id;
      stopSmall();
      if (open) closeBig();
      if (packing.has(id)) shop.end(); // its files are in use
      videos.delete(id);
      await files.call('remove', { id }).catch(() => screen.fail('not_saved'));
      if (open) back();
      else await refresh();
      packOwed();
    }],
  ]);
}

// ---- saving and sharing

/** "Recording 3" is ours alone; of an import the person has a file of that name already, so ours says what it is. */
function fileName(r, clean) {
  const name = nameOf(r);
  return (!clean ? `${name} original` : r.meta.imported ? `${name} clean` : name).replace(/[/\\:*?"<>|\n]/g, ' ').trim();
}

/** The recording as a File under its own name; null if it is not there. */
async function soundFile(id, clean) {
  const r = find(id);
  if (!r) return null;
  const path = clean && r.clean ? `rec/${id}/clean.${r.clean.type}` : r.original ? `rec/${id}/original.m4a` : `rec/${id}/take.wav`;
  const file = await fileAt(path);
  if (!file) return null;
  const type = path.endsWith('.m4a') ? 'audio/mp4' : 'audio/wav';
  return new File([file], `${fileName(r, clean && !!r.clean)}.${path.split('.').pop()}`, { type });
}

/** Right after cleaning, the original is still on its way to .m4a: a card says how far it is, and lets go of it. */
function whenPacked(id, clean, then) {
  const r = find(id);
  if (!r) return;
  if ((clean && r.clean) || r.original || !aac || !r.take) return then();
  const card = pages.waiting(word('getting_ready'), () => { waitingFor = null; });
  waitingFor = { id, then, card };
  const tick = () => {
    if (waitingFor?.card !== card) return;
    if (card.gone()) return void (waitingFor = null);
    card.tell(`${Math.round(100 * (packing.get(id) ?? 0))} %`);
    setTimeout(tick, 200);
  };
  tick();
  if (!packing.has(id)) pack(id);
}

function shareOf(id, clean) {
  whenPacked(id, clean, async () => {
    try {
      const file = await soundFile(id, clean);
      if (file) await navigator.share({ files: [file] });
    } catch (e) {
      if (e.name === 'AbortError') return;
      if (screen.heard && shown === id) screen.savingAt(false, 0, 'not_saved');
      else screen.fail('not_saved');
    }
  });
}

function share() {
  if (shown) shareOf(shown, big?.clean === true);
}

function download(file, name) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
}

function saveSound() {
  const id = shown, clean = big?.clean === true;
  if (!id) return;
  whenPacked(id, clean, async () => {
    screen.savingAt(false, 0, null);
    try {
      const file = await soundFile(id, clean);
      if (!file) throw new Error('gone');
      download(file, file.name);
      if (shown === id) screen.savingAt(false, 1, null);
    } catch (e) {
      console.warn('save', e.message);
      if (shown === id) screen.savingAt(false, 1, 'not_saved');
    }
  });
}

async function saveVideo() {
  const id = shown, blob = videos.get(id);
  if (!id || !blob) return;
  screen.savingAt(true, 0, null);
  try {
    const { path } = await workshop('video', { id, blob }, { progress: p => { if (shown === id) screen.savingAt(true, Math.min(0.99, p), null); } });
    const file = await fileAt(path);
    download(new File([file], `${fileName(find(id), true)}.mp4`, { type: 'video/mp4' }), `${fileName(find(id), true)}.mp4`);
    if (shown === id) screen.savingAt(true, 1, null);
  } catch (e) {
    if (e instanceof Cancelled) return;
    console.warn('video', e.message);
    if (shown === id) screen.savingAt(true, 1, PROBLEMS[e.message] ?? 'not_saved');
  }
}

// ---- imports

const chooser = $('chooser');
let choosing = false; // the system's file window is up
chooser.addEventListener('cancel', () => { choosing = false; });
chooser.addEventListener('change', () => {
  choosing = false;
  const file = chooser.files?.[0];
  chooser.value = '';
  if (file) bring(file);
});

function pickFile() {
  wakeSound();
  stopSmall();
  screen.problem = null;
  screen.changed();
  choosing = true;
  chooser.click();
}

for (const kind of ['pointerdown', 'keydown']) addEventListener(kind, () => { choosing = false; }, true);

/** A sound or video the person picked, dropped or pasted. */
async function bring(file) {
  if (mic || screen.phase === 'WORKING' || screen.phase === 'RECORDING') return;
  stopSmall();
  if (screen.phase === 'DONE') back();
  const mine = ++job;
  let id;
  try {
    ({ id } = await files.call('create', { began: Date.now(), imported: { name: (file.name || 'Sound').replace(/\.[^.]*$/, '').slice(0, 80) } }));
  } catch (e) {
    return screen.fail(e.message === 'NO_SPACE' ? 'no_space' : 'unable');
  }
  if (mine !== job) return;
  const unpacking = async () => {
    const { movie } = await workshop('probe', { blob: file });
    if (movie) videos.set(id, file);
    const video = movie ? 'kept' : file.type.startsWith('video/') ? 'no' : null;
    if (video) await files.call('mark', { id, change: { video } });
    let done = await workshop('unpack', { id, blob: file });
    if (done.needsPage) {
      const decoded = await decodeHere(file);
      done = await workshop('unpack', { id, ...decoded }, { transfer: decoded.planes.map(p => p.buffer) });
    }
    await refresh();
  };
  work(id, { unpacking });
}

/** What the worker cannot decode, the page's own sound context may: the whole file at once. */
async function decodeHere(file) {
  if (file.size > PAGE_DECODES_BYTES) throw new Error('TOO_BIG');
  let sound;
  try {
    sound = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await file.arrayBuffer());
  } catch (e) {
    throw new Error(e instanceof RangeError ? 'NO_MEMORY' : 'CANNOT_READ');
  }
  const planes = Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, c) => sound.getChannelData(c).slice());
  return { planes, rate: sound.sampleRate };
}

// ---- drag, drop and paste, on a computer

const takes = () => !pages.open && !mic && (screen.phase === 'OPEN' || screen.phase === 'DONE');
addEventListener('dragover', e => {
  e.preventDefault(); // or the browser opens the file itself
  const ok = takes() && [...(e.dataTransfer?.types ?? [])].includes('Files');
  e.dataTransfer.dropEffect = ok ? 'copy' : 'none';
  document.documentElement.classList.toggle('dropping', ok);
});
addEventListener('dragleave', e => { if (!e.relatedTarget) document.documentElement.classList.remove('dropping'); });
addEventListener('drop', e => {
  e.preventDefault();
  document.documentElement.classList.remove('dropping');
  const file = e.dataTransfer?.files?.[0];
  if (file && takes()) {
    wakeSound();
    bring(file);
  }
});
addEventListener('paste', e => {
  const file = e.clipboardData?.files?.[0];
  if (file && takes()) {
    e.preventDefault();
    wakeSound();
    bring(file);
  }
});

// ---- Back: the browser's button and a phone's gesture are Cancel, or Back, where there is something to leave

let deeper = false;
let ignore = false;

function history_() {
  if (screen.phase !== 'OPEN' && !deeper) {
    history.pushState({ recorder: 1 }, '');
    deeper = true;
  } else if (screen.phase === 'OPEN' && deeper) {
    deeper = false;
    ignore = true;
    history.back();
  }
}

function leaveOpen() {
  if (screen.phase === 'DONE') back();
  else if (screen.phase === 'WORKING') leave();
  history_(); // while it records, Back does nothing: only the sun stops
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

addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!pages.close() && screen.phase !== 'OPEN') leaveOpen();
  }
});

addEventListener('beforeunload', e => {
  if (mic || screen.phase === 'WORKING') e.preventDefault();
});

// ---- leaving, returning, resizing

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    big?.pause();
    small?.pause();
  } else {
    screen.invalidate();
    if (screen.phase === 'OPEN') refresh();
  }
  awake();
});

function resized() {
  screen.resize();
  screen.setList(screen.entries);
}
addEventListener('resize', resized);
visualViewport?.addEventListener('resize', () => screen.resize());

/** Nothing under way and nothing to lose: the one time a new version may reload the page. */
const idle = () => screen.phase === 'OPEN' && !mic && !shop.busy && !pages.open && !choosing && !small && !document.documentElement.classList.contains('dropping');
const app = pwa(kind => {
  screen.install = kind;
  screen.changed();
}, idle);
pages.version = app.version;
app.version.then(v => { version = v; });

if (NUMBERS) {
  import('./numbers.js').then(({ numbers }) => numbers($('app'), () => ({
    screen, mic: mic && micInfo, job: lastClean, version, aac, player: big ?? small,
  })));
}

theme();
screen.changed();
const able = window.isSecureContext && window.Worker && navigator.storage?.getDirectory && navigator.locks && window.AudioWorkletNode;
if (able) {
  canPack(48000, 1).then(yes => { aac = yes; });
  files.call('clearTemporary').catch(() => {});
  refresh().then(packOwed);
} else {
  screen.fail('unable');
}
loadFonts(new URL('../../lib/Inter.ttf', import.meta.url).href).then(() => {
  screen.crumbs.clear();
  screen.invalidate();
});
// for the tests: what is on, in words and numbers
globalThis.recorder = {
  screen, files, shop, clock,
  get mic() { return mic; }, get big() { return big; }, get small() { return small; }, get shown() { return shown; },
  get all() { return all; }, get aac() { return aac; }, get job() { return lastClean; }, get packing() { return packing.size; },
};
