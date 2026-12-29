// Numbers on demand (only with ?numbers in the address): a small grey text at the top, made for a screenshot, renewed
// once a second. No file or recording names, and nothing leaves the page.
import { processing } from './said.js';

/** [parts]() = {screen, mic, level, job, version, aac, storage}. */
export function numbers(root, parts) {
  const box = document.createElement('pre');
  box.id = 'numbers';
  box.setAttribute('aria-hidden', 'true');
  root.append(box);
  const tick = async () => {
    const { screen, mic, job, version, aac, player } = parts();
    let room = '?';
    try {
      const e = await navigator.storage.estimate();
      room = `${(e.usage / 1e6).toFixed(1)} of ${(e.quota / 1e9).toFixed(1)} GB kept`.replace(' of', ' MB of');
    } catch { /* not told */ }
    box.textContent = [
      `screen ${Math.round(screen.width * screen.dpr)} x ${Math.round(screen.height * screen.dpr)} px, dpr ${+screen.dpr.toFixed(3)}; ${screen.phase}`,
      mic ? `microphone ${mic.rate} Hz, ${processing(mic.settings)}` : 'microphone off',
      job ? `cleaning ${job.seconds.toFixed(0)} s of sound: ${job.took.toFixed(1)} s${job.done ? `, ${(job.seconds / job.took).toFixed(1)} x real time` : ''}` : 'nothing cleaned yet',
      `sound out ${aac === null ? '?' : aac ? '.m4a (AAC)' : '.wav'}; player ${player ? `${player.playing ? 'playing' : 'still'} at ${player.position.toFixed(1)} s` : 'closed'}`,
      `${room}; version ${version ?? '?'}`,
    ].join('\n');
  };
  setInterval(tick, 1000);
  tick();
}
