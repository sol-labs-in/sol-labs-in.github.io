// Port of screen/Glow.kt and Sun.kt: which dot of the codes is green, how light falls off around the card, and the
// breath of the logo's sun. Colours are 0xRRGGBB.

export const GREEN = 0x00562c;
export const GREEN_WARM = 0x0a6418;
export const NEON = 0x28ec78;
export const NEON_PALE = 0x96ffbe;
/** The card's round corners stay outside the codes. */
export const CORNER_DOTS = 10;
const EDGE = 0.025;

export function between(a, b, k) {
  const part = shift => Math.trunc(((a >>> shift) & 255) + (((b >>> shift) & 255) - ((a >>> shift) & 255)) * k + 0.5) << shift;
  return part(16) | part(8) | part(0);
}

export const brightness = c => Math.trunc(0.299 * ((c >> 16) & 255) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255));

/** S, O and L in a grid: [letters] holds 0 = none, 1 to 3 = S, O, L. Each third of the file fills one letter. */
export class Glow {
  constructor(width, height, letters) {
    this.width = width;
    this.height = height;
    this.lightsAt = new Float32Array(width * height).fill(2);
    const tall = this.tall = height >= width;
    for (let k = 1; k <= 3; k++) {
      let first = Infinity, last = -1;
      for (let i = 0; i < letters.length; i++) {
        if (letters[i] !== k) continue;
        const p = tall ? Math.floor(i / width) : i % width;
        first = Math.min(first, p);
        last = Math.max(last, p);
      }
      if (last < 0) continue;
      for (let i = 0; i < letters.length; i++) {
        if (letters[i] !== k) continue;
        const p = tall ? Math.floor(i / width) : i % width;
        this.lightsAt[i] = (k - 1 + (p - first) / (last - first + 1)) / 3;
      }
    }
  }

  /** The colour of the dots at every place, at [share] of the file; [strength] 0 = all black; [t] in seconds. */
  mix(out, share, strength, t) {
    const reach = share * (1 + EDGE);
    let i = 0;
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++, i++) {
        const on = Math.min(1, Math.max(0, (reach - this.lightsAt[i]) / EDGE)) * strength;
        if (on <= 0) {
          out[i] = 0;
          continue;
        }
        const wave = 0.5 + 0.5 * Math.sin((this.tall ? y / this.height : x / this.width) * 9 - t * 1.5);
        out[i] = between(0, between(GREEN, GREEN_WARM, wave), on);
      }
    }
  }

  /** Light around a box of w x h, fading out over [reach] on every side: {width, height, alpha}. */
  static halo(w, h, reach) {
    const ww = w + 2 * reach, hh = h + 2 * reach;
    const alpha = new Uint8Array(ww * hh);
    for (let i = 0; i < alpha.length; i++) {
      const dx = Math.max(reach - i % ww, i % ww - (reach + w - 1), 0) / reach;
      const dy = Math.max(reach - Math.floor(i / ww), Math.floor(i / ww) - (reach + h - 1), 0) / reach;
      const d2 = dx * dx + dy * dy;
      alpha[i] = d2 >= 1 ? 0 : Math.min(255, Math.max(0, Math.trunc(255 * (Math.exp(-3.2 * d2) - Math.exp(-3.2)) / (1 - Math.exp(-3.2)))));
    }
    return { width: ww, height: hh, alpha };
  }
}

// ---- the sun

export const ease = x => {
  const v = Math.min(1, Math.max(0, x));
  return v * v * (3 - 2 * v);
};

/** The sun's breath, 0..1: 4.2 s, a little faster in than out. */
export function breath(t) {
  const q = (t % 4.2) / 4.2;
  return q < 0.42 ? ease(q / 0.42) : 1 - ease((q - 0.42) / 0.58);
}

export const LOGO_SIZE = 30;
export const SUN_RADIUS = LOGO_SIZE * 0.365;
export const LETTER_GAP = LOGO_SIZE * 0.885;
export const SUN_REACH = 170;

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

/** The light around the sun at [distance] from its centre when the breath is at b: three soft layers. */
export function sunlight(distance, b) {
  let dark = 1;
  const radius = SUN_RADIUS * (1 + 0.035 * b);
  dark *= 1 - (0.35 + 0.4 * b) * blurredDisc(distance, radius, LOGO_SIZE * (0.35 + 0.5 * b) / 2);
  dark *= 1 - (0.10 + 0.42 * b) * blurredDisc(distance, radius, LOGO_SIZE * (1.1 + 1.5 * b) / 2);
  dark *= 1 - (0.02 + 0.30 * b) * blurredDisc(distance, radius, LOGO_SIZE * (2.6 + 1.8 * b) / 2);
  return 1 - dark;
}
