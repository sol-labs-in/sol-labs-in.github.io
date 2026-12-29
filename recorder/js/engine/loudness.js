// Even loudness, port of the app's Loudness.kt: a finished recording is brought to one loudness with a single gain for
// the whole file, and a limiter keeps the few peaks above the ceiling in check. No equaliser, no compressor.
import { TUNING } from './tuning.js';

export const ratio = decibels => Math.pow(10, decibels / 20);

// One second-order filter over one channel.
class Biquad {
  constructor(b0, b1, b2, a1, a2) {
    Object.assign(this, { b0, b1, b2, a1, a2, z1: 0, z2: 0 });
  }
  next(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

// The ear's weighting of ITU-R BS.1770: a shelf for the head, then a high pass; for any sample rate.
function shelf(rate) {
  const k = Math.tan(Math.PI * 1681.974450955533 / rate);
  const q = 0.7071752369554196;
  const vh = Math.pow(10, 3.999843853973347 / 20);
  const vb = Math.pow(vh, 0.4996667741545416);
  const a0 = 1 + k / q + k * k;
  return new Biquad((vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0);
}

function highPass(rate) {
  const k = Math.tan(Math.PI * 38.13547087602444 / rate);
  const q = 0.5003270373238773;
  const a0 = 1 + k / q + k * k;
  return new Biquad(1, -2, 1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0);
}

const lufs = power => -0.691 + 10 * Math.log10(Math.max(power, 1e-12));
const average = list => list.reduce((a, b) => a + b, 0) / list.length;

// Integrated loudness of EBU R 128 in LUFS. One channel counts as the two equal sides it becomes in the saved file.
export class LoudnessMeter {
  constructor(sampleRate, channels) {
    this.channels = channels;
    this.shelves = Array.from({ length: channels }, () => shelf(sampleRate));
    this.passes = Array.from({ length: channels }, () => highPass(sampleRate));
    this.tenth = Math.floor(sampleRate / 10);
    this.sides = channels === 1 ? 2 : 1;
    this.tenths = []; // power of every 100 ms
    this.sum = 0;
    this.filled = 0;
  }

  add(block) {
    let i = 0;
    while (i < block.length) {
      for (let c = 0; c < this.channels; c++) {
        const v = this.passes[c].next(this.shelves[c].next(block[i++]));
        this.sum += v * v;
      }
      if (++this.filled === this.tenth) {
        this.tenths.push(this.sum * this.sides / this.tenth);
        this.sum = 0;
        this.filled = 0;
      }
    }
  }

  // Null for silence. Less than 400 ms of sound is judged as a whole.
  loudness() {
    const t = this.tenths;
    const count = t.length;
    let blocks;
    if (count >= 4) {
      blocks = new Array(count - 3);
      for (let i = 0; i < count - 3; i++) blocks[i] = (t[i] + t[i + 1] + t[i + 2] + t[i + 3]) / 4;
    } else if (count > 0) blocks = [average(t)];
    else if (this.filled > 0) blocks = [this.sum * this.sides / this.filled];
    else return null;
    const loud = blocks.filter(p => lufs(p) > -70);
    if (!loud.length) return null;
    const gate = lufs(average(loud)) - 10;
    return lufs(average(loud.filter(p => lufs(p) > gate)));
  }

  // The level that is reached in the loudest three hundredths of the time: a voice, but not a clap now and then.
  loudParts() {
    if (!this.tenths.length) return this.loudness();
    const sorted = Float64Array.from(this.tenths).sort();
    const l = lufs(sorted[Math.floor(sorted.length * 0.97)]);
    return l > -70 ? l : null;
  }
}

const TAPS = 16;
const NEXT = TAPS / 2; // so many samples after a place are needed to know the sound between it and the next one
const f = Math.fround;

// The sound at a quarter, a half and three quarters of the way from one sample to the next.
const between = [0, 1, 2].map(phase => {
  const row = new Float64Array(TAPS);
  let whole = 0;
  for (let tap = 0; tap < TAPS; tap++) {
    const x = tap - (NEXT - 1) - (phase + 1) / 4;
    row[tap] = Math.sin(Math.PI * x) / (Math.PI * x) * (0.5 + 0.5 * Math.cos(Math.PI * x / (NEXT + 0.5)));
    whole += row[tap];
  }
  return Float32Array.from(row, v => v / whole);
});

// Multiplies the sound by `gain` and turns down, for a few milliseconds and without a step, whatever would rise above
// `ceiling`, also between two samples. Gives every sample back in its own place.
export class PeakLimiter {
  constructor(sampleRate, channels, gain, ceiling) {
    this.channels = channels;
    this.gain = f(gain);
    this.ceiling = f(ceiling);
    this.ahead = Math.floor(sampleRate * 5 / 1000); // the gain begins to fall this long before a peak
    this.release = Math.exp(-1 / (sampleRate * 0.08));
    // Already multiplied; the frames before `settled` have been looked at, those before `given` handed out.
    this.line = new Float32Array(0);
    this.held = 0;
    this.settled = 0;
    this.given = 0;
    this.lows = new Float32Array(this.ahead + 1); // a falling-minimum queue: gains and the frames they belong to
    this.places = new Float64Array(this.ahead + 1);
    this.first = 0;
    this.queued = 0;
    this.steps = new Float32Array(this.ahead).fill(1); // the last gains, averaged so that they never jump
    this.stepAt = 0;
    this.total = this.ahead;
    this.level = 1;
    this.frame = 0;
    this.calm = this.ahead + 1; // frames since something was too loud
  }

  next(block) {
    const { channels } = this;
    const n = block.length / channels;
    const keep = Math.max(0, Math.min(this.given, this.settled - NEXT));
    this.line.copyWithin(0, keep * channels, this.held * channels);
    this.held -= keep;
    this.settled -= keep;
    this.given -= keep;
    if ((this.held + n) * channels > this.line.length) {
      const more = new Float32Array((this.held + n) * channels * 2);
      more.set(this.line.subarray(0, this.held * channels));
      this.line = more;
    }
    const at = this.held * channels;
    for (let i = 0; i < n * channels; i++) this.line[at + i] = block[i] * this.gain;
    this.held += n;
    return this.give(this.held - NEXT);
  }

  // The end of the sound, which was still waiting.
  end() {
    return this.next(new Float32Array((this.ahead + NEXT) * this.channels));
  }

  give(until) {
    const { channels, ahead } = this;
    const out = new Float32Array(Math.max(0, until - ahead - this.given) * channels);
    let to = 0;
    while (this.settled < until) {
      // As long as nothing is too loud and nothing has been lately, whole stretches are only copied.
      let n = 0;
      const most = until - this.settled;
      if (this.calm > ahead) {
        while (n < most && this.peak(this.settled + n) <= this.ceiling) n++;
        this.settled += n;
        this.frame += n;
        const copied = Math.max(0, this.settled - ahead - this.given);
        out.set(this.line.subarray(this.given * channels, (this.given + copied) * channels), to);
        to += copied * channels;
        this.given += copied;
        if (n === most) break;
      }
      to = this.step(out, to);
    }
    return out;
  }

  // One frame with everything there is to it.
  step(out, from) {
    const { channels, ahead, lows, places, steps } = this;
    let to = from;
    const peak = this.peak(this.settled);
    const wanted = peak > this.ceiling ? f(this.ceiling / peak) : 1;
    this.calm = wanted < 1 ? 0 : this.calm + 1;
    if (this.queued > 0 && places[this.first] < this.frame - ahead) {
      this.first = (this.first + 1) % lows.length;
      this.queued--;
    }
    while (this.queued > 0 && lows[(this.first + this.queued - 1) % lows.length] >= wanted) this.queued--;
    lows[(this.first + this.queued) % lows.length] = wanted;
    places[(this.first + this.queued) % lows.length] = this.frame;
    this.queued++;
    const low = lows[this.first];
    this.level = low < this.level ? low : low + (this.level - low) * this.release;
    this.total += f(this.level) - steps[this.stepAt];
    steps[this.stepAt] = this.level;
    if (++this.stepAt === ahead) this.stepAt = 0;
    this.settled++;
    this.frame++;
    if (this.settled > ahead + this.given) {
      const by = f(Math.min(1, this.total / ahead));
      for (let c = 0; c < channels; c++) out[to++] = this.line[this.given * channels + c] * by;
      this.given++;
    }
    if (this.calm > ahead) {
      if (this.level < 0.9999) this.calm = ahead; // still letting go
      else { // back to normal: from here on it only copies
        this.queued = 0;
        this.level = 1;
        steps.fill(1);
        this.total = ahead;
      }
    }
    return to;
  }

  // The highest level of frame `at` and on the ways to its two neighbours.
  peak(at) {
    const { channels, line, ceiling } = this;
    let most = 0;
    for (let c = 0; c < channels; c++) {
      const here = at * channels + c;
      const now = Math.abs(line[here]);
      if (now > most) most = now;
      for (let side = 0; side <= 1; side++) { // the way that ends here, and the one that begins here
        const start = at - NEXT + side;
        if (start < 0) continue;
        const other = Math.abs(line[here + (side === 0 ? -channels : channels)]);
        if (now + other < ceiling) continue; // too quiet to get there between two samples
        for (const row of between) {
          let sum = 0;
          let k = start * channels + c;
          for (let tap = 0; tap < TAPS; tap++) {
            sum += row[tap] * line[k];
            k += channels;
          }
          if (Math.abs(sum) > most) most = f(Math.abs(sum));
        }
      }
    }
    return most;
  }
}

// Tells whether somebody speaks in a recording: cleaning takes a voice away hardly at all, noise and music almost
// wholly. It stands before the cleaner and only listens.
export class VoiceJudge {
  constructor() {
    this.meter = new LoudnessMeter(48000, 1);
    this.clear = 0;
  }

  listen(input) {
    const meter = this.meter = new LoudnessMeter(input.sampleRate, input.channels);
    this.clear = 0;
    return {
      sampleRate: input.sampleRate,
      channels: input.channels,
      expectedFrames: input.expectedFrames,
      async next() {
        const block = await input.next();
        if (block) meter.add(block);
        return block;
      },
      close: () => input.close?.(),
    };
  }

  // What the cleaning network says about every 10 ms, in dB.
  hear(cleanDb) {
    for (let i = 0; i < cleanDb.length; i++) if (cleanDb[i] > TUNING.VOICE_DB) this.clear++;
  }

  // `cleaned`: the loudness after cleaning, once everything has been heard.
  spoken(cleaned) {
    const original = this.meter.loudness();
    return this.clear / 100 >= TUNING.VOICE_CLEAR_SECONDS || (original !== null && original - cleaned <= TUNING.VOICE_LOSES_DB);
  }
}

// How loud a sound is before anything happens to it, and by how much a quiet one is lifted before it is cleaned
// (the cleaning network takes a very quiet voice for noise and removes it whole). Hears the whole sound and closes it.
export async function measure(sound) {
  const meter = new LoudnessMeter(sound.sampleRate, sound.channels);
  try {
    for (;;) {
      const block = await sound.next();
      if (!block) break;
      meter.add(block);
    }
  } finally {
    sound.close?.();
  }
  const loudness = meter.loudness();
  const loudParts = meter.loudParts();
  const liftDb = loudness === null || loudParts === null ? 0
    : Math.min(Math.max(Math.min(TUNING.CLEAN_HEARS_LUFS - loudParts, TUNING.CLEAN_MOST_LUFS - loudness), 0), TUNING.LOUDER_MOST_DB);
  return { loudness, loudParts, liftDb };
}

// Everything louder by `db`.
export function lifted(input, db) {
  const by = f(ratio(db));
  return {
    sampleRate: input.sampleRate,
    channels: input.channels,
    expectedFrames: input.expectedFrames,
    async next() {
      const block = await input.next();
      if (!block) return null;
      const out = new Float32Array(block.length);
      for (let i = 0; i < block.length; i++) out[i] = block[i] * by;
      return out;
    },
    close: () => input.close?.(),
  };
}
