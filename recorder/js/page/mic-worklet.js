// The microphone's sound, on the sound thread: handed to the worker that writes it away in tenths of a second, and how
// loud it is to the page every 20 ms. It goes on also while the page is busy.

class Mic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pcm = new Int16Array(Math.round(sampleRate / 10));
    this.filled = 0;
    this.sum = 0;
    this.counted = 0;
    this.total = 0;
    this.out = null;
    this.stopped = false;
    this.port.onmessage = ({ data }) => {
      if (data.out) this.out = data.out;
      if (data.stop) {
        this.send();
        this.out?.postMessage({ end: true });
        this.stopped = true;
        this.port.postMessage({ stopped: true });
      }
    };
  }

  send() {
    if (!this.filled || !this.out) return;
    const piece = this.pcm.slice(0, this.filled);
    this.out.postMessage({ pcm: piece.buffer }, [piece.buffer]);
    this.filled = 0;
  }

  process([input]) {
    if (this.stopped) return false;
    if (!input?.length || !this.out) return true;
    const n = input[0].length;
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (let c = 0; c < input.length; c++) v += input[c][i];
      v /= input.length;
      this.pcm[this.filled++] = Math.max(-32768, Math.min(32767, Math.round(v * 32768)));
      if (this.filled === this.pcm.length) this.send();
      this.sum += v * v;
      this.total++;
      if (++this.counted >= sampleRate / 50) {
        this.port.postMessage({ level: 20 * Math.log10(Math.sqrt(this.sum / this.counted) + 1e-6), samples: this.total });
        this.sum = 0;
        this.counted = 0;
      }
    }
    return true;
  }
}

registerProcessor('sol-mic', Mic);
