// Numbers on demand (only with ?numbers in the address): a small grey text over the sending and receiving screens, made
// for a screenshot, renewed once a second; the last values stay after the end. No file or device names, and nothing
// leaves the page.

/** The room the text takes on the sending screen, in CSS pixels: the codes keep out of it (nothing may lie over them). */
export const BAND = 92;

const percent = (part, whole) => (whole > 0 ? `${Math.round(100 * part / whole)} %` : '-');
const ago = at => `${Math.max(0, Math.round((performance.now() - at) / 1000))} s ago`;
const hz = n => (n ? `${n} Hz` : '?');

/** What a track says of the three processings that would swallow high sounds. */
export function processing(settings) {
  if (!settings) return 'processing: not told';
  const names = [['echoCancellation', 'echo cancel'], ['noiseSuppression', 'noise suppress'], ['autoGainControl', 'auto gain']];
  const on = names.filter(([k]) => settings[k] === true || (typeof settings[k] === 'string' && settings[k] !== 'none')).map(([, n]) => n);
  const unknown = names.filter(([k]) => settings[k] === undefined).map(([, n]) => n);
  return `${on.length ? `ON: ${on.join(', ')}` : 'processing off'}${unknown.length ? ` (not told: ${unknown.join(', ')})` : ''}`;
}

export function sendingLines(sending, screen, display, version) {
  const d = screen.dpr;
  const s = sending.shown;
  const mic = { ...sending.mic, ...(sending.hearing?.info() ?? {}) }; // as it is at this moment
  if (sending.hearing) mic.state = 'on';
  const heard = sending.lastHeard;
  return [
    `screen ${Math.round(screen.width * d)} x ${Math.round(screen.height * d)} px, dpr ${+d.toFixed(3)}, ${display.pixelsPerMm.toFixed(1)} px a mm (guessed), ${display.refresh} Hz`,
    s ? `speed ${s.level + 1} of ${sending.top + 1}: ${s.wall.cols} x ${s.wall.rows} codes x ${s.blips}, ${s.wall.dot} px a dot, ${s.perSecond} a second (${sending.rate1.toFixed(0)} shown)` : 'no codes yet',
    `microphone ${mic.state}${mic.rate ? `, ${hz(mic.rate)}` : ''}${mic.contextState ? `, its sound ${mic.contextState} ${hz(mic.contextRate)}` : ''}`,
    mic.state === 'on' ? `${processing(mic.settings)}, ${mic.pieces} pieces of sound` : 'processing: -',
    heard ? `heard "${heard.text}" ${ago(heard.at)} (${heard.count} heard)` : 'nothing heard yet',
    "brightness: a page can't set it",
    `version ${version ?? '?'}`,
  ];
}

/** [before] = the counts a second ago; returns the lines and the counts now. */
export function receivingLines(receiving, sound, before, version) {
  const now = performance.now();
  const st = receiving.stats ?? { taken: 0, readable: 0, codes: 0, ms: 0, pixelsADot: 0, shown: 0, got: 0, step: null, steps: 0 };
  const frames = receiving.camera.frames;
  const count = { at: now, taken: st.taken, readable: st.readable, codes: st.codes, shown: st.shown, got: st.got, frames };
  const was = before ?? { at: now - 1000, taken: 0, readable: 0, codes: 0, shown: 0, got: 0, frames: 0 };
  const seconds = Math.max(0.2, (now - was.at) / 1000);
  const taken = st.taken - was.taken;
  const settings = receiving.camera.settings();
  const [w, h] = receiving.camera.size;
  const word = receiving.said;
  return {
    count,
    lines: [
      `camera ${w} x ${h}, ${settings?.frameRate ? Math.round(settings.frameRate) : '?'} fps said, ${((frames - was.frames) / seconds).toFixed(0)} come; ${receiving.path ?? 'no picture read yet'}`,
      `${receiving.pool.readers.length} readers, ${(taken / seconds).toFixed(1)} pictures a second, ${st.ms.toFixed(0)} ms a picture (middle)`,
      `readable ${percent(st.readable - was.readable, taken)}, ${taken > 0 ? ((st.codes - was.codes) / taken).toFixed(1) : '-'} codes a picture, ${st.pixelsADot.toFixed(1)} px a dot`,
      `speed ${st.step === null ? '-' : st.step + 1} of ${st.steps || '-'}, caught ${percent(st.got - was.got, st.shown - was.shown)}${st.slow ? ' of the screens looked at' : ''}`,
      `${word ? `chirped "${word.text}" ${ago(word.at)}` : 'nothing chirped yet'}; sound ${sound.state}${sound.rate ? ` ${hz(sound.rate)}` : ''}`,
      `version ${version ?? '?'}`,
    ],
  };
}

/** [parts]() = {model, screen, sending, receiving, display, sound, version}. */
export function numbers(root, parts) {
  const box = document.createElement('pre');
  box.id = 'numbers';
  box.setAttribute('aria-hidden', 'true');
  box.hidden = true;
  root.append(box);
  let before = null, who = null, from = 0, kept = [], ended = false;
  const tick = () => {
    const { model, screen, sending, receiving, display, sound, version } = parts();
    const active = model.stage === 'SENDING' ? sending : ['LOOKING', 'BUILDING'].includes(model.stage) ? receiving : null;
    if (active) {
      if (active !== who) {
        who = active;
        before = null;
        from = performance.now();
      }
      ended = false;
      if (active === sending) {
        kept = sendingLines(sending, screen, display, version);
      } else {
        const r = receivingLines(receiving, sound, before, version);
        before = r.count;
        kept = r.lines;
      }
      box.textContent = kept.join('\n');
      box.hidden = false;
    } else if (who && !ended) {
      ended = true;
      const taken = who === receiving ? receiving.stats?.taken : null;
      const seconds = (performance.now() - from) / 1000;
      box.textContent = [...kept, `ended (${model.stage}) after ${seconds.toFixed(0)} s${taken ? `, ${(taken / seconds).toFixed(1)} pictures a second over the run` : ''}`].join('\n');
    }
  };
  setInterval(tick, 1000);
  return { tick };
}
