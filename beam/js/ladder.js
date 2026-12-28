// Port of core/Ladder.kt: the way of reading a picture that has been finding the most goes first, and only when it finds
// fewer codes than were lately seen is another tried. Shared by the readers: here the choosing is split from the
// reading, so that a worker can do the reading: plan(), then read(plan, once), then learn().
import { Tuning } from './tuning.js';

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** The reading itself: [once](way) gives what one way finds. Returns everything found, each code once, and what was tried. */
export async function readWays(plan, ways, once) {
  const found = [], tried = [], counts = [];
  let way = plan.way, turn = plan.turn;
  for (;;) {
    const now = await once(way);
    tried.push(way);
    counts.push(now.filter(f => f.whole).length);
    for (const f of now) if (!found.some(g => same(g.bytes, f.bytes))) found.push(f);
    if (tried.length >= Math.min(Tuning.TRIES, ways) || (!plan.explore && plan.expected > 0 && found.filter(f => f.whole).length >= plan.expected)) break;
    const others = [];
    for (let i = 0; i < ways; i++) if (!tried.includes(i)) others.push(i);
    way = others[turn++ % others.length];
  }
  return { found, tried, counts, turns: turn - plan.turn };
}

export class Ladder {
  constructor(ways = Tuning.METHODS.length) {
    this.ways = ways;
    this.score = new Float64Array(ways);
    this.lately = [];
    this.turn = 0;
    this.pictures = 0;
  }

  /** [fine] = the dots may just have become much smaller: the way for small dots goes first. */
  plan(fine = false) {
    const explore = ++this.pictures % Tuning.EXPLORE_EVERY === 0;
    const expected = this.lately.length ? Math.max(...this.lately) : 0;
    let best = 0;
    for (let i = 1; i < this.ways; i++) if (this.score[i] > this.score[best]) best = i;
    return { way: fine && this.ways > Tuning.FINE_WAY ? Tuning.FINE_WAY : best, explore, expected, turn: this.turn };
  }

  learn(plan, { found, tried, counts, turns }) {
    this.turn += turns;
    const whole = found.filter(f => f.whole).length;
    const most = Math.max(whole, plan.expected, 1);
    tried.forEach((way, i) => { this.score[way] += Tuning.METHOD_LEARNS * (counts[i] / most - this.score[way]); });
    this.lately.push(whole);
    while (this.lately.length > Tuning.EXPECT_OVER) this.lately.shift();
  }

  /** Both at once, as the app's read(). */
  async read(once, fine = false) {
    const plan = this.plan(fine);
    const out = await readWays(plan, this.ways, once);
    this.learn(plan, out);
    return out.found;
  }
}
