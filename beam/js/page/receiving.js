// One sitting of receiving (the app's Receiving.kt): the camera's pictures go to the readers, what they find to the
// brain's worker, and what the brain says is chirped to the other side. Nothing is written here.
import { Catcher } from '../catcher.js';
import { Chirp } from '../chirp.js';
import { Camera } from './camera.js';
import { say } from './audio.js';
import { WITH_BRIGHTNESS } from '../see.js';

const CANCEL_SAID = 2;

let pool = null; // the workers: made once, kept while the page lives

function workers() {
  if (pool) return pool;
  const brain = new Worker(new URL('./brain-worker.js', import.meta.url), { type: 'module' });
  const readers = Array.from({ length: Catcher.readers(navigator.hardwareConcurrency || 4) }, () => {
    const worker = new Worker(new URL('./read-worker.js', import.meta.url), { type: 'module' });
    const channel = new MessageChannel();
    brain.postMessage({ type: 'reader', port: channel.port1 }, [channel.port1]);
    worker.postMessage({ type: 'port', port: channel.port2 }, [channel.port2]);
    return { worker, free: false };
  });
  pool = { brain, readers, sitting: 0 };
  return pool;
}

export class Receiving {
  /** [on] = {glance(glance, far, signal), trouble(t)}; [keep] = the files not to be taken again stay. */
  constructor(screen, video, dots, on, keep = false) {
    this.screen = screen;
    this.on = on;
    this.camera = new Camera(video);
    this.pool = workers();
    this.sitting = ++this.pool.sitting;
    this.alive = true;
    this.front = !document.hidden;
    this.looking = false;
    this.latest = null;
    this.farewell = null;
    this.speaking = false;
    this.waiting = null; // the file asked for
    this.stats = null;
    this.said = null; // the last word chirped: {text, at}
    this.path = null; // how the pictures' brightness is had
    this.pool.brain.onmessage = e => this.told(e.data);
    this.pool.brain.onerror = () => on.trouble('UNABLE');
    this.pool.brain.postMessage({ type: 'begin', sitting: this.sitting, keep });
    this.pool.brain.postMessage({ type: 'dots', dots });
    for (const r of this.pool.readers) {
      r.worker.onmessage = e => {
        if (e.data.type === 'free') {
          r.free = true;
          if (e.data.path) this.path = e.data.path;
          if (e.data.noFrames) this.pool.noFrames = true; // from now on, pictures the other way
        } else if (e.data.type === 'failed' && this.alive) on.trouble('UNABLE');
      };
      r.worker.onerror = () => this.alive && on.trouble('UNABLE');
    }
    this.mouth = setInterval(() => {
      if (this.alive && !this.speaking) this.pool.brain.postMessage({ type: 'mouth', front: this.front });
    }, 150);
  }

  dots(n) { this.pool.brain.postMessage({ type: 'dots', dots: n }); }

  async told(m) {
    if (m.type === 'glance') {
      if (!this.alive || m.sitting !== this.sitting) return;
      this.latest = m.glance;
      this.stats = m.stats;
      this.on.glance(m.glance, m.far, m.signal);
    } else if (m.type === 'word') {
      if (!this.alive || !m.word || this.speaking) return;
      this.speaking = true;
      this.said = { text: `${Chirp.name(m.word.what)} ${m.word.value}`, at: performance.now() };
      this.screen.el.under.dataset.said = this.said.text;
      await say(Chirp.say(m.word.what, m.word.value, m.id));
      this.speaking = false;
    } else if (m.type === 'file') {
      this.waiting?.(m.file);
      this.waiting = null;
    }
  }

  // ---- what the screen asks about the camera

  /** Width by height of the camera's whole picture; 0 = not known yet. */
  get shape() {
    const [w, h] = this.camera.size;
    return this.looking && w && h ? w / h : 0;
  }

  get pictured() { return this.camera.pictured; }
  get mirrored() { return this.camera.mirrored; }
  get canFlip() { return this.camera.canFlip; }

  /** Opens the camera; again after the page was away. Not once the file is here. */
  async look() {
    if (this.looking || !this.alive) return;
    this.looking = true;
    const trouble = await this.camera.open(video => this.picture(video));
    if (!this.alive || !this.looking) return;
    if (trouble) this.looking = false;
    this.on.trouble(trouble);
  }

  async picture(video) {
    const reader = this.pool.readers.find(r => r.free);
    if (!reader || !this.alive) return; // all busy: this picture is dropped
    reader.free = false;
    try {
      let picture = null, width = video.videoWidth, height = video.videoHeight;
      // The camera's frame itself where the browser hands it out: nothing is copied here, and the reader cuts it to the
      // codes' place before anything is. With brightness planes it is read as it lies (a code reads the same on its side).
      if (window.VideoFrame && window.OffscreenCanvas && !this.pool.noFrames) {
        picture = new VideoFrame(video);
        if (WITH_BRIGHTNESS.has(picture.format)) ({ width, height } = picture.visibleRect);
        else ({ displayWidth: width, displayHeight: height } = picture);
      }
      if (picture) {
        // ready
      } else if (window.OffscreenCanvas) {
        picture = await createImageBitmap(video);
        width = picture.width;
        height = picture.height;
      } else {
        this.still ??= document.createElement('canvas');
        this.still.width = width;
        this.still.height = height;
        const pen = this.still.getContext('2d', { willReadFrequently: true });
        pen.drawImage(video, 0, 0);
        picture = { data: pen.getImageData(0, 0, width, height).data, width, height };
      }
      if (!this.alive) {
        reader.free = true;
        return picture.close?.();
      }
      reader.worker.postMessage({ type: 'frame', picture, width, height, sitting: this.sitting }, [picture.data ? picture.data.buffer : picture]);
    } catch {
      reader.free = true;
    }
  }

  /** Lets go of the camera; what was caught stays in memory, and the chirps go on. */
  lookAway() {
    this.looking = false;
    this.camera.close();
  }

  flip() {
    if (!this.looking) return;
    this.camera.flip();
    this.lookAway();
    this.look();
  }

  /** The finished file, out of the brain. */
  file() {
    return new Promise(resolve => {
      this.waiting = resolve;
      this.pool.brain.postMessage({ type: 'file' });
    });
  }

  /** The person cancelled: the sitting ends at once, and the sender is told afterwards (if it was ever seen). */
  cancel() {
    const glance = this.latest;
    const id = this.front && glance && glance.stage !== 'ARRIVED' ? glance.id : null;
    this.stop();
    if (id !== null) {
      (async () => {
        for (let i = 0; i < CANCEL_SAID; i++) await say(Chirp.say(Chirp.CANCEL, 0, id));
      })();
    }
  }

  stop() {
    if (!this.alive) return;
    this.alive = false;
    clearInterval(this.mouth);
    this.lookAway();
    this.pool.brain.postMessage({ type: 'end' });
  }

  /** "Receive another": this sitting's camera and voice end, the brain keeps what it must not take again. */
  hand() {
    this.alive = false;
    clearInterval(this.mouth);
    this.lookAway();
  }
}
