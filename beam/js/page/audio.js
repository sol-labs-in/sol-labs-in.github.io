// The speaker and the microphone, as in the app: the receiver chirps, the sender listens. Refused or missing = the file
// still goes; only the talk back is missing.
import { Chirp } from '../chirp.js';

let context = null;

/** Call inside a tap: a browser lets sound start only then. */
export function wake() {
  try {
    const Make = window.AudioContext || window.webkitAudioContext;
    if (!context) {
      try {
        context = new Make({ sampleRate: Chirp.RATE, latencyHint: 'interactive' });
      } catch {
        context = new Make();
      }
    }
    if (context.state !== 'running') context.resume().catch(() => {});
  } catch {
    context = null;
  }
  return context;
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

/**
 * The microphone, 48 kHz mono in pieces, until stop(). Resolves to null if it can't be had. [context_] lets a test
 * hand in its own.
 */
export async function hear(heard) {
  const ctx = wake();
  if (!ctx || !ctx.audioWorklet || !navigator.mediaDevices?.getUserMedia) return null;
  let stream = null;
  let own = null; // a context of its own, where the shared one refuses the microphone's rate
  try {
    session('play-and-record');
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }, video: false });
    let at = ctx, source;
    try {
      source = at.createMediaStreamSource(stream);
    } catch {
      const Make = window.AudioContext || window.webkitAudioContext;
      at = own = new Make();
      source = at.createMediaStreamSource(stream);
    }
    await at.audioWorklet.addModule(new URL('./ear-worklet.js', import.meta.url));
    if (at.state !== 'running') at.resume().catch(() => {});
    const node = new AudioWorkletNode(at, 'ear', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    node.port.onmessage = e => heard(e.data);
    const quiet = at.createGain();
    quiet.gain.value = 0; // it must reach the speaker to run, and must not be heard there
    source.connect(node).connect(quiet).connect(at.destination);
    return {
      stop() {
        node.port.onmessage = null;
        source.disconnect();
        node.disconnect();
        stream.getTracks().forEach(t => t.stop());
        own?.close();
      },
    };
  } catch {
    stream?.getTracks().forEach(t => t.stop());
    own?.close();
    return null;
  }
}
