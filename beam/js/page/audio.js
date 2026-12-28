// The speaker and the microphone, as in the app: the receiver chirps, the sender listens. Refused or missing = the file
// still goes; only the talk back is missing.
import { Chirp } from '../chirp.js';

let context = null; // plays the chirps
let ears = null; // runs the microphone, at the device's own rate (the worklet brings it to 48 kHz)

const Make = () => window.AudioContext || window.webkitAudioContext;
const resume = c => { if (c && c.state !== 'running' && c.state !== 'closed') c.resume().catch(() => {}); };

/**
 * Call inside a tap: a browser lets sound start only then. Both contexts are made here, and both are asked to run again
 * at every later tap and when the page comes back: a file chooser, a call or a locked screen can stop them.
 */
export function wake() {
  try {
    if (!context) {
      try {
        context = new (Make())({ sampleRate: Chirp.RATE, latencyHint: 'interactive' });
      } catch {
        context = new (Make())();
      }
    }
    if (!ears || ears.state === 'closed') ears = new (Make())();
  } catch {
    context ??= null;
  }
  again();
  return context;
}

function again() {
  resume(context);
  resume(ears);
}

if (globalThis.addEventListener && globalThis.document) {
  addEventListener('pointerdown', again, true);
  addEventListener('touchend', again, true);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) again(); });
}

/** The state of the sound that plays the chirps (for the numbers). */
export function output() {
  return { state: context ? context.state : 'not started', rate: context?.sampleRate ?? 0 };
}

/** What kind of sound this is, where the browser asks (so that a silent switch doesn't swallow the chirps). */
function session(type) {
  try {
    if (navigator.audioSession) navigator.audioSession.type = type;
  } catch { /* only a hint */ }
}

/** Plays one message and resolves when it has been played. */
export function say(sound) {
  const ctx = wake();
  if (!ctx) return new Promise(r => setTimeout(r, sound.length / 48));
  session('playback');
  return new Promise(resolve => {
    const buffer = ctx.createBuffer(1, sound.length, Chirp.RATE);
    buffer.copyToChannel(sound, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    const done = () => {
      clearTimeout(late);
      resolve();
    };
    const late = setTimeout(done, sound.length / 48 + 600); // a context that never starts must not end the talking
    source.onended = done;
    source.start();
  });
}

// The three processings a phone lays on a microphone would swallow sounds this high.
const PLAIN = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
const processed = track => {
  const s = track?.getSettings?.() ?? {};
  return s.echoCancellation === true || s.noiseSuppression === true || s.autoGainControl === true;
};

/**
 * The microphone, 48 kHz mono in pieces, until stop(). Resolves to {stop, info} or {failed: why}: the file still goes
 * without it.
 */
export async function hear(heard) {
  wake();
  if (!ears?.audioWorklet || !navigator.mediaDevices?.getUserMedia) return { failed: 'this browser can\'t' };
  let stream = null;
  try {
    session('play-and-record');
    stream = await navigator.mediaDevices.getUserMedia({ audio: { ...PLAIN, channelCount: 1 }, video: false });
    const track = stream.getAudioTracks()[0];
    // a browser that took no notice of the plain words is asked once more on the running track
    if (processed(track)) await track.applyConstraints?.(PLAIN).catch(() => {});
    let at = ears, source;
    try {
      source = at.createMediaStreamSource(stream);
    } catch { // a browser that wants the microphone's own rate
      const rate = track.getSettings?.().sampleRate;
      at = ears = new (Make())(rate ? { sampleRate: rate } : undefined);
      source = at.createMediaStreamSource(stream);
    }
    await at.audioWorklet.addModule(new URL('./ear-worklet.js', import.meta.url));
    resume(at);
    const node = new AudioWorkletNode(at, 'ear', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    node.port.onmessage = e => heard(e.data);
    const quiet = at.createGain();
    quiet.gain.value = 0; // it must reach the speaker to run, and must not be heard there
    source.connect(node).connect(quiet).connect(at.destination);
    return {
      /** What runs, for the numbers. */
      info() {
        const settings = track.getSettings?.() ?? null;
        return { settings, rate: settings?.sampleRate ?? 0, contextRate: at.sampleRate, contextState: at.state };
      },
      stop() {
        node.port.onmessage = null;
        source.disconnect();
        node.disconnect();
        stream.getTracks().forEach(t => t.stop());
      },
    };
  } catch (e) {
    stream?.getTracks().forEach(t => t.stop());
    return { failed: e?.name === 'NotAllowedError' ? 'refused' : e?.name ?? 'failed' };
  }
}
