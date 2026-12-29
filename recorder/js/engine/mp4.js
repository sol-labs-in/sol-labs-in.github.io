// MP4 files: the app's Mp4.kt and Mp4Sound.kt. A finished AAC track becomes an .m4a; or it takes the place of the sound
// in a video whose picture is taken over bit for bit (the original's index is copied as it is: rotation, colour, frame
// times, cuts; only the places of the data are updated and the sound track is replaced).
//
// A file is {size, read(at, count) -> Uint8Array}, read synchronously (in a worker: FileReaderSync).
// An AAC track is {sampleRate, channels, config, sizes, data (a file), priming, samples, startMs, bitRate}:
// sizes.length raw frames of 1024 samples one after the other in data; priming samples at its start are the encoder's
// run-up and are skipped by the player; samples are heard after them.

const FRAME = 1024;
const COPY = 1 << 18;
const MOVIE_SCALE = 1000;
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);
const U32 = 0x100000000;

const get16 = (b, at) => b[at] * 256 + b[at + 1];
const get32 = (b, at) => (b[at] * 0x1000000 + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3]);
const get64 = (b, at) => get32(b, at) * U32 + get32(b, at + 4);
const typeAt = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
function put32(b, at, v) {
  for (let i = 3; i >= 0; i--) {
    b[at + i] = v % 256;
    v = Math.floor(v / 256);
  }
}

// Grows a byte array box by box; all numbers big-endian, as MP4 wants them.
class Writer {
  constructor(capacity = 1024) {
    this.bytes = new Uint8Array(capacity);
    this.size = 0;
  }
  room(n) {
    if (this.size + n <= this.bytes.length) return;
    const more = new Uint8Array(Math.max(this.bytes.length * 2, this.size + n));
    more.set(this.bytes.subarray(0, this.size));
    this.bytes = more;
  }
  raw(from, start = 0, end = from.length) {
    this.room(end - start);
    this.bytes.set(from.subarray(start, end), this.size);
    this.size += end - start;
  }
  u8(v) { this.room(1); this.bytes[this.size++] = v & 255; }
  u16(v) { this.u8(v >> 8); this.u8(v); }
  u32(v) { if (v < 0) v += U32; this.u16(Math.floor(v / 65536) % 65536); this.u16(v % 65536); }
  u64(v) { this.u32(Math.floor(v / U32)); this.u32(v % U32); }
  text(v) { for (let i = 0; i < v.length; i++) this.u8(v.charCodeAt(i)); }
  zeros(n) { this.room(n); this.bytes.fill(0, this.size, this.size + n); this.size += n; }
  box(type, content) {
    const at = this.size;
    this.u32(0);
    this.text(type);
    content();
    put32(this.bytes, at, this.size - at);
  }
  done() { return this.bytes.slice(0, this.size); }
}

// The boxes of one stretch of the index.
function boxes(b, from, to) {
  const out = [];
  let at = from;
  while (at + 8 <= to) {
    let size = get32(b, at);
    let head = 8;
    if (size === 1) {
      size = get64(b, at + 8);
      head = 16;
    } else if (size === 0) size = to - at;
    if (size < head || at + size > to) break; // e.g. the four zero bytes that end a QuickTime list
    out.push({ type: typeAt(b, at + 4), start: at, body: at + head, end: at + size });
    at += size;
  }
  return out;
}

const must = box => {
  if (!box) throw new Error('not there');
  return box;
};
const child = (b, parent, ...path) => path.reduce((box, name) => must(boxes(b, box.body, box.end).find(x => x.type === name)), parent);

// "ftyp" and the index of an MP4/MOV file; null if it has none or is recorded in fragments.
export function index(file) {
  let ftyp = new Uint8Array(0);
  let moov = null;
  let at = 0;
  while (at + 8 <= file.size) {
    const head = file.read(at, Math.min(16, file.size - at));
    let size = get32(head, 0);
    let skip = 8;
    if (size === 1 && head.length === 16) {
      size = get64(head, 8);
      skip = 16;
    } else if (size === 0) size = file.size - at;
    if (size < skip || at + size > file.size) break;
    const type = typeAt(head, 4);
    if (type === 'ftyp') ftyp = file.read(at, size).slice();
    else if (type === 'moov' && size < 200_000_000) moov = file.read(at + skip, size - skip).slice();
    else if (type === 'moof') return null; // its index is spread over the file
    at += size;
  }
  return moov ? { ftyp, moov } : null;
}

function copy(from, start, size, out) {
  for (let at = start; at < start + size;) {
    const n = Math.min(COPY, start + size - at);
    out(from.read(at, n));
    at += n;
  }
}

function places(w, list, wide) {
  w.box(wide ? 'co64' : 'stco', () => {
    w.u32(0);
    w.u32(list.length);
    for (const p of list) if (wide) w.u64(p); else w.u32(p);
  });
}

function matrix(w) {
  for (const v of [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000]) w.u32(v);
}

function soundTrack(w, s, id, movieScale, chunkPlaces, perChunk, wide) {
  const count = s.sizes.length;
  const heard = Math.floor(s.samples * movieScale / s.sampleRate);
  const late = Math.floor(s.startMs * movieScale / 1000);
  w.box('trak', () => {
    w.box('tkhd', () => {
      w.u32(7); // shown, part of the film
      w.u32(0); w.u32(0); w.u32(id); w.u32(0); w.u32(late + heard);
      w.zeros(8);
      w.u16(0); w.u16(1); // layer, alternate group
      w.u16(0x100); w.u16(0); // full volume
      matrix(w);
      w.u32(0); w.u32(0);
    });
    w.box('edts', () => w.box('elst', () => {
      w.u32(0);
      w.u32(late > 0 ? 2 : 1);
      if (late > 0) { w.u32(late); w.u32(-1); w.u32(0x10000); }
      w.u32(heard); w.u32(s.priming); w.u32(0x10000);
    }));
    w.box('mdia', () => {
      w.box('mdhd', () => { w.u32(0); w.u32(0); w.u32(0); w.u32(s.sampleRate); w.u32(count * FRAME); w.u16(0x55c4); w.u16(0); });
      w.box('hdlr', () => { w.u32(0); w.u32(0); w.text('soun'); w.zeros(12); w.text('SoundHandler'); w.u8(0); });
      w.box('minf', () => {
        w.box('smhd', () => { w.u32(0); w.u32(0); });
        w.box('dinf', () => w.box('dref', () => { w.u32(0); w.u32(1); w.box('url ', () => w.u32(1)); }));
        w.box('stbl', () => {
          w.box('stsd', () => {
            w.u32(0); w.u32(1);
            w.box('mp4a', () => {
              w.zeros(6); w.u16(1); w.zeros(8);
              w.u16(s.channels); w.u16(16); w.u32(0); w.u32(s.sampleRate * 65536);
              w.box('esds', () => {
                const c = s.config.length;
                w.u32(0);
                w.u8(3); w.u8(3 + 2 + 13 + 2 + c + 3); w.u16(id); w.u8(0);
                w.u8(4); w.u8(13 + 2 + c); w.u8(0x40); w.u8(0x15); w.u8(0); w.u16(0x1800); w.u32(s.bitRate); w.u32(s.bitRate);
                w.u8(5); w.u8(c); w.raw(s.config);
                w.u8(6); w.u8(1); w.u8(2);
              });
            });
          });
          w.box('stts', () => { w.u32(0); w.u32(1); w.u32(count); w.u32(FRAME); });
          w.box('stsc', () => {
            const rest = count % perChunk;
            const full = Math.floor(count / perChunk);
            w.u32(0);
            w.u32((full > 0 ? 1 : 0) + (rest > 0 ? 1 : 0));
            if (full > 0) { w.u32(1); w.u32(perChunk); w.u32(1); }
            if (rest > 0) { w.u32(full + 1); w.u32(rest); w.u32(1); }
          });
          w.box('stsz', () => { w.u32(0); w.u32(0); w.u32(count); for (let i = 0; i < count; i++) w.u32(s.sizes[i]); });
          places(w, chunkPlaces, wide);
        });
      });
    });
  });
}

const total = sizes => {
  let sum = 0;
  for (let i = 0; i < sizes.length; i++) sum += sizes[i];
  return sum;
};

// An .m4a with nothing but the sound. out(bytes) takes the file front to back.
export function writeM4a(sound, out, progress = () => {}) {
  const data = total(sound.sizes);
  const head = place => {
    const w = new Writer(sound.sizes.length * 4 + 2048);
    w.box('ftyp', () => { w.text('M4A '); w.u32(0x200); w.text('M4A isommp42'); });
    w.box('moov', () => {
      w.box('mvhd', () => {
        w.u32(0); w.u32(0); w.u32(0); w.u32(MOVIE_SCALE); w.u32(sound.startMs + Math.floor(sound.samples * MOVIE_SCALE / sound.sampleRate));
        w.u32(0x10000); w.u16(0x100); w.zeros(10);
        matrix(w);
        w.zeros(24);
        w.u32(2);
      });
      soundTrack(w, sound, 1, MOVIE_SCALE, [place], sound.sizes.length, false);
    });
    w.u32(data + 8);
    w.text('mdat');
    return w.done();
  };
  const first = head(head(0).length);
  out(first);
  for (let at = 0; at < data;) {
    const n = Math.min(COPY, data - at);
    out(sound.data.read(at, n));
    at += n;
    progress(at / data);
  }
}

// A video whose picture is taken over untouched. openMovie() gives null if this is no MP4/MOV, has no picture, or is
// stored in a way that cannot be taken over.
export function openMovie(file) {
  const found = index(file);
  if (!found) return null;
  try {
    return movie(file, found.ftyp, found.moov);
  } catch {
    return null;
  }
}

function movie(file, ftyp, moov) {
  const top = boxes(moov, 0, moov.length);
  const mvhd = must(top.find(x => x.type === 'mvhd'));
  const movieScale = get32(moov, mvhd.body + (moov[mvhd.body] === 1 ? 20 : 12));
  const handler = trak => typeAt(moov, child(moov, trak, 'mdia', 'hdlr').body + 8);
  const soundIds = [];
  const kept = [];

  function chunks(trak, track) {
    const stbl = child(moov, trak, 'mdia', 'minf', 'stbl');
    const tables = boxes(moov, stbl.body, stbl.end);
    const table = (...names) => must(tables.find(x => names.includes(x.type)));
    const mdhd = child(moov, trak, 'mdia', 'mdhd').body;
    const scale = get32(moov, mdhd + (moov[mdhd] === 1 ? 20 : 12));
    const at = table('stco', 'co64');
    const wide = at.type === 'co64';
    const n = get32(moov, at.body + 4);
    const stsc = table('stsc').body;
    const runs = get32(moov, stsc + 4);
    const stsz = table('stsz').body;
    const same = get32(moov, stsz + 4);
    const stts = table('stts').body;
    const steps = get32(moov, stts + 4);
    const out = [];
    let run = 0, sample = 0, step = 0, time = 0;
    let left = steps > 0 ? get32(moov, stts + 8) : 0;
    for (let c = 0; c < n; c++) {
      while (run + 1 < runs && get32(moov, stsc + 8 + 12 * (run + 1)) <= c + 1) run++;
      const samples = get32(moov, stsc + 8 + 12 * run + 4);
      let size = 0;
      const began = time;
      for (let s = 0; s < samples; s++) {
        size += same > 0 ? same : get32(moov, stsz + 12 + 4 * (sample + s));
        while (left === 0 && step + 1 < steps) left = get32(moov, stts + 8 + 8 * ++step);
        if (left > 0) {
          time += get32(moov, stts + 8 + 8 * step + 4);
          left--;
        }
      }
      sample += samples;
      const from = wide ? get64(moov, at.body + 8 + 8 * c) : get32(moov, at.body + 8 + 4 * c);
      if (!(from + size <= file.size)) throw new Error('outside the file');
      out.push({ track, from, size, time: began / scale });
    }
    return out;
  }

  for (const trak of top.filter(x => x.type === 'trak')) {
    if (handler(trak) === 'soun') {
      const tkhd = child(moov, trak, 'tkhd');
      soundIds.push(get32(moov, tkhd.body + (moov[tkhd.body] === 1 ? 20 : 12)));
    } else {
      kept.push({ box: trak, chunks: chunks(trak, kept.length) });
    }
  }
  if (!kept.some(k => handler(k.box) === 'vide')) throw new Error('no picture');

  // Copies one box of the original index, with new places for the data of its track.
  function copyBox(w, box, to, wide) {
    if (to && (box.type === 'stco' || box.type === 'co64')) places(w, to, wide);
    else if (to && CONTAINERS.has(box.type)) {
      w.box(box.type, () => {
        const inner = boxes(moov, box.body, box.end);
        for (const x of inner) copyBox(w, x, to, wide);
        w.raw(moov, inner.length ? inner[inner.length - 1].end : box.body, box.end);
      });
    } else w.raw(moov, box.start, box.end);
  }

  function newIndex(sound, to, soundPlaces, perChunk, wide) {
    const w = new Writer(moov.length + sound.sizes.length * 4 + 4096);
    w.box('moov', () => {
      const header = must(top.find(x => x.type === 'mvhd'));
      const at = w.size;
      w.raw(moov, header.start, header.end);
      // The film lasts as long as its longest track; a new track gets the next free number.
      const body = at + (header.body - header.start);
      const long = moov[header.body] === 1;
      const length = Math.floor(sound.startMs * movieScale / 1000) + Math.floor(sound.samples * movieScale / sound.sampleRate);
      if (long) {
        if (get64(w.bytes, body + 24) < length) { put32(w.bytes, body + 24, Math.floor(length / U32)); put32(w.bytes, body + 28, length % U32); }
      } else if (get32(w.bytes, body + 16) < length) put32(w.bytes, body + 16, length);
      const nextId = body + (long ? 108 : 96);
      let id = soundIds[0];
      if (id === undefined) {
        id = get32(w.bytes, nextId);
        put32(w.bytes, nextId, id + 1);
      }
      let track = 0, written = false;
      for (const box of top) {
        if (box.type === 'mvhd') continue;
        if (box.type !== 'trak') w.raw(moov, box.start, box.end);
        else if (track < kept.length && kept[track].box === box) {
          copyBox(w, box, to[track], wide);
          track++;
        }
        if (!written && track === kept.length) {
          soundTrack(w, sound, id, movieScale, soundPlaces, perChunk, wide);
          written = true;
        }
      }
    });
    return w.done();
  }

  // Where everything goes in the new file: the original's chunks in their old order, the new sound in between.
  function plan(sound) {
    const count = sound.sizes.length;
    const order = [];
    const perChunk = Math.max(1, Math.floor(sound.sampleRate / 2 / FRAME)); // half a second of sound at a time
    const soundChunks = Math.ceil(count / perChunk);
    const to = kept.map(k => new Array(k.chunks.length).fill(0));
    const soundPlaces = new Array(soundChunks).fill(0);
    const pictures = kept.flatMap(k => k.chunks).sort((a, b) => a.from - b.from);
    const sizes = Array.from({ length: soundChunks }, (_, c) => {
      let sum = 0;
      for (let i = c * perChunk; i < Math.min(count, (c + 1) * perChunk); i++) sum += sound.sizes[i];
      return sum;
    });
    let from = 0, next = 0;
    const soundTime = c => sound.startMs / 1000 + c * perChunk * FRAME / sound.sampleRate;
    const addSound = () => {
      order.push({ track: -1, from, size: sizes[next] });
      from += sizes[next++];
    };
    for (const chunk of pictures) {
      while (next < soundChunks && soundTime(next) <= chunk.time) addSound();
      order.push(chunk);
    }
    while (next < soundChunks) addSound();

    const data = order.reduce((a, c) => a + c.size, 0);
    const wide = data + moov.length * 2 + count * 4 + 100_000 > 0xffffffff;
    const long = data + 8 > 0xffffffff;
    const moovSize = newIndex(sound, to, soundPlaces, perChunk, wide).length;
    let at = ftyp.length + moovSize + (long ? 16 : 8);
    const filled = kept.map(() => 0);
    let filledSound = 0;
    for (const chunk of order) {
      if (chunk.track === -1) soundPlaces[filledSound++] = at;
      else to[chunk.track][filled[chunk.track]++] = at;
      at += chunk.size;
    }
    const w = new Writer(ftyp.length + moovSize + 16);
    w.raw(ftyp);
    w.raw(newIndex(sound, to, soundPlaces, perChunk, wide));
    w.u32(long ? 1 : data + 8);
    w.text('mdat');
    if (long) w.u64(data + 16);
    return { order, head: w.done(), total: at };
  }

  return {
    sounds: soundIds.length, // how many sound tracks the original has
    sizeWith: sound => plan(sound).total,
    // Writes the whole new file in one go, front to back.
    write(sound, out, progress = () => {}) {
      const p = plan(sound);
      out(p.head);
      let written = p.head.length;
      for (const chunk of p.order) {
        copy(chunk.track === -1 ? sound.data : file, chunk.from, chunk.size, out);
        written += chunk.size;
        progress(written / p.total);
      }
    },
  };
}

// ---- the sound track of an MP4/MOV file, read from the file's own index

const UNCOMPRESSED = new Set(['sowt', 'twos', 'lpcm', 'in24', 'in32', 'fl32', 'fl64', 'ipcm', 'fpcm']);
const COMPRESSED = new Set(['mp4a', 'alac', '.mp3', 'ac-3', 'ec-3', 'Opus', 'samr', 'sawb']);

// {codec, objectType, config, sampleRate, channels, pcm, edits, mediaSeconds, places, sizes}; null if there is no such
// file, no sound, or sound stored in a way this does not know. A spatial track ("apac") is never the one chosen.
export function openSound(file) {
  const found = index(file);
  if (!found) return null;
  const { moov } = found;
  try {
    const top = boxes(moov, 0, moov.length);
    const mvhd = must(top.find(x => x.type === 'mvhd'));
    const movieScale = get32(moov, mvhd.body + (moov[mvhd.body] === 1 ? 20 : 12));
    for (const trak of top.filter(x => x.type === 'trak')) {
      const out = readSound(file, moov, trak, movieScale);
      if (out) return out;
    }
    return null;
  } catch {
    return null;
  }
}

function readSound(file, b, trak, movieScale) {
  if (typeAt(b, child(b, trak, 'mdia', 'hdlr').body + 8) !== 'soun') return null;
  const stbl = child(b, trak, 'mdia', 'minf', 'stbl');
  const stsd = child(b, stbl, 'stsd');
  const entry = must(boxes(b, stsd.body + 8, stsd.end)[0]);
  if (!UNCOMPRESSED.has(entry.type) && !COMPRESSED.has(entry.type)) return null;

  // The description: the plain one, or QuickTime's longer versions 1 and 2.
  const at = entry.body;
  const version = get16(b, at + 8);
  let channels = get16(b, at + 16);
  let bits = get16(b, at + 18);
  let rate = get16(b, at + 24);
  let flags = 0;
  let inner = at + 28;
  if (version === 1) inner += 16;
  if (version === 2) {
    const view = new DataView(b.buffer, b.byteOffset);
    rate = Math.trunc(view.getFloat64(at + 32));
    channels = get32(b, at + 40);
    bits = get32(b, at + 48);
    flags = get32(b, at + 52);
    inner += 36;
  }
  let extra = boxes(b, Math.min(inner, entry.end), entry.end);
  const wave = extra.find(x => x.type === 'wave');
  if (wave) extra = extra.concat(boxes(b, wave.body, wave.end));

  let config = new Uint8Array(0);
  let objectType = 0;
  const esds = extra.find(x => x.type === 'esds');
  if (esds) [objectType, config] = descriptors(b, esds.body + 4, esds.end);
  const own = extra.find(x => x.type === 'alac' || x.type === 'dOps');
  if (own) config = b.slice(own.body, own.end);
  const enda = extra.find(x => x.type === 'enda');
  const little = enda ? b[enda.end - 1] === 1 : false;
  const pcmOf = (bits, float, bigEndian, signed = true) => ({ bits, float, bigEndian, signed });
  let pcm = null;
  if (entry.type === 'sowt') pcm = pcmOf(bits === 8 ? 8 : 16, false, false);
  else if (entry.type === 'twos') pcm = pcmOf(bits === 8 ? 8 : 16, false, true);
  else if (entry.type === 'in24') pcm = pcmOf(24, false, !little);
  else if (entry.type === 'in32') pcm = pcmOf(32, false, !little);
  else if (entry.type === 'fl32') pcm = pcmOf(32, true, !little);
  else if (entry.type === 'fl64') pcm = pcmOf(64, true, !little);
  else if (entry.type === 'lpcm') pcm = pcmOf(bits, (flags & 1) !== 0, (flags & 2) !== 0, (flags & 5) !== 0);
  else if (entry.type === 'ipcm' || entry.type === 'fpcm') {
    const c = must(extra.find(x => x.type === 'pcmC'));
    pcm = pcmOf(b[c.body + 5], entry.type === 'fpcm', (b[c.body + 4] & 1) === 0);
  }
  if (channels < 1 || (rate < 1 && pcm)) return null;

  const mdhd = child(b, trak, 'mdia', 'mdhd').body;
  const wide = b[mdhd] === 1;
  const scale = get32(b, mdhd + (wide ? 20 : 12));
  const mediaSeconds = (wide ? get64(b, mdhd + 24) : get32(b, mdhd + 16)) / scale;
  const [placesAt, sizes] = frames(b, stbl, pcm ? (pcm.bits >> 3) * channels : null);
  for (let i = 0; i < sizes.length; i++) if (placesAt[i] + sizes[i] > file.size) return null;
  const list = edits(b, trak, movieScale, scale);
  if (!list) return null;
  return { codec: entry.type, objectType, config, sampleRate: rate, channels, pcm, edits: list, mediaSeconds, places: placesAt, sizes };
}

// Object type and decoder configuration out of an "esds".
function descriptors(b, from, end) {
  let at = from, kind = 0, config = new Uint8Array(0);
  while (at < end) {
    const tag = b[at++];
    let size = 0, v;
    do {
      v = b[at++];
      size = (size << 7) | (v & 0x7f);
    } while (v & 0x80 && at < end);
    if (tag === 3) {
      const f = b[at + 2];
      at += 3 + (f & 0x80 ? 2 : 0) + (f & 0x40 ? 1 + b[at + 3] : 0) + (f & 0x20 ? 2 : 0);
    } else if (tag === 4) {
      kind = b[at];
      at += 13;
    } else if (tag === 5) {
      config = b.slice(at, Math.min(end, at + size));
      at += size;
    } else at += size;
  }
  return [kind, config];
}

// Null for lists that play the track backwards, twice or at another speed.
function edits(b, trak, movieScale, scale) {
  const edts = boxes(b, trak.body, trak.end).find(x => x.type === 'edts');
  const elst = edts && boxes(b, edts.body, edts.end).find(x => x.type === 'elst');
  if (!elst) return [];
  const wide = b[elst.body] === 1;
  const step = wide ? 20 : 12;
  const out = [];
  let last = 0;
  for (let i = 0; i < get32(b, elst.body + 4); i++) {
    const at = elst.body + 8 + i * step;
    const seconds = (wide ? get64(b, at) : get32(b, at)) / movieScale;
    const raw = wide ? get64(b, at + 8) : get32(b, at + 4);
    const negative = wide ? raw >= 2 ** 63 : raw >= 2 ** 31;
    if (negative) {
      out.push({ from: null, seconds });
      continue;
    }
    if (get32(b, at + step - 4) !== 0x10000 || raw / scale < last - 0.001) return null;
    out.push({ from: raw / scale, seconds });
    last = raw / scale + seconds;
  }
  return out;
}

function frames(b, stbl, pcmFrame) {
  const tables = boxes(b, stbl.body, stbl.end);
  const table = (...names) => must(tables.find(x => names.includes(x.type)));
  const chunks = table('stco', 'co64');
  const wide = chunks.type === 'co64';
  const stsc = table('stsc').body;
  const runs = get32(b, stsc + 4);
  const stsz = table('stsz').body;
  const same = get32(b, stsz + 4);
  const n = get32(b, chunks.body + 4);
  const placesAt = [], sizes = [];
  let run = 0, sample = 0;
  for (let c = 0; c < n; c++) {
    while (run + 1 < runs && get32(b, stsc + 8 + 12 * (run + 1)) <= c + 1) run++;
    const samples = get32(b, stsc + 8 + 12 * run + 4);
    let at = wide ? get64(b, chunks.body + 8 + 8 * c) : get32(b, chunks.body + 8 + 4 * c);
    if (pcmFrame !== null) { // a whole chunk at a time
      placesAt.push(at);
      sizes.push(samples * pcmFrame);
    } else {
      for (let s = 0; s < samples; s++) {
        const size = same > 0 ? same : get32(b, stsz + 12 + 4 * sample);
        placesAt.push(at);
        sizes.push(size);
        at += size;
        sample++;
      }
    }
  }
  return [placesAt, sizes];
}

// Uncompressed bytes as numbers from -1 to 1.
export function decodePcm(pcm, bytes) {
  const width = pcm.bits >> 3;
  const out = new Float32Array(Math.floor(bytes.length / width));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = !pcm.bigEndian;
  for (let i = 0; i < out.length; i++) {
    const at = i * width;
    if (pcm.float) out[i] = pcm.bits === 64 ? view.getFloat64(at, little) : view.getFloat32(at, little);
    else if (pcm.bits === 16) out[i] = view.getInt16(at, little) / 32768;
    else if (pcm.bits === 24) {
      const v = little ? bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) : bytes[at + 2] | (bytes[at + 1] << 8) | (bytes[at] << 16);
      out[i] = ((v << 8) >> 8) / 8388608;
    } else if (pcm.bits === 32) out[i] = view.getInt32(at, little) / 2147483648;
    else out[i] = pcm.signed ? view.getInt8(at) / 128 : (bytes[at] - 128) / 128;
  }
  return out;
}

// The track's sound laid onto the film's timeline the way a player does: run-up and trimmed parts left out, gaps
// silent. `media` is a source of blocks (see audio.js); what comes out starts at the film's 0:00.
export function onTimeline(media, list) {
  const rate = media.sampleRate, channels = media.channels;
  if (!list.length) return media;
  let edit = 0, filmSeconds = 0, given = 0, heard = 0, block = new Float32Array(0), used = 0;

  // Up to `most` frames of the track from frame `start` on; null at its end.
  async function take(start, most) {
    for (;;) {
      const here = heard - block.length / channels + used;
      if (used < block.length / channels) {
        if (here < start) {
          used += Math.min(start - here, block.length / channels - used);
          continue;
        }
        const n = Math.min(most, block.length / channels - used);
        used += n;
        return block.slice((used - n) * channels, used * channels);
      }
      block = await media.next();
      if (!block) { block = new Float32Array(0); used = 0; return null; }
      heard += block.length / channels;
      used = 0;
    }
  }

  return {
    sampleRate: rate,
    channels,
    expectedFrames: Math.round(list.reduce((a, e) => a + e.seconds, 0) * rate) || media.expectedFrames,
    async next() {
      while (edit < list.length) {
        const now = list[edit];
        const whole = now.seconds === 0 && edit === list.length - 1; // "to the end"
        const end = Math.round((filmSeconds + now.seconds) * rate);
        if (!whole && given >= end) {
          filmSeconds += now.seconds;
          edit++;
          continue;
        }
        const missing = whole ? rate : Math.min(end - given, rate);
        const start = now.from === null ? null : Math.round(now.from * rate) + given - Math.round(filmSeconds * rate);
        let out = start === null ? null : await take(start, missing);
        if (!out) {
          if (start !== null && (whole || edit === list.length - 1)) return null; // the track ends here
          out = new Float32Array(missing * channels);
        }
        given += out.length / channels;
        return out;
      }
      return null;
    },
    close: () => media.close?.(),
  };
}
