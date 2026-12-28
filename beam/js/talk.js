// Port of core/Talk.kt. The receiver's side of the talk (Talker: what to chirp, and when) and the sender's (Conductor:
// which speed to show). The reasons behind the rules stand in the app's file.
import { Tuning } from './tuning.js';
import { Chirp } from './chirp.js';
import { Says } from './says.js';

const INF = 2147483647; // no ceiling
const now_ = () => Math.floor(performance.now());

/** What one picture told. */
export function seen(hadBlips, shown, got, says, speeds, mixed, pixelsADot) {
  return { hadBlips, shown, got, says, speeds, mixed, pixelsADot };
}

export class Talker {
  constructor(clock = now_) {
    this.clock = clock;
    this.now = null;
    this.looked = 0; // all pictures, and those with a blip in them
    this.pictures = 0;
    this.mixed = 0;
    this.pixels = null;
    this.lastSeen = 0;
    this.saidSeen = false;
    this.from = null; // the measuring since then
    this.steady = 0.0; // blips a second that came in before a step was tried
    this.wish = null;
    this.tried = null;
    this.triedLast = null;
    this.need = Tuning.PIXELS_A_DOT;
    this.ceiling = INF;
    this.ceilingUntil = 0;
    this.ceilingPixels = 0.0;
    this.failures = new Map();
    this.proven = -1;
    this.provenPixels = 0.0;
    this.poor = 0;
    this.place = 0;
    this.placed = [-1, -1, -1, -1];
    this.full = -1;
    this.noShiftUntil = -Infinity;
    this.blindAt = null;
    this.blindAsks = 0;
    this.done = 0;
    this.doneAt = null;
    this.settled = -1;
  }

  picture(s) {
    this.now = s;
    this.looked++;
    if (!s.hadBlips) return;
    const t = this.clock();
    this.lastSeen = t;
    this.blindAsks = 0;
    this.pictures++;
    if (s.mixed) this.mixed++;
    if (s.pixelsADot !== null) this.pixels = this.pixels === null ? s.pixelsADot : this.pixels + 0.2 * (s.pixelsADot - this.pixels);
    if (s.says && !s.says.trial && s.says.step === this.proven) this.settled = this.proven;
    const w = this.wish;
    if (w && w.what === Chirp.JUMP && s.says && s.says.trial && s.says.step === w.value) {
      const here = this.mark(t, s);
      if (!this.tried) this.tried = here;
      this.triedLast = here;
    }
  }

  mark(t, s) {
    return { at: t, shown: s.shown, got: s.got, pictures: this.pictures, mixed: this.mixed, looked: this.looked };
  }

  /** The lens is moving: what comes in now tells nothing about the speed. */
  disturbed() { this.from = null; }

  get trying() { return this.wish?.what === Chirp.JUMP; }

  /** The speed this side asked to keep is what comes in now. Only for the screen. */
  get held() {
    const says = this.now?.says;
    if (!says) return false;
    return this.settled >= 0 && (says.trial || says.step === this.settled) && this.clock() - this.lastSeen <= Tuning.BLIND_AFTER_MS;
  }

  /** What to chirp now ({what, value}), or null. [percent] 0 to 100; [arrived] = the file is here and exact. */
  next(percent, arrived) {
    const t = this.clock();
    const s = this.now;
    if (arrived) {
      if (s?.says?.heard === Says.echo(Chirp.DONE, 100)) return null; // it knows
      if (this.done >= Tuning.DONE_TIMES || (this.doneAt !== null && t - this.doneAt < Tuning.DONE_APART_MS)) return null;
      this.done++;
      this.doneAt = t;
      return { what: Chirp.DONE, value: 100 };
    }
    if (!s || this.pictures === 0) return null;
    if (!this.saidSeen) {
      this.saidSeen = true;
      return { what: Chirp.SEEN, value: 0 };
    }
    const waiting = this.wish;
    if (waiting) {
      const answer = this.answered(waiting, s, t);
      if (answer) return answer;
      if (this.wish) return null; // the sender must be able to hear the next word at once
    }
    if (t - this.lastSeen > Tuning.BLIND_AFTER_MS) { // it saw something once and now nothing any more
      this.from = null;
      if (this.blindAsks >= Tuning.BLIND_ASKS || (this.blindAt !== null && t - this.blindAt < Tuning.BLIND_EVERY_MS)) return null;
      this.blindAsks++;
      this.blindAt = t;
      return { what: Chirp.COARSER, value: 0 };
    }
    const judged = this.judge(s, t);
    if (judged) return judged;
    // A wish is about to come: a word now would only make it wait.
    const since = this.from;
    const at = s.says?.step;
    if (since && at !== undefined && t - since.at >= Tuning.JUDGE_MS - Tuning.HOLD_TONGUE_MS && at < Math.min(s.speeds.length - 1, this.ceiling - 1)) return null;
    return { what: Chirp.PERCENT, value: Math.min(100, Math.max(0, percent)) };
  }

  say(what, value, t, s, times = 1) {
    this.wish = { what, value, at: t, count: s.says?.count ?? 0, times };
    this.tried = null;
    this.triedLast = null;
    this.from = null;
    return { what, value };
  }

  /** Looks whether the sender did what was asked. A new word, or null; wish = null once the matter is settled. */
  answered(w, s, t) {
    const says = s.says;
    const heard = !!says && says.heard === Says.echo(w.what, w.value) && says.count !== w.count;
    if (w.what === Chirp.JUMP) {
      const a = this.tried;
      const b = this.triedLast;
      if (a && b) {
        const over = !says || !says.trial || says.step !== w.value || t - this.lastSeen > Tuning.DARK_MS;
        if (!over && b.at - a.at < Tuning.TRY_ENOUGH_MS) return null;
        const caught = (b.got - a.got) * 1000.0 / Math.max(b.at - a.at, Math.trunc(Tuning.TRY_ENOUGH_MS / 2));
        // Torn pictures cost a row, whatever the dots: that is repaired later by a shift.
        const torn = b.mixed - a.mixed > Math.trunc((b.pictures - a.pictures) / 2);
        this.placed.fill(-1);
        if (caught >= this.steady * (torn ? Tuning.GOOD_ENOUGH_TORN : 1.0)) {
          // More than before, but hardly half of it is read: larger dots may well bring still more.
          const it = s.speeds[w.value];
          let larger = null;
          if (it && !torn && !(caught > 0.5 * it.blipsASecond)) {
            for (let i = w.value - 1; i >= 0; i--) {
              const r = s.speeds[i];
              if (r.dot > it.dot && r.blipsASecond * 0.95 > caught * 1.1) {
                larger = i;
                break;
              }
            }
          }
          if (larger !== null) {
            this.failed(w.value, t);
            return this.say(Chirp.JUMP, larger, t, s);
          }
          const p = this.pixelsAt(w.value);
          if (p !== null) this.need = Math.min(this.need, p);
          if (w.value >= this.ceiling) this.ceiling = INF;
          this.proven = w.value;
          this.provenPixels = this.pixelsAt(w.value) ?? 0.0;
          return this.say(Chirp.KEEP, w.value, t, s);
        }
        return this.failed(w.value, t);
      }
      // The sender has heard it and is back, and nothing was read meanwhile: far too fine.
      if (heard && !(says.trial && says.step === w.value)) {
        if (says.step === w.value) this.wish = null;
        else return this.failed(w.value, t);
        return null;
      }
    } else if (w.what === Chirp.KEEP) {
      if (says && says.step === w.value && !says.trial) {
        this.wish = null;
        return null;
      }
    } else if (heard) {
      this.wish = null;
      return null;
    }
    if (t - w.at < Tuning.UNHEARD_MS) return null;
    if (w.times < Tuning.SAY_TIMES) return this.say(w.what, w.value, t, s, w.times + 1);
    this.wish = null; // nobody listens; later perhaps
    this.ceiling = Math.min(this.ceiling, (says?.step ?? 0) + 1);
    this.ceilingUntil = t + Tuning.FULL_FOR_MS;
    return null;
  }

  failed(step, t) {
    this.wish = null;
    this.from = null;
    const p = this.pixelsAt(step);
    if (p !== null) this.need = Math.max(this.need, Math.min(p * 1.1, Tuning.PIXELS_A_DOT_MOST));
    this.ceiling = step;
    // What was good once fails for a passing reason; else the first time it is tried again soon, then locked.
    const times = (this.failures.get(step) ?? 0) + 1;
    this.failures.set(step, times);
    this.ceilingUntil = t + (step <= this.proven ? Tuning.AGAIN_MS : times === 1 ? Tuning.SECOND_TRY_MS : Tuning.PEEK_MS);
    this.ceilingPixels = step <= this.proven ? 0.0 : this.pixelsAt(step) ?? 0.0;
    return null;
  }

  /** Camera pixels a dot of [step] would get from here. */
  pixelsAt(step) {
    const s = this.now;
    if (!s) return null;
    const dot = s.says?.dot;
    const p = this.pixels;
    const there = s.speeds[step];
    if (dot === undefined || p === null || !there) return null;
    return dot > 0 ? p * there.dot / dot : null;
  }

  /** Measures, and asks for something else if that promises more. */
  judge(s, t) {
    const since = this.from;
    if (!since) {
      this.from = this.mark(t, s);
      return null;
    }
    if (t - since.at < Tuning.JUDGE_MS) return null;
    this.from = null;
    const says = s.says;
    if (!says) return null;
    const offered = s.shown - since.shown;
    if (offered <= 0 || says.trial) return null;
    const ms = t - since.at;
    const part = Math.min((s.got - since.got) / offered, 1.0);
    this.steady = (s.got - since.got) * 1000 / ms;
    const torn = this.mixed - since.mixed > Math.trunc((this.pictures - since.pictures) / 2) && this.pictures > since.pictures;
    const at = says.step;
    const speed = s.speeds[at];

    if (part >= Tuning.TORN_BELOW) {
      this.full = at;
      this.placed.fill(-1);
    }
    // Every few pictures nothing at all can be read: the lens or the hand, and says nothing about speeds.
    const blurred = this.pictures - since.pictures < Tuning.CLEAR_ENOUGH * (this.looked - since.looked);

    // Far less comes in than a safer speed would bring.
    let safer = null;
    for (let i = at - 1; i >= 0; i--) {
      const it = s.speeds[i];
      if (it && it.dot > (speed?.dot ?? 0) && it.blipsASecond * 0.95 > this.steady * 1.2) {
        safer = i;
        break;
      }
    }
    this.poor = part < 0.6 && safer !== null && !torn ? this.poor + 1 : 0;
    // Half of one screen and half of the next in most pictures: that is the timing, and larger dots don't cure it. The
    // shift comes first; only when all places were tried, a safer speed. A round that has begun is finished: in one of
    // the places a row is lost without a picture looking torn.
    const round = this.placed.some(v => v >= 0) && !blurred;
    if ((torn || round) && part < Tuning.ASK_COARSER_BELOW) {
      const shift = this.retime(true, part, at, speed, t, s);
      if (shift) return shift;
    }
    if (this.poor >= 2 || part < Tuning.ASK_COARSER_BELOW) {
      this.poor = 0;
      this.ceiling = at;
      // It was good before: a shaking hand, most likely. Soon it may be so again.
      this.ceilingUntil = t + (at <= this.proven ? Tuning.AGAIN_MS : Tuning.FULL_FOR_MS);
      this.ceilingPixels = at <= this.proven ? 0.0 : this.pixelsAt(at) ?? 0.0;
      return this.say(Chirp.JUMP_DOWN, safer ?? Math.max(at - 1, 0), t, s);
    }
    if (blurred) return null;
    if (part >= Tuning.ASK_FINER_ABOVE) {
      const b = this.bolder(s, t, at);
      if (b) return b;
    }
    // The climb comes first: a row lost to the timing costs the same at every speed.
    return this.retime(torn, part, at, speed, t, s);
  }

  bolder(s, t, at) {
    const top = s.speeds.length - 1;
    // What failed is tried again when the camera has come nearer; else only at the long intervals set in failed().
    const nearer = this.ceiling <= top ? this.pixelsAt(this.ceiling) : null;
    const moved = nearer !== null && this.ceilingPixels > 0 && nearer > this.ceilingPixels * Tuning.NEARER;
    if (moved) this.failures.clear();
    if (moved || t >= this.ceilingUntil) this.ceiling = INF;
    // Back from a bad moment, as near as before: straight to what was good.
    if (this.ceiling > this.proven && this.proven >= at + 1 && this.proven <= top) {
      const p = this.pixelsAt(this.proven);
      if (p !== null && p >= this.provenPixels * 0.95) return this.say(Chirp.JUMP, this.proven, t, s);
    }
    let best = at + 1;
    for (let i = top; i >= at + 1; i--) {
      const p = this.pixelsAt(i);
      if (p !== null && p >= this.need) {
        best = i;
        break;
      }
    }
    // Between what works and what failed: the middle.
    const to = this.ceiling <= top ? Math.min(best, Math.trunc((at + this.ceiling + 1) / 2), this.ceiling - 1) : Math.min(best, top);
    return to > at ? this.say(Chirp.JUMP, to, t, s) : null;
  }

  /** A row of codes is lost in every picture: asks the sender to move its screens against the camera's pictures. */
  retime(torn, part, at, speed, t, s) {
    if (part < Tuning.TORN_BELOW && (torn || (at === this.full && part > 0.35) || this.placed.some(v => v >= 0)) &&
      (speed?.perSecond ?? 0) >= 25 && t >= this.noShiftUntil) {
      // The screens can stand in four places against the pictures: go through them, then to the best one.
      this.placed[this.place] = part;
      const next = [1, 2, 3].find(i => this.placed[(this.place + i) % 4] < 0);
      let by = next;
      if (by === undefined) {
        let most = 0;
        for (let i = 1; i < 4; i++) if (this.placed[i] > this.placed[most]) most = i;
        by = (most - this.place + 4) % 4;
      }
      if (next === undefined) {
        this.placed.fill(-1);
        this.noShiftUntil = t + Tuning.NO_SHIFT_MS;
      }
      if (by > 0) {
        this.place = (this.place + by) % 4;
        return this.say(Chirp.SHIFT, by, t, s);
      }
    }
    return null;
  }
}

/**
 * The sender's side: give it every message the Ear hears, and ask now() for each screen. With no microphone nothing is
 * ever told and the level stays the first.
 */
export class Conductor {
  constructor(first, top, clock = now_) {
    this.first = first;
    this.top = top;
    this.clock = clock;
    this.level = first;
    this.trial = null;
    this.trialUntil = 0;
    this.percent = null;
    this.seen = false;
    this.arrived = false;
    this.cancelled = false;
    this.heard = 0;
    this.count = 0;
    this.shifts = 0;
    this.heardAt = 0;
    this.calmUntil = -Infinity;
    this.doneHeard = 0;
  }

  get trying() { return this.trial !== null; }

  /** The level to show now. */
  now() {
    const t = this.clock();
    if (this.trial !== null && t >= this.trialUntil) this.trial = null;
    // It heard the other side and now nothing any more: perhaps that one can't read this either.
    if (this.seen && !this.arrived && this.level > this.first && t - this.heardAt > Tuning.SILENT_MS) {
      this.level--;
      this.heardAt = t - Tuning.SILENT_MS + Tuning.SILENT_STEP_MS;
    }
    return this.trial ?? this.level;
  }

  /** The screen was turned: other levels. */
  turned(level, first, top) {
    this.level = level;
    this.first = first;
    this.top = top;
    this.trial = null;
  }

  told(what, value) {
    const t = this.clock();
    this.seen = true;
    this.heardAt = t;
    this.heard = Says.echo(what, value);
    this.count++;
    switch (what) {
      case Chirp.PERCENT:
        this.percent = Math.min(100, Math.max(0, value));
        break;
      // Several may be looking on. Where one of them has lost sight, the others wait a while.
      case Chirp.JUMP:
        if (value >= this.level + 1 && value <= this.top && t >= this.calmUntil) {
          this.trial = value;
          this.trialUntil = t + Tuning.TRY_MS;
        }
        break;
      case Chirp.KEEP:
        if (value >= 0 && value <= this.top && t >= this.calmUntil) {
          this.level = value;
          this.trial = null;
        }
        break;
      case Chirp.JUMP_DOWN:
        this.level = Math.min(this.level, Math.max(0, value));
        this.trial = null;
        break;
      case Chirp.COARSER:
        this.trial = null;
        this.level = Math.max(this.level - 1, 0);
        this.calmUntil = t + Tuning.CALM_MS;
        break;
      case Chirp.SHIFT:
        this.shifts += Math.min(3, Math.max(1, value));
        break;
      case Chirp.CANCEL:
        this.cancelled = true;
        break;
      case Chirp.DONE:
        if (++this.doneHeard >= Tuning.DONE_HEARD) {
          this.arrived = true;
          this.percent = 100;
        }
        break;
    }
  }
}
