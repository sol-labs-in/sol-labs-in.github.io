// Fourier transform of `size` real numbers (even; its half made of 2, 3, 4 and 5). Numbers in pairs: real, imaginary.
// Port of the app's Fourier.kt.

export class Fourier {
  constructor(size) {
    this.size = size;
    const n = this.n = size / 2;
    this.factors = [];
    let left = n;
    for (const r of [4, 2, 3, 5]) while (left % r === 0) { this.factors.push(r); left /= r; }
    if (left !== 1) throw new Error('size');
    const circle = (count, whole) => {
      const out = new Float32Array(2 * count);
      for (let i = 0; i < 2 * count; i++) {
        const angle = -2 * Math.PI * (i >> 1) / whole;
        out[i] = i % 2 === 0 ? Math.cos(angle) : Math.sin(angle);
      }
      return out;
    };
    this.turn = circle(n, n);
    this.half = circle(n + 1, size);
    this.a = new Float32Array(2 * n);
    this.b = new Float32Array(2 * n);
    this.t = new Float32Array(10);
  }

  // `out` gets size / 2 + 1 pairs.
  forward(x, out) {
    const { n, half } = this;
    for (let i = 0; i < this.size; i++) this.a[i] = x[i];
    this.complex();
    const z = this.a;
    for (let k = 0; k <= n; k++) {
      const i = 2 * (k % n);
      const j = 2 * ((n - k) % n);
      const evenRe = 0.5 * (z[i] + z[j]);
      const evenIm = 0.5 * (z[i + 1] - z[j + 1]);
      const oddRe = 0.5 * (z[i + 1] + z[j + 1]);
      const oddIm = -0.5 * (z[i] - z[j]);
      const c = half[2 * k];
      const d = half[2 * k + 1];
      out[2 * k] = evenRe + oddRe * c - oddIm * d;
      out[2 * k + 1] = evenIm + oddRe * d + oddIm * c;
    }
  }

  // Back again, times `size`. The imaginary parts of the first and last pair do not count.
  backward(x, out) {
    const { n, half, a } = this;
    for (let k = 0; k < n; k++) {
      const j = n - k;
      const im = k === 0 ? 0 : x[2 * k + 1];
      const otherIm = j === n ? 0 : x[2 * j + 1];
      const evenRe = x[2 * k] + x[2 * j];
      const evenIm = im - otherIm;
      const re = x[2 * k] - x[2 * j];
      const both = im + otherIm;
      const c = half[2 * k];
      const d = -half[2 * k + 1];
      const oddRe = re * c - both * d;
      const oddIm = re * d + both * c;
      a[2 * k] = evenRe - oddIm;
      a[2 * k + 1] = -(evenIm + oddRe); // turned over: a forward transform then runs backward
    }
    this.complex();
    const done = this.a;
    for (let i = 0; i < n; i++) {
      out[2 * i] = done[2 * i];
      out[2 * i + 1] = -done[2 * i + 1];
    }
  }

  // Transforms the n pairs in `a`, in place.
  complex() {
    const { turn, t } = this;
    let l = 1;
    let m = this.n;
    for (const r of this.factors) {
      m /= r;
      const a = this.a;
      for (let j = 0; j < l; j++) {
        for (let k = 0; k < m; k++) {
          for (let q = 0; q < r; q++) {
            const at = 2 * ((j * r + q) * m + k);
            const w = 2 * (q * j * m);
            t[2 * q] = a[at] * turn[w] - a[at + 1] * turn[w + 1];
            t[2 * q + 1] = a[at] * turn[w + 1] + a[at + 1] * turn[w];
          }
          this.small(r, 2 * (j * m + k), 2 * l * m);
        }
      }
      const done = this.b;
      this.b = this.a;
      this.a = done;
      l *= r;
    }
  }

  // The transform of the `r` pairs in `t`, written to `b` from `at` on, `apart` apart.
  small(r, at, apart) {
    const { b, t } = this;
    if (r === 2) {
      b[at] = t[0] + t[2];
      b[at + 1] = t[1] + t[3];
      b[at + apart] = t[0] - t[2];
      b[at + apart + 1] = t[1] - t[3];
    } else if (r === 4) {
      const sumRe = t[0] + t[4], sumIm = t[1] + t[5], gapRe = t[0] - t[4], gapIm = t[1] - t[5];
      const oddSumRe = t[2] + t[6], oddSumIm = t[3] + t[7], oddGapRe = t[2] - t[6], oddGapIm = t[3] - t[7];
      b[at] = sumRe + oddSumRe;
      b[at + 1] = sumIm + oddSumIm;
      b[at + apart] = gapRe + oddGapIm;
      b[at + apart + 1] = gapIm - oddGapRe;
      b[at + 2 * apart] = sumRe - oddSumRe;
      b[at + 2 * apart + 1] = sumIm - oddSumIm;
      b[at + 3 * apart] = gapRe - oddGapIm;
      b[at + 3 * apart + 1] = gapIm + oddGapRe;
    } else {
      const { turn, n } = this;
      for (let p = 0; p < r; p++) {
        let re = 0, im = 0;
        for (let q = 0; q < r; q++) {
          const w = 2 * ((p * q % r) * (n / r));
          re += t[2 * q] * turn[w] - t[2 * q + 1] * turn[w + 1];
          im += t[2 * q] * turn[w + 1] + t[2 * q + 1] * turn[w];
        }
        b[at + p * apart] = re;
        b[at + p * apart + 1] = im;
      }
    }
  }
}
