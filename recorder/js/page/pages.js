// The quiet pages and the questions, over the screen (the app's Pages.kt), as in SOL Beam: licences, a coffee, what to
// do with a recording, its new name, "Delete?", and a card that waits.
import { word } from './words.js';
import { CONFIG } from '../config.js';
import { Qr } from '../qr.js';

const PARTS = ['onnxruntime', 'deepfilternet', 'inter', 'tabler'];
// a phone or a tablet: a finger, and no mouse
const isPhone = () => matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
const make = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};

/** [text] as a QR code, every dot 4 pixels, on white with its quiet edge. */
function showCode(canvas, text) {
  const data = new TextEncoder().encode(text);
  const version = Qr.versionFor(data.length), n = Qr.side(version), dots = Qr.dots(data, version);
  canvas.width = canvas.height = (n + 8) * 4;
  const pen = canvas.getContext('2d');
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (dots[y * n + x]) pen.fillRect((x + 4) * 4, (y + 4) * 4, 4, 4);
}

export class Pages {
  constructor(root) {
    this.root = root;
    this.open = null;
    this.back = null;
    this.version = null; // a promise of the running version's first letters
  }

  close() {
    if (!this.open) return false;
    this.open.remove();
    this.open = null;
    this.back?.focus?.({ preventScroll: true });
    return true;
  }

  show(element) {
    this.close();
    this.back = document.activeElement;
    this.open = element;
    this.root.append(element);
    element.querySelector('button, a, input')?.focus({ preventScroll: true });
  }

  async licences() {
    const list = make('div', { className: 'licences' });
    if (CONFIG.makerLink) list.append(make('a', { href: CONFIG.makerLink, rel: 'noopener noreferrer', target: '_blank', textContent: CONFIG.makerHandle }));
    list.append(make('h2', { textContent: word('made_with') }));
    const page = make('section', { className: 'page' }, list, make('button', { type: 'button', className: 'soft', textContent: word('close'), onclick: () => this.close() }));
    page.setAttribute('aria-label', word('licences'));
    this.show(page);
    for (const part of PARTS) {
      try {
        const text = await (await fetch(new URL(`../../licences/${part}.txt`, import.meta.url))).text();
        const [name, ...rest] = text.split('\n');
        list.append(make('h3', { textContent: name }), make('pre', { textContent: rest.join('\n') }));
      } catch { /* not kept yet and no network */ }
    }
    list.append(make('p', { className: 'version', textContent: word('kept') }));
    const version = await this.version;
    if (version) list.append(make('p', { className: 'version', textContent: `${word('version')} ${version}` }));
  }

  /** Safari has no button for it that a page could press: two steps, in words. */
  addToHome() {
    this.card(word('install'), word('add_home_how'), [
      make('button', { type: 'button', className: 'answer primary', textContent: word('done'), onclick: () => this.close() }),
    ]);
  }

  coffee() {
    const phone = isPhone(); // there an app for UPI may open; a computer shows a code for the phone instead
    const code = make('canvas', { className: 'pay-code' });
    code.setAttribute('role', 'img');
    code.setAttribute('aria-label', word('coffee_scan'));
    let rupees = 100;
    const amount = make('input', { type: 'number', min: '1', inputMode: 'numeric', value: String(rupees) });
    amount.setAttribute('aria-label', word('coffee_amount'));
    const pay = make('a', { className: 'answer primary', textContent: word('coffee_pay') });
    const link = () => {
      const q = new URLSearchParams({ pa: CONFIG.tipUpiId, pn: CONFIG.tipName, am: String(rupees), cu: 'INR', tn: word('coffee_note') });
      pay.href = `upi://pay?${q.toString().replace(/\+/g, '%20').replace('%40', '@')}`; // the @ as it is, as payment codes everywhere have it
      if (!phone) showCode(code, pay.getAttribute('href'));
    };
    const set = v => {
      rupees = Math.max(1, Math.round(v) || 1);
      amount.value = String(rupees);
      link();
    };
    amount.oninput = () => {
      rupees = Math.max(1, Math.round(Number(amount.value)) || 1);
      link();
    };
    pay.onclick = () => setTimeout(() => this.close(), 300);
    link();
    const step = (label, by) => {
      const b = make('button', { type: 'button', className: 'soft', textContent: by < 0 ? '−' : '+', onclick: () => set(Math.max(50, rupees + by)) });
      b.setAttribute('aria-label', label);
      return b;
    };
    this.card(word('coffee'), word('coffee_about'), [
      make('div', { className: 'amount' }, step(word('coffee_less'), -50), make('label', {}, word('rupee'), amount), step(word('coffee_more'), 50)),
      ...(phone ? [pay] : [code, make('p', { className: 'scan', textContent: word('coffee_scan') })]),
      make('p', { className: 'payee', textContent: CONFIG.tipName }),
      make('button', { type: 'button', className: 'answer quiet', textContent: word('coffee_not_now'), onclick: () => this.close() }),
    ]);
  }

  /** A new name. keep(name) is told it; an empty one changes nothing. */
  rename(name, keep) {
    const field = make('input', { type: 'text', className: 'field', value: name, maxLength: 80, autocomplete: 'off', spellcheck: false });
    field.setAttribute('aria-label', word('name'));
    const save = () => {
      const said = field.value.trim();
      this.close();
      if (said && said !== name) keep(said);
    };
    field.onkeydown = e => { if (e.key === 'Enter') save(); };
    this.card(word('rename'), '', [
      field,
      make('button', { type: 'button', className: 'answer primary', textContent: word('rename_done'), onclick: save }),
      make('button', { type: 'button', className: 'answer quiet', textContent: word('not_now'), onclick: () => this.close() }),
    ]);
    field.focus({ preventScroll: true });
    field.select();
  }

  /** A card that waits for something; tell(text) says how far it is, gone() = somebody closed it. */
  waiting(title, cancel) {
    this.card(title, '0 %', [make('button', { type: 'button', className: 'answer quiet', textContent: word('cancel'), onclick: () => { this.close(); cancel(); } })]);
    const card = this.open;
    return { tell: text => { card.querySelector('p').textContent = text; }, gone: () => this.open !== card, close: () => { if (this.open === card) this.close(); } };
  }

  /** One question and its answers, the main one white, the last only a text. [answers]: [label, primary, action]. */
  ask(title, about, answers) {
    this.card(title, about, answers.map(([label, primary, action]) => make('button', {
      type: 'button', className: `answer ${primary === true ? 'primary' : primary === false ? 'second' : 'quiet'}`, textContent: label,
      onclick: () => {
        this.close();
        action?.();
      },
    })));
  }

  card(title, about, children) {
    const card = make('div', { className: 'card' }, make('h2', { textContent: title }), ...(about ? [make('p', { textContent: about })] : []), ...children);
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', title);
    this.show(make('section', { className: 'dim' }, card));
  }
}
