// Recording: the microphone as it is (no echo cancelling, no noise suppression, no automatic gain, as far as the
// browser listens), written away in small pieces while it is spoken.

const RATE = 48000;

/** Must be called from a tap: the sound context is made at once, before anything is waited for. */
export function microphone(files, { level, ended }) {
  let context = new AudioContext({ sampleRate: RATE, latencyHint: 'playback' });
  let stream = null, node = null, stopping = null;

  const started = (async () => {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    let source;
    try {
      source = context.createMediaStreamSource(stream);
    } catch { // a browser that won't change the microphone's own rate: then the context takes it
      await context.close();
      context = new AudioContext({ latencyHint: 'playback' });
      source = context.createMediaStreamSource(stream);
    }
    await context.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url));
    if (context.state !== 'running') await context.resume();
    node = new AudioWorkletNode(context, 'sol-mic', { numberOfOutputs: 1, outputChannelCount: [1] });
    node.port.onmessage = ({ data }) => {
      if (data.level !== undefined) level(data.level, data.samples / context.sampleRate);
    };
    const channel = new MessageChannel();
    node.port.postMessage({ out: channel.port1 }, [channel.port1]);
    const made = await files.call('record', { rate: context.sampleRate }, { transfer: [channel.port2] });
    const silent = context.createGain(); // a node that leads nowhere is not run everywhere
    silent.gain.value = 0;
    source.connect(node).connect(silent).connect(context.destination);
    const track = stream.getAudioTracks()[0];
    track.addEventListener('ended', () => ended()); // taken away: what there is is kept
    return { ...made, rate: context.sampleRate, settings: track.getSettings?.() ?? {} };
  })();

  const release = () => {
    stream?.getTracks().forEach(t => t.stop());
    if (context.state !== 'closed') context.close();
  };
  started.catch(release);

  return {
    started,
    /** Ends it; what was spoken is in the library. Resolves to {id, stray, full}, or null if nothing had begun. */
    stop() {
      return stopping ??= (async () => {
        try {
          await started;
        } catch {
          return null;
        }
        node.port.postMessage({ stop: true });
        const done = await files.call('stop');
        release();
        return done;
      })();
    },
  };
}
