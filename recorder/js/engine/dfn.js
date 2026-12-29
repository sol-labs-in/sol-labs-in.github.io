// The sound maths of DeepFilterNet 3, port of the app's DeepFilterNet.kt, which is itself a port of libDF/src/lib.rs
// and tract.rs, v0.5.6, by Hendrik Schroeter (MIT or Apache-2.0). It works on many frames at a time.
import { Fourier } from './fourier.js';

export const STUDIO_RATE = 48000;
export const ERB_BANDS = 32;
export const DEEP_BINS = 96;
export const DEEP_ORDER = 5;
const HOP = 480;
const WINDOW = 960;
const BINS = WINDOW / 2 + 1;
const LOOK_AHEAD = 2;
const f = Math.fround;
const KEEP = f(0.99); // how slowly the running averages follow
const SILENCE = f(1e-7);

// What the `deep-filter` program does without options: below the first, silence; above the second, nothing.
const ONLY_NOISE_DB = -15;
const CLEAN_DB = 35;

// How many frequencies each band holds; in single precision like the original, so that rounding falls the same way.
export function bands() {
  const k = f(9.265), q = f(24.7);
  const toErb = hz => f(k * f(Math.log1p(f(hz / f(q * k)))));
  const toHz = erb => f(f(q * k) * f(f(Math.exp(f(erb / k))) - 1));
  const width = f(STUDIO_RATE / WINDOW);
  const step = f(toErb(f(STUDIO_RATE / 2)) / ERB_BANDS);
  const out = new Int32Array(ERB_BANDS);
  let before = 0, over = 0;
  for (let i = 1; i <= ERB_BANDS; i++) {
    const at = Math.round(f(toHz(f(i * step)) / width));
    let n = at - before - over;
    if (n < 2) { over = 2 - n; n = 2; } else over = 0;
    out[i - 1] = n;
    before = at;
  }
  out[ERB_BANDS - 1] += 1;
  out[ERB_BANDS - 1] -= Math.max(0, out.reduce((a, b) => a + b, 0) - BINS);
  return out;
}

// Sound into spectra and back, with the running averages the networks expect.
class Ear {
  constructor(widths) {
    this.widths = widths;
    this.window = new Float32Array(WINDOW);
    for (let i = 0; i < WINDOW; i++) {
      const rise = Math.sin(0.5 * Math.PI * (i + 0.5) / HOP);
      this.window[i] = Math.sin(0.5 * Math.PI * rise * rise);
    }
    this.fourier = new Fourier(WINDOW);
    this.before = new Float32Array(HOP);
    this.after = new Float32Array(HOP);
    this.work = new Float32Array(WINDOW);
    this.loud = new Float32Array(ERB_BANDS);
    for (let i = 0; i < ERB_BANDS; i++) this.loud[i] = -60 + i * f(-30 / (ERB_BANDS - 1));
    this.size = new Float32Array(DEEP_BINS);
    const first = f(0.001), last = f(0.0001);
    for (let i = 0; i < DEEP_BINS; i++) this.size[i] = first + i * f((last - first) / (DEEP_BINS - 1));
  }

  spectrum(sound, from, apart, out) {
    const { work, before, window } = this;
    for (let i = 0; i < HOP; i++) {
      const v = sound[from + i * apart];
      work[i] = before[i] * window[i];
      work[HOP + i] = v * window[HOP + i];
      before[i] = v;
    }
    this.fourier.forward(work, out);
    const share = f(1 / WINDOW);
    for (let i = 0; i < out.length; i++) out[i] *= share;
  }

  features(spectrum, erb, erbAt, spec, realAt, imaginaryAt) {
    const { widths, loud, size } = this;
    let bin = 0;
    for (let b = 0; b < ERB_BANDS; b++) {
      const share = f(1 / widths[b]);
      let sum = 0;
      for (let n = 0; n < widths[b]; n++) {
        sum = f(sum + f(f(f(spectrum[2 * bin] * spectrum[2 * bin]) + f(spectrum[2 * bin + 1] * spectrum[2 * bin + 1])) * share));
        bin++;
      }
      const db = f(f(Math.log10(f(sum + f(1e-10)))) * 10);
      loud[b] = f(db * f(1 - KEEP)) + f(loud[b] * KEEP);
      erb[erbAt + b] = f(db - loud[b]) / 40;
    }
    for (let i = 0; i < DEEP_BINS; i++) {
      const re = spectrum[2 * i];
      const im = spectrum[2 * i + 1];
      size[i] = f(f(Math.sqrt(f(f(re * re) + f(im * im)))) * f(1 - KEEP)) + f(size[i] * KEEP);
      const by = f(Math.sqrt(size[i]));
      spec[realAt + i] = re / by;
      spec[imaginaryAt + i] = im / by;
    }
  }

  sound(spectrum, out, from, apart) {
    const { work, window, after } = this;
    this.fourier.backward(spectrum, work);
    for (let i = 0; i < HOP; i++) {
      out[from + i * apart] = work[i] * window[i] + after[i];
      after[i] = work[HOP + i] * window[HOP + i];
    }
  }
}

// DeepFilterNet 3 over pieces of `frames` x 10 ms. Everything it remembers goes on from piece to piece, so a file is
// cleaned in one single pass, however long it is. `networks` holds one set for every channel.
export class DeepFilterNet {
  constructor(networks, frames, closing = () => {}, howClean = () => {}) {
    this.networks = networks;
    this.channels = networks.length;
    this.frames = frames;
    this.closing = closing;
    this.howClean = howClean;
    this.hop = HOP * frames;
    this.delay = WINDOW - HOP + LOOK_AHEAD * HOP;
    this.widths = bands();
    this.ears = networks.map(() => new Ear(this.widths));
    // Spectra of the last four frames that were not silent, then those of this piece.
    this.spectra = networks.map(() => Array.from({ length: DEEP_ORDER - 1 + frames }, () => new Float32Array(2 * BINS)));
    this.erb = networks.map(() => new Float32Array(frames * ERB_BANDS));
    this.spec = networks.map(() => new Float32Array(2 * frames * DEEP_BINS));
    this.shaped = networks.map(() => new Float32Array(2 * BINS));
  }

  async process(piece) {
    const { channels, ears, spectra, erb, spec } = this;
    const out = new Float32Array(piece.length);
    const heard = this.heard(piece);
    const n = heard.length;
    if (n === 0) return out;

    const encoded = [], gains = [], filters = [];
    try {
      for (let c = 0; c < channels; c++) {
        for (let i = 0; i < n; i++) {
          const spectrum = spectra[c][DEEP_ORDER - 1 + i];
          ears[c].spectrum(piece, heard[i] * HOP * channels + c, channels, spectrum);
          ears[c].features(spectrum, erb[c], i * ERB_BANDS, spec[c], i * DEEP_BINS, (n + i) * DEEP_BINS);
        }
        encoded[c] = await this.networks[c].encode(erb[c], spec[c], n);
      }
      // The first channel decides for all which steps a frame needs, as in the original.
      const clean = encoded[0].clean;
      this.howClean(clean);
      const chosen = [];
      for (let i = 0; i < n; i++) if (clean[i] >= ONLY_NOISE_DB && clean[i] <= CLEAN_DB) chosen.push(i);
      if (chosen.length) for (let c = 0; c < channels; c++) {
        gains[c] = await encoded[c].gains(chosen);
        filters[c] = await encoded[c].filters(chosen);
      }
      // One mask for all channels, the most open one: that keeps the stereo picture still.
      const mask = gains[0];
      for (let c = 1; c < channels; c++) {
        const g = gains[c];
        if (g) for (let i = 0; i < g.length; i++) if (g[i] > mask[i]) mask[i] = g[i];
      }
      const place = new Int32Array(n).fill(-1);
      for (let i = 0; i < chosen.length; i++) place[chosen[i]] = i;
      for (let c = 0; c < channels; c++) this.finish(c, heard, clean, place, mask, filters[c], out);
    } finally {
      for (const e of encoded) e?.close();
    }
    return out;
  }

  // The frames that are not digital silence; the others stay silent and are not learned from.
  heard(piece) {
    const values = HOP * this.channels;
    const out = [];
    for (let k = 0; k < this.frames; k++) {
      let power = 0;
      for (let i = k * values; i < (k + 1) * values; i++) power = f(power + f(piece[i] * piece[i]));
      if (f(power / values) >= SILENCE) out.push(k);
    }
    return out;
  }

  finish(c, heard, clean, place, mask, filter, out) {
    const all = this.spectra[c];
    const spectrum = this.shaped[c];
    for (let i = 0; i < heard.length; i++) {
      spectrum.set(all[DEEP_ORDER - 1 + i - LOOK_AHEAD]);
      if (place[i] >= 0) {
        this.shape(spectrum, mask, place[i] * ERB_BANDS);
        this.deepFilter(all, i, filter, place[i] * DEEP_BINS * DEEP_ORDER * 2, spectrum);
      } else if (clean[i] < ONLY_NOISE_DB) {
        spectrum.fill(0);
      }
      this.ears[c].sound(spectrum, out, heard[i] * HOP * this.channels + c, this.channels);
    }
    // The last four spectra become the first ones of the next piece; the arrays only change places.
    for (let k = 0; k < DEEP_ORDER - 1; k++) {
      const last = all[heard.length + k];
      all[heard.length + k] = all[k];
      all[k] = last;
    }
  }

  shape(spectrum, mask, at) {
    let bin = 0;
    for (let b = 0; b < ERB_BANDS; b++) {
      const gain = mask[at + b];
      for (let n = 0; n < this.widths[b]; n++) {
        spectrum[2 * bin] *= gain;
        spectrum[2 * bin + 1] *= gain;
        bin++;
      }
    }
  }

  // The lowest 96 frequencies: a small filter over the last five frames instead of the mask.
  deepFilter(all, i, filter, at, out) {
    out.fill(0, 0, 2 * DEEP_BINS);
    for (let o = 0; o < DEEP_ORDER; o++) {
      const x = all[i + o];
      for (let bin = 0; bin < DEEP_BINS; bin++) {
        const k = at + 2 * (bin * DEEP_ORDER + o);
        const re = filter[k];
        const im = filter[k + 1];
        out[2 * bin] += x[2 * bin] * re - x[2 * bin + 1] * im;
        out[2 * bin + 1] += x[2 * bin] * im + x[2 * bin + 1] * re;
      }
    }
  }

  close() {
    for (const n of this.networks) n.close();
    this.closing();
  }
}
