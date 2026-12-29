// The moving sign of the first screen, as on the SOL Labs home page: the noise closes in on the voice, lets go, and only
// the voice is left. Everything depends on the seconds since the screen opened. One unit u is about 4.3 pixels on a phone.
import { clamp, ease } from './shapes.js';

const ROUND = 14, BACK = 4; // seconds: one round; how long before its end the noise starts to come back
const WAVE = [2.2, 3.6, 3, 5.4, 8.6, 5.4, 3, 3.6, 2.2];
const chance = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const go = (t, from, long) => ease(clamp((t - from) / long));
const talk = (bar, t) => 0.78 + 0.34 * Math.sin(t * (2.1 + chance(bar) * 2.2) + chance(bar + 40) * 6.3) * Math.sin(t * 0.9 + bar * 0.5);
const DUST = Array.from({ length: 220 }, (_, i) => ({
  x: (chance(i) - 0.5) * 70, y: (chance(i + 500) + chance(i + 900) - 1) * 15, r: 0.16 + chance(i + 77) * 0.34,
  late: chance(i + 33), way: chance(i + 11) * 6.3,
}));

/** Around (x, y). [ink] gives the colours text, grey and red at a strength 0..1; [calm] = nothing moves, only the voice. */
export function drawSign(ctx, x, y, u, t, ink, calm) {
  const at = t < ROUND - BACK ? t : (t + BACK) % ROUND - BACK; // it opens with the noise there
  const noise = calm ? 0 : at < 0 ? go(at, -BACK, 3.8) : 1 - go(at, 1, 4);
  if (noise > 0 || at < 6) {
    for (const d of DUST) {
      // it lets go from left to right and comes back from outside
      const there = calm ? 0 : at < 0 ? go(at, -BACK + d.late * 1.6, 2.3) : 1 - go(at, 0.8 + (d.x + 35) / 70 * 1.6 + d.late * 0.9, 2.3);
      if (there <= 0.01) continue;
      const out = 1 - there, sway = Math.sin(t * 0.6 + d.way) * 0.7;
      ctx.fillStyle = ink('grey', there * 0.75);
      ctx.beginPath();
      ctx.arc(x + (d.x + Math.cos(d.way) * out * 9 + sway) * u, y + (d.y + Math.sin(d.way) * out * 9 - (at < 0 ? 0 : out * 4)) * u, d.r * u, 0, 6.3);
      ctx.fill();
    }
  }
  WAVE.forEach((tall, i) => {
    const own = calm ? 1 : talk(i, t); // the same calm pace with the noise and without it
    const w = 2.31 * u, h = Math.max(2.31, tall * 1.65 * own) * u;
    ctx.fillStyle = i === 4 ? ink('red', 1) : ink('text', 1 - 0.5 * noise);
    ctx.beginPath();
    ctx.roundRect(x + (i - 4) * 4.455 * u - w / 2, y - h / 2, w, h, w / 2);
    ctx.fill();
  });
}
