// Port of the app's Shapes.kt: the voice line of the first screen, the dust that is noise, the sun's breath and light.

export const clamp = (x, low = 0, high = 1) => x < low ? low : x > high ? high : x;
export const ease = x => { const v = clamp(x); return v * v * (3 - 2 * v); };
export const mix = (a, b, k) => a + (b - a) * k;

// The same numbers everywhere and every time.
export function sameRandom(seed) {
  return () => {
    seed = seed * 16807 % 2147483647;
    return seed / 2147483647;
  };
}

// The voice of the first screen's small demonstration: place, height and width of every syllable.
const SYLLABLES = [
  0.034, 0.41, 0.0097, 0.06, 0.59, 0.0094, 0.0814, 0.51, 0.0094, 0.1034, 0.88, 0.0068, 0.121, 0.45, 0.0113,
  0.1439, 0.37, 0.0124, 0.219, 0.47, 0.0101, 0.2346, 0.31, 0.0095, 0.2489, 0.43, 0.0077, 0.2628, 0.62, 0.009,
  0.2877, 0.71, 0.0102, 0.308, 0.8, 0.0091, 0.3252, 0.98, 0.0125, 0.3501, 0.75, 0.0082, 0.3667, 0.48, 0.0066,
  0.3905, 0.42, 0.0115, 0.454, 0.59, 0.0115, 0.4675, 0.42, 0.0119, 0.4874, 0.92, 0.0087, 0.5018, 0.77, 0.0111,
  0.519, 0.47, 0.0083, 0.5455, 0.75, 0.0069, 0.5623, 0.34, 0.0066, 0.634, 0.31, 0.0097, 0.6535, 0.41, 0.0108,
  0.6688, 0.69, 0.0069, 0.688, 0.52, 0.0079, 0.7146, 0.89, 0.0081, 0.74, 0.52, 0.0087, 0.7651, 0.67, 0.0068,
  0.7919, 0.34, 0.0078, 0.859, 0.37, 0.0081, 0.8735, 0.37, 0.0099, 0.8903, 0.72, 0.0085, 0.9099, 0.98, 0.0092,
  0.9311, 0.88, 0.0074, 0.9467, 0.8, 0.0114, 0.9636, 0.34, 0.0109,
];
const VOICE_POINTS = 160;

export const sampleVoice = (() => {
  let kept;
  return () => {
    if (kept) return kept;
    const n = VOICE_POINTS * 2;
    const heights = Array.from({ length: n }, (_, i) => {
      const x = i / (n - 1);
      let sum = 0;
      for (let s = 0; s < SYLLABLES.length; s += 3) {
        const q = (x - SYLLABLES[s]) / (SYLLABLES[s + 2] * 0.6 + 0.0062);
        sum += SYLLABLES[s + 1] * Math.exp(-q * q);
      }
      return sum;
    });
    const top = Math.max(...heights);
    return (kept = heights.map(h => Math.pow(h / top, 0.92)));
  };
})();

// Reads a shape anywhere along the line (0..1), smoothly between its points.
export function along(shape, x) {
  const u = clamp(x) * (shape.length - 1);
  const i = Math.min(shape.length - 2, Math.floor(u));
  const k = u - i;
  return mix(shape[i], shape[i + 1], k * k * (3 - 2 * k));
}

// The dust: noise, as fine grains around the line. The same grains every time.
export class Dust {
  constructor(count) {
    const random = sameRandom(7);
    this.count = count;
    this.x = new Float32Array(count);
    this.y = new Float32Array(count);
    this.r = new Float32Array(count);
    this.strength = new Float32Array(count);
    this.phase = new Float32Array(count);
    this.speed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.x[i] = random();
      this.y[i] = (random() + random() + random()) / 1.5 - 1;
      this.r[i] = 0.45 + 0.75 * random() ** 2;
      this.strength[i] = 0.22 + 0.6 * random();
      this.phase[i] = random() * 2 * Math.PI;
      this.speed[i] = 0.6 + random();
    }
  }
  // offsets of grain i at time t, when `gone` (0..1) of it has blown away
  dx(i, t, gone) { return Math.sin(t * this.speed[i] + this.phase[i]) * 2.2 + gone * 9 * this.speed[i]; }
  dy(i, t, gone, spread) { return this.y[i] * spread * (1 + gone * 0.9) + Math.cos(t * this.speed[i] * 0.8 + this.phase[i]) * 2 - gone * 7; }
  radius(i, gone) { return this.r[i] * (1 - 0.4 * gone); }
  alpha(i, gone) { return this.strength[i] * (1 - gone); }
}

// Fine dust over the whole stage while the cleaning works: it thins out as the work goes on.
export class StageDust {
  constructor(count) {
    const random = sameRandom(11);
    this.count = count;
    const list = f => Float32Array.from({ length: count }, f);
    this.px = list(() => random());
    this.py = list(() => random());
    this.size = list(() => { const r = random(); return 0.4 + 0.8 * r * r; });
    this.strength = list(() => 0.10 + 0.34 * random());
    this.phase = list(() => random() * 2 * Math.PI);
    this.speed = list(() => 0.35 + 0.6 * random());
  }
  gone(i, part) { return clamp((part * 1.04 - i / this.count) / 0.05); }
  x(i, t, gone, left, width) { return left + 8 + (width - 16) * this.px[i] + Math.sin(t * this.speed[i] * 0.6 + this.phase[i]) * 6 + gone * 10; }
  y(i, t, gone, top, height) { return top + height * this.py[i] + Math.cos(t * this.speed[i] * 0.5 + this.phase[i]) * 5 - gone * 16; }
  alpha(i, at, gone, top, height) { return this.strength[i] * (1 - gone) * clamp((at - top) / 60) * clamp((top + height - at) / 60); }
}

// Rounds the two ends of a ribbon of half-height `half` at distance `fromEnd` from its nearer end.
export function roundedEnd(half, fromEnd) {
  if (fromEnd >= half) return half;
  const inside = half - fromEnd;
  return Math.sqrt(Math.max(0, half * half - inside * inside));
}

// The sun's breath, 0..1: 4.2 s, a little faster in than out.
export function breath(t) {
  const q = (t % 4.2) / 4.2;
  return q < 0.42 ? ease(q / 0.42) : 1 - ease((q - 0.42) / 0.58);
}

export const LOGO_SIZE = 30;
export const SUN_RADIUS = LOGO_SIZE * 0.365;
export const LETTER_GAP = LOGO_SIZE * 0.885;
export const SUN_REACH = 170;
export const BIG_SUN_RADIUS = 48;
export const BIG_SUN_REACH = 270;

function blurredDisc(distance, radius, sigma) {
  const rings = 10, spokes = 20;
  let sum = 0;
  for (let i = 0; i < rings; i++) {
    const rho = (i + 0.5) / rings * radius;
    for (let k = 0; k < spokes; k++) {
      const d2 = rho * rho + distance * distance - 2 * rho * distance * Math.cos(2 * Math.PI * k / spokes);
      sum += rho * Math.exp(-d2 / (2 * sigma * sigma));
    }
  }
  return sum * (radius / rings) / (spokes * sigma * sigma);
}

// The light around the sun at `distance` from its centre when the breath is at b: three soft layers.
export function sunlight(distance, b) {
  const radius = SUN_RADIUS * (1 + 0.035 * b);
  let dark = 1 - (0.35 + 0.4 * b) * blurredDisc(distance, radius, LOGO_SIZE * (0.35 + 0.5 * b) / 2);
  dark *= 1 - (0.10 + 0.42 * b) * blurredDisc(distance, radius, LOGO_SIZE * (1.1 + 1.5 * b) / 2);
  dark *= 1 - (0.02 + 0.30 * b) * blurredDisc(distance, radius, LOGO_SIZE * (2.6 + 1.8 * b) / 2);
  return 1 - dark;
}

// The light around the listening sun when the voice is at b.
export function bigSunlight(distance, b) {
  let dark = 1 - (0.35 + 0.4 * b) * blurredDisc(distance, BIG_SUN_RADIUS, (14 + 26 * b) / 2);
  dark *= 1 - (0.14 + 0.42 * b) * blurredDisc(distance, BIG_SUN_RADIUS, (40 + 70 * b) / 2);
  dark *= 1 - (0.04 + 0.30 * b) * blurredDisc(distance, BIG_SUN_RADIUS, (90 + 90 * b) / 2);
  return 1 - dark;
}
