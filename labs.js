// One sun. Under it 21 small pieces, the same ones all the way down the page: they are Recorder's voice, then Beam's dots,
// then Captions' line. The whole house is one idea, so it is drawn as one.
(() => {
  const root = document.documentElement, sky = document.getElementById('sky'), sun = document.getElementById('sun');
  const pen = sky.getContext('2d');
  if (!pen) return;
  root.classList.add('live');

  // ---- dark or light: whoever finds out that the sun can be tapped
  const KEPT = 'sol-labs.look';
  const LOOKS = {
    dark: { back: '#000', text: [245, 245, 247], halo: [255, 255, 255], shine: 1, dim: [72, 72, 76], grey: [161, 161, 166] },
    light: { back: '#fff', text: [29, 29, 31], halo: [0, 0, 0], shine: .36, dim: [210, 210, 215], grey: [110, 110, 115] },
  };
  const RED = [255, 69, 58], GREEN = [40, 236, 120];
  let look = LOOKS.dark;
  const dress = name => {
    look = LOOKS[name];
    root.dataset.look = name;
    document.getElementById('theme').content = look.back;
  };
  let kept = null;
  try { kept = localStorage.getItem(KEPT); } catch { /* storage refused: light */ }
  dress(kept === 'dark' ? 'dark' : 'light');
  sun.addEventListener('click', () => {
    const next = look === LOOKS.dark ? 'light' : 'dark';
    dress(next);
    try { localStorage.setItem(KEPT, next); } catch { /* not kept */ }
    wake();
  });

  // ---- the page
  const sections = [...document.querySelectorAll('section')];
  const words = sections.map(s => s.querySelector('.words'));
  const dock = document.querySelector('nav'), links = [...dock.querySelectorAll('a')];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  // The first page is the house, the last its promise; every app in between names its sign.
  const HOME = 0, PROMISE = sections.length - 1, APPS = sections.map((_, i) => i).slice(1, -1);
  const sign = i => sections[i]?.dataset.sign ?? '';
  let W = 0, H = 0, dpr = 1, flat = false, tops = null, dockRoom = 150;

  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const ease = x => x * x * (3 - 2 * x);
  const mix = (a, b, k) => a + (b - a) * k;
  const ink = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a)})`;
  const chance = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  /** Where the sun stands on every page, and how large. */
  function suns() {
    const small = clamp(Math.min(W, H) * .066, 30, 58);
    if (flat) {
      const at = { x: W * .27, y: H * .33, r: 34 };
      return [{ ...at, y: H * .36, r: 38 }, ...APPS.map(() => at), { x: W * .27, y: H * .4, r: 60 }];
    }
    const place = (r, i) => ({ x: W / 2, y: tops ? tops[i] : H * .25, r });
    const app = place(small, 1);
    return [place(clamp(Math.min(W * .115, H * .092), 36, 92), HOME), ...APPS.map(() => app), place(clamp(Math.min(W * .2, H * .13), 56, 130), PROMISE)];
  }

  // ---- the 21 pieces: {x, y, w, h, c, a, glow}, in the icons' own units from the middle of the sun (its radius: 12.5)
  const N = 21;
  const WAVE = [2.2, 3.6, 3, 5.4, 8.6, 5.4, 3, 3.6, 2.2];
  const FIELD = ['o.oo.o.', '.o*.oo.', 'oo.o..o'];
  const inSun = () => ({ x: 0, y: 0, w: 3, h: 3, c: look.text, a: 0, glow: 0 });

  function voice(i, t) {
    const bar = i % 9, talk = calm.matches ? 1 : .78 + .34 * Math.sin(t * (2.1 + chance(bar) * 2.2) + chance(bar + 40) * 6.3) * Math.sin(t * .9 + bar * .5);
    return { x: (bar - 4) * 4.455, y: 23.5, w: 2.31, h: Math.max(2.31, WAVE[bar] * 1.65 * talk), c: bar === 4 ? RED : look.text, a: 1, glow: 0 };
  }
  function dot(i, t) {
    const col = i % 7, row = Math.floor(i / 7), k = FIELD[row][col];
    const beat = calm.matches ? .5 : .5 + .5 * Math.sin(t * 1.7);
    return { x: (col - 3) * 5.6, y: 18.9 + row * 5.6, w: k === '*' ? 4.13 : 3.5, h: k === '*' ? 4.13 : 3.5, c: k === '*' ? GREEN : k === 'o' ? look.text : look.dim, a: 1, glow: k === '*' ? .6 + .4 * beat : 0 };
  }
  const line = i => ({ x: (i - 10) * (20.79 - 1) / 20 * 1.02, y: 23, w: 4.3, h: 4.29, c: look.text, a: 1, glow: 0 });
  const SIGNS = { voice, dots: dot, line };
  const piece = (page, i, t) => SIGNS[sign(page)]?.(i, t) ?? inSun();

  // ---- what each page adds once it is reached
  let page = 0, since = 0;
  const DUST = Array.from({ length: 150 }, (_, i) => ({ x: (chance(i) - .5) * 62, y: 23.5 + (chance(i + 500) + chance(i + 900) - 1) * 13, r: .2 + chance(i + 77) * .42, late: chance(i + 33), way: chance(i + 11) * 6.3 }));

  /** The noise around the voice: there on arrival, then it lets go and is gone. */
  function dust(s, r, near, age) {
    const u = r / 12.5;
    for (const d of DUST) {
      const gone = calm.matches ? 1 : ease(clamp((age - .5 - d.late * 1.5) / 1.1));
      const a = (1 - gone) * near * .75;
      if (a <= .01) continue;
      const out = gone * 9;
      pen.fillStyle = ink(look.grey, a);
      pen.beginPath();
      pen.arc(s.x + (d.x + Math.cos(d.way) * out) * u, s.y + (d.y + Math.sin(d.way) * out - gone * 4) * u, d.r * u, 0, 6.3);
      pen.fill();
    }
  }

  /** Beam's dots go on to both edges of the screen, as on its own first screen. */
  function field(s, r, near, t) {
    const u = r / 12.5, step = 5.6 * u, reach = flat ? Math.ceil(W * .24 / step) : Math.ceil(W / 2 / step);
    for (let c = 4; c <= reach; c++) for (const side of [-1, 1]) for (let row = 0; row < 3; row++) {
      const n = c * 6 + row + (side > 0 ? 3000 : 0);
      const turn = calm.matches ? chance(n) : .5 + .5 * Math.sin(t * (.25 + chance(n) * .5) + chance(n + 9) * 6.3);
      const lit = clamp((turn - .52) * 7), far = clamp(near * 2.2 - (c - 4) / reach * 1.2);
      if (far <= 0) continue;
      pen.fillStyle = ink(look.dim.map((v, j) => Math.round(mix(v, look.text[j], lit))), far);
      pen.beginPath();
      pen.arc(s.x + side * c * step, s.y + (18.9 + row * 5.6) * u, 1.75 * u, 0, 6.3);
      pen.fill();
    }
  }

  const SAID = ['எப்படி இருக்கீங்க?', 'Eppadi irukeenga?', 'Traffic-ல மாட்டிக்கிட்டேன், five minutes.'];
  /** What SOL Captions writes: Tamil, the same in Tanglish, and the mix people really speak. */
  function subtitle(s, r, near, age) {
    const each = 3.2, i = calm.matches ? 1 : Math.floor(age / each) % 3, at = calm.matches ? 9 : age % each;
    const text = SAID[i], a = near * (calm.matches ? 1 : clamp((each - at) / .3));
    const room = flat ? W * .46 : W - 32, face = px => `500 ${px}px Inter, "Noto Sans Tamil", "Nirmala UI", "Tamil Sangam MN", sans-serif`;
    let size = Math.round(clamp(r * .5, 17, 27));
    pen.font = face(size);
    const long = pen.measureText(text).width;
    if (long > room) pen.font = face(size *= room / long); // whatever Tamil font the device has, the sentence stays whole
    pen.textAlign = 'left';
    pen.textBaseline = 'middle';
    const wide = pen.measureText(text).width, x = s.x - wide / 2, y = s.y + r / 12.5 * 23 + size * 1.35;
    pen.save();
    pen.beginPath();
    pen.rect(x - 4, y - size, (wide + 8) * ease(clamp(at / .9)), size * 2);
    pen.clip();
    pen.fillStyle = ink(look.text, a);
    pen.fillText(text, x, y);
    pen.restore();
  }

  function light(s, r, power) {
    const reach = r * 3.1, g = pen.createRadialGradient(s.x, s.y, r * .9, s.x, s.y, reach);
    for (let i = 0; i <= 12; i++) { const k = i / 12; g.addColorStop(k, ink(look.halo, power * look.shine * .42 * (Math.exp(-3.6 * k) - Math.exp(-3.6)) / (1 - Math.exp(-3.6)))); }
    pen.fillStyle = g;
    pen.beginPath();
    pen.arc(s.x, s.y, reach, 0, 6.3);
    pen.fill();
  }

  function pill(x, y, w, h, c, a) {
    const k = Math.min(w, h) / 2;
    pen.fillStyle = ink(c, a);
    pen.beginPath();
    pen.moveTo(x - w / 2 + k, y - h / 2);
    pen.arcTo(x + w / 2, y - h / 2, x + w / 2, y + h / 2, k);
    pen.arcTo(x + w / 2, y + h / 2, x - w / 2, y + h / 2, k);
    pen.arcTo(x - w / 2, y + h / 2, x - w / 2, y - h / 2, k);
    pen.arcTo(x - w / 2, y - h / 2, x + w / 2, y - h / 2, k);
    pen.fill();
  }

  /** S and L beside the sun and LABS under it, as in the logo; they step aside when the first app comes. */
  function logo(s, r, a) {
    if (a <= .004) return;
    const off = (1 - a) * r * 2.4;
    pen.fillStyle = ink(look.text, a);
    pen.textBaseline = 'alphabetic';
    pen.textAlign = 'center';
    pen.font = `400 ${r * 2.68}px Inter, sans-serif`;
    pen.fillText('S', s.x - r * 2.43 - off, s.y + r * .975);
    pen.fillText('L', s.x + r * 2.5 + off, s.y + r * .975);
    pen.fillStyle = ink(look.grey, a * a);
    pen.font = `300 ${r * .68}px Inter, sans-serif`;
    [...'LABS'].forEach((c, i) => pen.fillText(c, s.x + (i - 1.5) * r * 1.36 * (1 + (1 - a) * .5), s.y + r * 2.72));
  }

  // ---- the end: "you have our word" becomes சொல், that becomes S L, and the sun sinks into the gap. The name explains itself.
  const MANY = 1300, READ = 4.6; // so long the promise stands before its last word goes on
  const wordAt = document.getElementById('word');
  let shapes = null; // the three as dots: [x, y] from the middle, for one radius of the sun

  /** What [paint] draws, as MANY points, those on the left first, so that dots travel short ways. */
  function points(r, paint) {
    const w = Math.ceil(r * 8), h = Math.ceil(r * 4), page = document.createElement('canvas');
    page.width = w; page.height = h;
    const p = page.getContext('2d', { willReadFrequently: true });
    p.translate(w / 2, h / 2);
    paint(p);
    const data = p.getImageData(0, 0, w, h).data, all = [];
    const step = Math.max(1, Math.round(r / 44));
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) if (data[4 * (y * w + x) + 3] > 120) all.push([x - w / 2, y - h / 2, chance(x * 7 + y * 131)]);
    if (!all.length) return Array.from({ length: MANY }, () => [0, 0]);
    all.sort((a, b) => a[2] - b[2]);
    return Array.from({ length: MANY }, (_, i) => all[i % all.length]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  }
  const TAMIL = '"Noto Sans Tamil", "Nirmala UI", "Tamil Sangam MN", Inter, sans-serif';
  const english = (p, size) => { p.font = `500 ${size}px Inter, sans-serif`; p.textAlign = 'center'; p.textBaseline = 'alphabetic'; p.fillText('word', 0, size * .27); };
  const tamil = (p, r) => { p.font = `500 ${r * 1.75}px ${TAMIL}`; p.textAlign = 'center'; p.textBaseline = 'alphabetic'; p.fillText('சொல்', 0, r * .6); };
  const letters = (p, r) => { p.font = `400 ${r * 2.68}px Inter, sans-serif`; p.textAlign = 'center'; p.textBaseline = 'alphabetic'; p.fillText('S', -r * 2.43, r * .975); p.fillText('L', r * 2.5, r * .975); };
  const part = (age, from, long) => ease(clamp((age - from) / long));

  /** Where the end stands: the sun from [s], [r] to its place in the name. [age] = seconds on the last page. */
  function ending(s, r, near, age) {
    const home = suns()[HOME], q = home.r, t = age - READ;
    const low = flat ? (H - dockRoom) * .5 : Math.max((H - dockRoom) * .6, s.y + r + q * 1.95);
    const sink = part(t, 6.9, 1.5) * near, rise = part(t, 9.3, 1.2) * near;
    const x = flat ? mix(W * .59, W / 2, sink) : W / 2, y = mix(low, flat ? q * 1.6 + 6 : home.y, rise);
    return { q, t, x, y, near, sun: { x: mix(s.x, x, sink), y: mix(s.y, y, sink) }, r: mix(r, q, sink), hide: part(t, 0, .7) };
  }

  function dots(e, a, b, k, before, after) {
    // the letters themselves let go of the dots, and take them in again
    before(1 - part(k, 0, .22));
    after(part(k, .8, .2));
    pen.fillStyle = ink(look.text, e.near * part(k, 0, .12));
    const d = Math.max(.85, e.q / 40);
    for (let i = 0; i < MANY; i++) {
      const own = ease(clamp(k * 1.5 - chance(i + 60) * .5)), arc = Math.sin(own * Math.PI) * (chance(i + 7) - .5) * e.q * .9;
      pen.beginPath();
      pen.arc(e.x + mix(a[i][0], b[i][0], own), e.y + mix(a[i][1], b[i][1], own) + arc, d, 0, 6.3);
      pen.fill();
    }
  }

  function play(e) {
    const { t, q, near } = e;
    if (t <= 0 || near <= 0) return;
    if (!shapes || shapes.r !== q) shapes = { r: q, word: points(q, p => english(p, q * 1.7)), sol: points(q, p => tamil(p, q)), name: points(q, p => letters(p, q)) };
    const drawn = (paint, a) => { if (a <= .004) return; pen.save(); pen.translate(e.x, e.y); pen.fillStyle = ink(look.text, a * near); paint(pen); pen.restore(); };
    // "word" leaves its sentence and comes to the middle
    if (t < 1.9) {
      const go = part(t, .15, 1.05), from = wordAt.getBoundingClientRect(), small = parseFloat(getComputedStyle(wordAt).fontSize), size = mix(small, q * 1.7, go);
      pen.save();
      pen.translate(mix(from.left + from.width / 2, e.x, go), mix(from.top + from.height / 2 + small * .06, e.y, go));
      pen.fillStyle = ink(look.text, near);
      english(pen, size);
      pen.restore();
    } else if (t < 3) dots(e, shapes.word, shapes.sol, (t - 1.9) / 1.1, a => drawn(p => english(p, q * 1.7), a), a => drawn(p => tamil(p, q), a));
    else if (t < 5) drawn(p => tamil(p, q), 1);
    else if (t < 6.1) dots(e, shapes.sol, shapes.name, (t - 5) / 1.1, a => drawn(p => tamil(p, q), a), a => drawn(p => letters(p, q), a));
    else drawn(p => letters(p, q), 1);
    // one line under each
    const say = (text, a, colour, size, weight, dy) => { if (a <= .004) return; pen.font = `${weight} ${size}px Inter, sans-serif`; pen.textAlign = 'center'; pen.textBaseline = 'middle'; pen.fillStyle = ink(colour, a * near); pen.fillText(text, e.x, e.y + dy); };
    const under = q * 2.3;
    say('Tamil for word.', part(t, 2.8, .4) * (1 - part(t, 4.6, .4)), look.grey, 17, 400, under);
    say('Say it: sol.', part(t, 5.7, .4) * (1 - part(t, 7.2, .35)), look.grey, 17, 400, under);
    say('Sol, the sun.', part(t, 7.7, .4) * (1 - part(t, 9, .35)), look.grey, 17, 400, under);
    const labs = part(t, 9.9, .8);
    if (labs > 0) {
      pen.fillStyle = ink(look.grey, labs * near);
      pen.font = `300 ${q * .68}px Inter, sans-serif`; pen.textAlign = 'center'; pen.textBaseline = 'alphabetic';
      [...'LABS'].forEach((c, i) => pen.fillText(c, e.x + (i - 1.5) * q * 1.36, e.y + q * 2.72));
      say('You have our word.', part(t, 10.5, .8), look.text, clamp(W * .023, 21, 27), 500, q * 3.75 + 16);
    }
  }

  // ---- every frame
  let asked = 0, still = 0;
  function wake() {
    still = 0;
    if (!asked) asked = requestAnimationFrame(draw);
  }

  function draw(now) {
    asked = 0;
    if (document.hidden) return;
    const t = now / 1000, at = clamp(scrollY / Math.max(1, sections[0].offsetHeight), 0, sections.length - 1);
    const from = Math.min(sections.length - 2, Math.floor(at)), k = ease(clamp((at - from - .12) / .76)), to = from + 1;
    const here = Math.round(at);
    if (here !== page) { page = here; since = t; mark(); }
    const age = t - since;

    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    pen.fillStyle = look.back;
    pen.fillRect(0, 0, W, H);

    const all = suns(), a = all[from], b = all[to];
    const s = { x: mix(a.x, b.x, k), y: mix(a.y, b.y, k) };
    const breath = calm.matches ? .5 : .5 - .5 * Math.cos(t * Math.PI / 2.6);
    let r = mix(a.r, b.r, k);
    const near = p => clamp(1 - Math.abs(at - p) * 2.2), old = p => (page === p ? age : 0);

    const end = !calm.matches && near(PROMISE) > 0 ? ending(s, r, near(PROMISE), old(PROMISE)) : null;
    if (end) { s.x = end.sun.x; s.y = end.sun.y; r = end.r; }
    const full = r * (1 + .012 * breath);

    light(s, r, .82 + .36 * breath);
    logo(s, r, 1 - ease(clamp(at * 1.9)));
    for (const p of APPS) if (near(p) > 0) {
      if (sign(p) === 'voice') dust(s, r, near(p), old(p));
      if (sign(p) === 'dots') field(s, r, near(p), t);
    }

    const u = r / 12.5;
    for (let i = 0; i < N; i++) {
      const p = piece(from, i, t), q = piece(to, i, t);
      const own = ease(clamp(k * 1.35 - chance(i) * .35)); // not all at the same moment
      const x = s.x + mix(p.x, q.x, own) * u, y = s.y + mix(p.y, q.y, own) * u, c = p.c.map((v, j) => Math.round(mix(v, q.c[j], own))), alpha = mix(p.a, q.a, own);
      const glow = mix(p.glow, q.glow, own);
      if (glow > .01) {
        const g = pen.createRadialGradient(x, y, 0, x, y, 6.2 * u);
        g.addColorStop(0, ink(GREEN, .6 * glow)); g.addColorStop(.35, ink(GREEN, .32 * glow)); g.addColorStop(1, ink(GREEN, 0));
        pen.fillStyle = g; pen.beginPath(); pen.arc(x, y, 6.2 * u, 0, 6.3); pen.fill();
      }
      pill(x, y, mix(p.w, q.w, own) * u, mix(p.h, q.h, own) * u, c, alpha);
    }
    for (const p of APPS) if (sign(p) === 'line' && near(p) > 0) subtitle(s, r, near(p), old(p));

    if (end) play(end);
    pen.fillStyle = ink(look.text, 1);
    pen.beginPath();
    pen.arc(s.x, s.y, full, 0, 6.3);
    pen.fill();

    sun.style.cssText = `left:${s.x - r}px;top:${s.y - r}px;width:${2 * r}px;height:${2 * r}px`;
    words.forEach((w, i) => {
      const seen = ease(clamp(1 - Math.abs(at - i) * 2.6));
      if (i === PROMISE) wordAt.style.visibility = end && end.t > 0 ? 'hidden' : '';
      w.style.opacity = i === PROMISE && end ? seen * (1 - end.hide) : seen;
      w.style.transform = `translateY(${clamp(i - at, -1, 1) * 46}px)`;
      w.classList.toggle('here', seen > .5);
    });
    if (!calm.matches || ++still < 3) asked = requestAnimationFrame(draw);
  }

  /** The app that is on: lit in the dock, and brought to its middle where the dock is a row to swipe. */
  function mark() {
    let on = null;
    links.forEach(l => {
      if (l.hash === `#${sections[page].id}`) (on = l).setAttribute('aria-current', 'true');
      else l.removeAttribute('aria-current');
    });
    if (dock.scrollWidth <= dock.clientWidth) return;
    const to = on ? on.offsetLeft + on.offsetWidth / 2 - dock.clientWidth / 2 : page === HOME ? 0 : dock.scrollWidth;
    dock.scrollTo({ left: to, behavior: calm.matches ? 'auto' : 'smooth' });
  }

  function size() {
    root.classList.toggle('calm', calm.matches);
    shapes = null;
    dpr = Math.min(3, devicePixelRatio || 1);
    W = root.clientWidth;
    H = innerHeight;
    flat = H <= 520 && W >= 600;
    sky.width = Math.round(W * dpr);
    sky.height = Math.round(H * dpr);
    // Few apps stand large; the more there are, the closer they move, down to a size a finger still likes. When even that
    // is too wide, half an icon looks in at the edge: there is more.
    const n = links.length, least = flat ? 48 : H < 700 ? 58 : 68, most = flat ? 54 : H < 700 ? 74 : clamp(W * .215, 84, 96);
    let icon = clamp((W - 40) / (n + (n - 1) * .3), least, most), gap = icon * .3;
    const more = n * icon + (n - 1) * gap > W - 40 + 1;
    if (more) { const seen = Math.max(1, Math.floor((W - 24) / (icon + gap) - .5)); gap = (W - 24 - icon * (seen + .5)) / seen; }
    dock.style.setProperty('--icon', `${icon}px`);
    dock.style.setProperty('--gap', `${gap}px`);
    dock.classList.toggle('more', more);
    // Sun, sign and words stand as one block in the middle of the room above the dock; the three apps share one height.
    tops = null;
    dockRoom = innerHeight - dock.getBoundingClientRect().top + 6, r = suns().map(s => s.r), high = words.map(w => w.offsetHeight);
    const under = i => i === HOME ? r[i] * 3.75 : i === PROMISE ? r[i] * 1.75 : sign(i) === 'line' ? r[i] / 12.5 * 28 + clamp(r[i] * .5, 17, 27) * 2.6 : r[i] / 12.5 * 38;
    const middle = list => Math.max(r[list[0]] * 1.45, (H - dockRoom - Math.max(...list.map(i => under(i) + high[i])) + r[list[0]]) / 2 + (H > 700 ? 6 : 0));
    const apps = middle(APPS);
    if (!flat) tops = [middle([HOME]), ...APPS.map(() => apps), middle([PROMISE])];
    words.forEach((w, i) => w.style.setProperty('--words-top', `${flat ? Math.max(14, (H - dockRoom - high[i]) / 2) : tops[i] + under(i)}px`));
    wake();
  }

  // Keyboard and screen readers: what gets the focus comes on screen.
  words.forEach((w, i) => w.addEventListener('focusin', () => { if (page !== i) sections[i].scrollIntoView(); }));
  addEventListener('scroll', wake, { passive: true });
  addEventListener('resize', size);
  document.addEventListener('visibilitychange', wake);
  document.fonts?.ready.then(size);
  size();
})();
