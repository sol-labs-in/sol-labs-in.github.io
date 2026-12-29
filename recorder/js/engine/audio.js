// Sound delivered block by block. A source has sampleRate, channels, expectedFrames (or null), next() giving a
// Float32Array of whole frames (channels interleaved) or null at the end, perhaps as a promise, and close().
// Ports of Audio.kt, PieceCleaner.kt, Resampler.kt and OneVoice from Steps.kt of the app.

const view = (source, channels, next) => ({
  sampleRate: source.sampleRate,
  channels,
  expectedFrames: source.expectedFrames,
  next,
  close: () => source.close?.(),
});

// At most two channels: of surround sound, the first two.
export function stereo(source) {
  const n = source.channels;
  if (n <= 2) return source;
  return view(source, 2, async () => {
    const block = await source.next();
    if (!block) return null;
    const out = new Float32Array(block.length / n * 2);
    for (let i = 0; i < out.length; i++) out[i] = block[(i >> 1) * n + i % 2];
    return out;
  });
}

export class SidesDiffer extends Error {
  constructor() { super('the sides differ'); }
}

// One of two equal sides. The first moment they differ by more than -50 dB, it gives up.
export function oneVoice(source) {
  let difference = 0, loudness = 0, counted = 0;
  const n = source.channels;
  return view(source, 1, async () => {
    const block = await source.next();
    if (!block) return null;
    if (n === 1) return block;
    const out = new Float32Array(block.length / n);
    for (let i = 0; i < out.length; i++) {
      const a = block[i * n];
      const b = block[i * n + 1];
      out[i] = (a + b) / 2;
      difference += (a - b) * (a - b);
      loudness += a * a;
    }
    counted += out.length;
    if (counted >= (source.sampleRate >> 2)) { // judged in quarter seconds, so that a short stereo sound is noticed too
      if (difference > loudness * 1e-5 && difference / counted > 1e-9) throw new SidesDiffer();
      difference = 0;
      loudness = 0;
      counted = 0;
    }
    return out;
  });
}

// Runs a piece filter (hop, delay, process, close) over sound of any length; what comes out is exactly as long and
// as early as what went in.
export function pieceCleaned(input, filter) {
  const channels = input.channels;
  const piece = new Float32Array(filter.hop * channels);
  let filled = 0;
  let received = 0; // frames
  let given = 0;
  let late = filter.delay;
  let ended = false;

  async function run(out, made) {
    const clean = await filter.process(piece);
    filled = 0;
    const skip = Math.min(late, filter.hop);
    late -= skip;
    out.set(clean.subarray(skip * channels), made);
    return made + clean.length - skip * channels;
  }

  async function pieces(block) {
    received += block.length / channels;
    const out = new Float32Array(Math.floor((filled + block.length) / piece.length) * piece.length);
    let made = 0, at = 0;
    while (at < block.length) {
      const n = Math.min(piece.length - filled, block.length - at);
      piece.set(block.subarray(at, at + n), filled);
      filled += n;
      at += n;
      if (filled === piece.length) made = await run(out, made);
    }
    given += made / channels;
    return out.subarray(0, made);
  }

  // Pushes the last sound out with silence.
  async function end() {
    ended = true;
    const missing = (received - given) * channels;
    const out = new Float32Array(missing + piece.length);
    let made = 0;
    while (made < missing) {
      piece.fill(0, filled);
      made = await run(out, made);
    }
    return out.subarray(0, missing);
  }

  return {
    sampleRate: input.sampleRate,
    channels,
    expectedFrames: input.expectedFrames,
    async next() {
      while (!ended) {
        const block = await input.next();
        const out = block ? await pieces(block) : await end();
        if (out.length) return out;
      }
      return null;
    },
    close() {
      filter.close();
      input.close?.();
    },
  };
}

const ZERO_CROSSINGS = 16;
const BETA = 8;
const gcd = (a, b) => b === 0 ? a : gcd(b, a % b);

function bessel0(x) {
  let term = 1, sum = 1;
  for (let k = 1; k <= 30; k++) {
    term *= (x / (2 * k)) * (x / (2 * k));
    sum += term;
  }
  return sum;
}

// The same sound at `rate`; untouched if it already has it. Streaming windowed-sinc (Kaiser): output frame n sits
// exactly at input time n * in / out, counted in whole numbers, so long files do not drift and nothing is delayed.
export function resampled(source, rate) {
  if (source.sampleRate === rate) return source;
  const channels = source.channels;
  const g = gcd(source.sampleRate, rate);
  const step = source.sampleRate / g;
  const phases = rate / g;
  const cutoff = 0.95 * Math.min(1, rate / source.sampleRate); // of the input Nyquist
  const half = Math.ceil(ZERO_CROSSINGS / cutoff);
  const table = [];
  for (let phase = 0; phase < phases; phase++) {
    const row = new Float64Array(2 * half);
    let gain = 0;
    for (let tap = 0; tap < 2 * half; tap++) {
      const x = (tap - half + 1) - phase / phases; // distance from the output instant
      const w = x / half;
      if (Math.abs(w) < 1) {
        const s = x === 0 ? 1 : Math.sin(Math.PI * cutoff * x) / (Math.PI * cutoff * x);
        row[tap] = cutoff * s * bessel0(BETA * Math.sqrt(1 - w * w)) / bessel0(BETA);
      }
      gain += row[tap];
    }
    table.push(Float32Array.from(row, v => v / gain));
  }

  let buffer = new Float32Array(0);
  let held = 0, bufferStart = 0, received = 0, produced = 0, ended = false;

  function take(block) {
    if (!block) { ended = true; return; }
    if (held + block.length > buffer.length) {
      const more = new Float32Array(Math.max(buffer.length * 2, held + block.length));
      more.set(buffer.subarray(0, held));
      buffer = more;
    }
    buffer.set(block, held);
    held += block.length;
    received += block.length / channels;
  }

  function drain() {
    const total = Math.floor((received * phases + step - 1) / step); // outputs inside the input seen so far
    const out = new Float32Array(Math.max(0, total - produced) * channels);
    let n = 0;
    while (produced < total) {
      const position = produced * step;
      const index = Math.floor(position / phases);
      if (!ended && index + half >= received) break;
      const row = table[position % phases];
      const first = index - half + 1;
      const from = Math.max(0, -first);
      const to = Math.min(row.length, received - first);
      const start = (first + from - bufferStart) * channels;
      for (let c = 0; c < channels; c++) {
        let sum = 0;
        let at = start + c;
        for (let tap = from; tap < to; tap++) {
          sum += row[tap] * buffer[at];
          at += channels;
        }
        out[n++] = sum;
      }
      produced++;
    }
    const keepFrom = Math.max(bufferStart, Math.floor(produced * step / phases) - half);
    const drop = Math.min(keepFrom - bufferStart, Math.floor(held / channels));
    if (drop > 0) {
      buffer.copyWithin(0, drop * channels, held);
      held -= drop * channels;
      bufferStart += drop;
    }
    return out.subarray(0, n);
  }

  return {
    sampleRate: rate,
    channels,
    expectedFrames: source.expectedFrames == null ? null : Math.floor(source.expectedFrames * rate / source.sampleRate),
    async next() {
      for (;;) {
        const out = drain();
        if (out.length) return out;
        if (ended) return null;
        // A good handful of input at a time: small blocks would mean moving the buffer all the time.
        const until = received + Math.floor(source.sampleRate / 5);
        while (!ended && received < until) take(await source.next());
      }
    },
    close: () => source.close?.(),
  };
}
