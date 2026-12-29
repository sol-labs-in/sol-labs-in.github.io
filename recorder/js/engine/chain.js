// From a recording to its clean sound, as the recorder app does it (CleanUp.kt, Steps.kt, EvenSink in Loudness.kt):
// measure > lift a quiet one > clean > ONE gain for the whole file to -16 LUFS with a limiter > the sink.
import { TUNING } from './tuning.js';
import { DeepFilterNet, STUDIO_RATE } from './dfn.js';
import { oneVoice, stereo, pieceCleaned, resampled, SidesDiffer } from './audio.js';
import { LoudnessMeter, PeakLimiter, VoiceJudge, measure, lifted, ratio } from './loudness.js';

export class Cancelled extends Error {
  constructor() { super('cancelled'); }
}

// The noise taken out of `audio` (at 48 kHz) and nothing else.
export function cleaned(audio, nets, heard = () => {}) {
  const networks = Array.from({ length: audio.channels }, () => nets.channel());
  return pieceCleaned(audio, new DeepFilterNet(networks, TUNING.CLEAN_STEPS, () => {}, heard));
}

// Stands before another sink and gives it the whole sound at an even loudness. How loud a file is shows only at its
// end, so the sound waits on a shelf until then.
function evenSink(sink, waiting, liftDb, spoken, told) {
  let rate = 0, channels = 1, frames = 0, highest = 0, meter = null;

  async function limited(db, each) {
    const limiter = new PeakLimiter(rate, channels, ratio(db), ratio(TUNING.PEAK_DBTP - TUNING.PEAK_SPARE_DB));
    await waiting.read(async block => {
      const out = limiter.next(block);
      if (out.length) await each(out);
    });
    const rest = limiter.end();
    if (rest.length) await each(rest);
  }

  return {
    async begin(sampleRate, count) {
      rate = sampleRate;
      channels = count;
      meter = new LoudnessMeter(rate, channels);
    },
    append(block) {
      meter.add(block);
      for (let i = 0; i < block.length; i++) if (Math.abs(block[i]) > highest) highest = Math.abs(block[i]);
      frames += block.length / channels;
      waiting.append(block);
    },
    async finish(progress) {
      const before = meter.loudness();
      const voice = before !== null && spoken(before);
      const most = (voice ? TUNING.LOUDER_MOST_DB : 0) - liftDb;
      let db = before === null ? -liftDb : Math.min(TUNING.LOUDNESS_LUFS - before, most);
      let after = before === null ? null : before + db;
      // Where the limiter has much to do it costs loudness; the gain makes up for that, measured, not guessed.
      let tries = 0;
      while (before !== null && highest * ratio(db) > ratio(TUNING.PEAK_DBTP - TUNING.PEAK_SPARE_DB) && tries < 4) {
        const heard = new LoudnessMeter(rate, channels);
        await limited(db, b => heard.add(b));
        const now = heard.loudness();
        if (now === null) break;
        after = now;
        const missing = TUNING.LOUDNESS_LUFS - after;
        tries++;
        if (Math.abs(missing) < 0.1 || (db >= most && missing > 0)) break;
        db = Math.min(db + missing, most);
      }
      await sink.begin(rate, channels);
      let done = 0, last = 0;
      await limited(db, async b => {
        await sink.append(b);
        done += b.length / channels;
        const now = performance.now();
        if (now - last >= 50) {
          last = now;
          progress(done / Math.max(1, frames));
        }
      });
      const result = await sink.finish();
      waiting.delete();
      told({ before, voice, liftDb, gainDb: db, after });
      return result;
    },
    async abort() {
      await sink.abort?.();
      waiting.delete();
    },
  };
}

// open(): the recording's sound from its beginning, anew every time. shelf(): a place for the clean sound to wait.
// sink(): { begin(rate, channels), append(block), finish(), abort() }. progress(0..1). cancelled(): true ends it.
export async function cleanUp({ open, nets, shelf, sink, progress = () => {}, cancelled = () => false }) {
  const check = () => { if (cancelled()) throw new Cancelled(); };
  const stoppable = sound => ({ ...sound, next: () => { check(); return sound.next(); }, close: () => sound.close?.() });
  const measured = await measure(stoppable(await open()));

  let told = null;
  async function clean(sound) {
    const judge = new VoiceJudge();
    let audio = sound;
    const into = evenSink(await sink(), await shelf(), measured.liftDb, l => judge.spoken(l), t => { told = t; });
    let finished = false;
    try {
      audio = lifted(resampled(audio, STUDIO_RATE), measured.liftDb);
      audio = judge.listen(audio);
      audio = cleaned(audio, nets, c => judge.hear(c));
      await into.begin(audio.sampleRate, audio.channels);
      const whole = sound.expectedFrames ? sound.expectedFrames / sound.sampleRate * audio.sampleRate : audio.sampleRate * 600;
      let frames = 0;
      progress(0);
      for (;;) {
        check();
        const block = await audio.next();
        if (!block) break;
        into.append(block);
        frames += block.length / audio.channels;
        progress(Math.min(1, frames / whole) * (1 - TUNING.EVEN_SHARE));
      }
      if (!frames) throw new Error('NO_SOUND');
      const result = await into.finish(part => { check(); progress(1 - TUNING.EVEN_SHARE + TUNING.EVEN_SHARE * part); });
      finished = true;
      progress(1);
      return { result, frames, channels: audio.channels };
    } finally {
      audio.close?.();
      if (!finished) await into.abort();
    }
  }

  let done;
  try {
    done = await clean(oneVoice(await open()));
  } catch (e) {
    if (!(e instanceof SidesDiffer)) throw e;
    done = await clean(stereo(await open()));
  }
  return { ...done, loudness: told };
}
