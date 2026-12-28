// The quiet pages and the one question, over the screen (the app's Pages.kt): licences, a coffee, "Leave without
// saving?".
import { word } from './words.js';
import { CONFIG } from '../config.js';

const PARTS = ['zxing-cpp', 'zxing-wasm', 'inter', 'tabler'];
const make = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};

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
    const version = await this.version;
    if (version) list.append(make('p', { className: 'version', textContent: `${word('version')} ${version}` }));
  }

  coffee() {
    let rupees = 100;
    const amount = make('input', { type: 'number', min: '1', inputMode: 'numeric', value: String(rupees) });
    amount.setAttribute('aria-label', word('coffee_amount'));
    const pay = make('a', { className: 'answer primary', textContent: word('coffee_pay') });
    const link = () => {
      const q = new URLSearchParams({ pa: CONFIG.tipUpiId, pn: CONFIG.tipName, am: String(rupees), cu: 'INR', tn: word('coffee_note') });
      pay.href = `upi://pay?${q.toString().replace(/\+/g, '%20')}`;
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
      pay,
      make('button', { type: 'button', className: 'answer quiet', textContent: word('coffee_not_now'), onclick: () => this.close() }),
    ]);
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
    const card = make('div', { className: 'card' }, make('h2', { textContent: title }), make('p', { textContent: about }), ...children);
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', title);
    this.show(make('section', { className: 'dim' }, card));
  }
}
