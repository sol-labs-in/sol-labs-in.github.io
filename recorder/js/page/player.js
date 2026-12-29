// The page's side of the player: one sound context, one worklet and one reader for the recording that is open.

const RATE = 48000;
let context = null, module = null;

/** At a tap: browsers let sound begin only then. */
export function wakeSound() {
  context ??= new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' });
  if (context.state !== 'running') context.resume().catch(() => {});
  module ??= context.audioWorklet.addModule(new URL('./play-worklet.js', import.meta.url));
}

/** A player of recording `id`; changed() after anything that shows, failed() if it cannot be read. */
export function player(id, { changed = () => {}, failed = () => {} } = {}) {
  wakeSound();
  const reader = new Worker(new URL('../workers/reader.js', import.meta.url), { type: 'module' });
  let node = null, closed = false, position = 0, playing = false, clean = true, seconds = 0, hasClean = true, movedAt = 0;

  const ready = (async () => {
    await module;
    if (closed) return false;
    node = new AudioWorkletNode(context, 'sol-play', { numberOfInputs: 0, outputChannelCount: [2] });
    node.connect(context.destination);
    node.port.onmessage = ({ data }) => {
      if (data.at !== undefined && playing) {
        position = data.at / RATE;
        movedAt = performance.now();
      }
      if (data.ended) {
        playing = false;
        position = 0;
        changed();
      }
      if (data.kept) self.kept?.(data.kept);
    };
    const channel = new MessageChannel();
    node.port.postMessage({ source: channel.port1 }, [channel.port1]);
    return new Promise(resolve => {
      reader.onmessage = ({ data }) => {
        if (data.error) {
          failed(data.error);
          return resolve(false);
        }
        seconds = data.seconds;
        hasClean = data.hasClean;
        if (!hasClean) clean = false;
        node.port.postMessage({ frames: data.frames, side: clean ? 1 : 0 });
        changed();
        resolve(true);
      };
      reader.postMessage({ id }, [channel.port2]);
    });
  })().catch(() => {
    failed('CANNOT_READ');
    return false;
  });

  const self = {
    id,
    ready,
    get position() {
      // between two reports the sound goes on
      return Math.min(seconds || Infinity, position + (playing && movedAt ? Math.min(0.1, (performance.now() - movedAt) / 1000) : 0));
    },
    get seconds() { return seconds; },
    get playing() { return playing; },
    get clean() { return clean; },
    set clean(value) {
      clean = value && hasClean;
      node?.port.postMessage({ side: clean ? 1 : 0 });
      changed();
    },
    play() {
      wakeSound();
      playing = true;
      movedAt = 0;
      ready.then(ok => ok && !closed && node.port.postMessage({ play: playing }));
      changed();
    },
    pause() {
      playing = false;
      node?.port.postMessage({ play: false });
      changed();
    },
    seek(to) {
      position = Math.max(0, Math.min(seconds, to));
      movedAt = 0;
      node?.port.postMessage({ seek: Math.round(position * RATE) });
      changed();
    },
    /** For the tests: keep what goes to the loudspeaker, then report it. */
    keep() { ready.then(() => node.port.postMessage({ keep: true })); },
    report: () => new Promise(resolve => {
      self.kept = resolve;
      node.port.postMessage({ report: true });
    }),
    close() {
      closed = true;
      playing = false;
      node?.port.postMessage({ play: false });
      node?.disconnect();
      reader.terminate();
    },
  };
  return self;
}
