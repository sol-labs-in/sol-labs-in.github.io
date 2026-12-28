// The receiving half of the engine, off the screen's thread: the receiver (it solves blocks), the gaze, the ladder, the
// talker and the receiving screen's story. Readers talk to it over ports of their own; the page hears a glance ten
// times a second and asks for the next word whenever the speaker is free.
import { Receiver } from '../receiver.js';
import { Talker } from '../talk.js';
import { Catcher } from '../catcher.js';
import { Looked } from '../looked.js';
import { Reception } from '../screen/flows.js';
import { SignalLight } from '../screen/signal.js';

let receiver = null, reception = null, talker = null, catcher = null, light = null;
let sitting = 0, dots = 32, latest = null;
const plans = new Map(); // the plan each reader is working on
const times = []; // the milliseconds of the last pictures
const middle = () => (times.length ? [...times].sort((a, b) => a - b)[times.length >> 1] : 0);

function begin(number, keep) {
  sitting = number;
  if (keep && receiver) reception.refuse(); // "Receive another": the file just received isn't taken again
  else receiver = new Receiver();
  reception = new Reception(receiver);
  talker = new Talker();
  catcher = new Catcher(receiver, talker, undefined, new Looked());
  light = new SignalLight();
  latest = null;
  times.length = 0;
  plans.clear();
}

function reader(port) {
  port.onmessage = ({ data: m }) => {
    const mine = m.sitting === sitting && catcher;
    if (m.type === 'plan') {
      if (!mine) return port.postMessage({ value: null });
      const plan = catcher.plan(m.width, m.height);
      plans.set(port, plan);
      port.postMessage({ value: { look: plan.look, ladder: plan.ladder, half: plan.half } });
    } else if (m.type === 'read') {
      const plan = plans.get(port);
      if (mine && plan) {
        catcher.lastMillis = m.ms;
        times.push(m.ms);
        if (times.length > 30) times.shift();
      }
      port.postMessage({ value: mine && plan ? catcher.took(plan, m.read) : false });
    } else if (mine) {
      catcher.sawBroken(m.finds, m.width, m.height);
    }
  };
}

function glance() {
  if (!reception) return;
  latest = reception.look(dots);
  const [shown, got] = catcher.judged;
  const signal = light.see(Math.floor(performance.now()), catcher.taken, catcher.readable, shown, got, catcher.trying);
  postMessage({
    type: 'glance', sitting, glance: latest, far: catcher.tooFar, signal,
    stats: {
      taken: catcher.taken, readable: catcher.readable, codes: catcher.codes, torn: catcher.torn, pixelsADot: catcher.pixelsADot, ms: middle(),
      shown, got, slow: catcher.looked.slow, step: receiver.says?.step ?? null, steps: receiver.speeds.length,
    },
  });
}

setInterval(glance, 100);

onmessage = ({ data: m }) => {
  if (m.type === 'reader') reader(m.port);
  else if (m.type === 'begin') begin(m.sitting, m.keep);
  else if (m.type === 'dots') dots = m.dots;
  else if (m.type === 'end') {
    sitting = 0;
    receiver = reception = talker = catcher = light = latest = null;
    plans.clear();
  } else if (m.type === 'mouth') {
    // "Arrived" is said only when the file is proven to be the right one.
    const id = latest?.id ?? null;
    const word = id === null || !m.front ? null : talker.next(latest.percent, reception.arrived);
    postMessage({ type: 'word', word, id });
  } else if (m.type === 'file') {
    if (!reception?.arrived) return postMessage({ type: 'file', file: null });
    try {
      const file = receiver.file();
      postMessage({ type: 'file', file }, [file.buffer]);
    } catch (e) {
      postMessage({ type: 'file', file: null, why: String(e) });
    }
  }
};
