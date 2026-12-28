// What the page has to know about the screen it is on, asked in standard ways.

/**
 * CSS pixels in a millimetre are not the same on every screen, and a browser doesn't tell. A guess from the kind of
 * pointer and the size: phones about 160 CSS pixels an inch, tablets 132, computers 110. It only decides where the
 * speeds begin and end; the talk back climbs from there.
 */
export function pixelsPerMm() {
  const touch = matchMedia('(pointer: coarse)').matches;
  const short = Math.min(screen.width, screen.height);
  const inch = !touch ? 110 : short < 600 ? 160 : 132;
  return (window.devicePixelRatio || 1) * inch / 25.4;
}

/** The display's frames a second, from a few of them. */
export function refreshRate(frames = 20) {
  return new Promise(resolve => {
    const at = [];
    const step = now => {
      at.push(now);
      if (at.length <= frames) return requestAnimationFrame(step);
      const gaps = at.slice(1).map((v, i) => v - at[i]).sort((a, b) => a - b);
      const hz = 1000 / gaps[gaps.length >> 1];
      const known = [30, 48, 50, 60, 75, 90, 100, 120, 144, 165, 240].find(r => Math.abs(r - hz) / r < 0.04);
      resolve(known ?? Math.min(240, Math.max(30, hz || 60)));
    };
    requestAnimationFrame(step);
    setTimeout(() => resolve(60), 1500); // a page not in front gets no frames
  });
}


/** A phone or a tablet: a finger, and no mouse. */
export const isPhone = () => matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
