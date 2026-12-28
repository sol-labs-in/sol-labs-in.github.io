// The sending half: holds the file and draws screens of codes ahead of time, when asked.
import { Show } from '../show.js';
import { Sender, sha256 } from '../sender.js';

let show = null;

onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'file') {
      const sender = new Sender(m.bytes, m.name, m.kind, m.id, await sha256(m.bytes));
      show = new Show(sender, m.width, m.height, m.refresh, { pixelsPerMm: m.pixelsPerMm });
      postMessage({ type: 'ready', card: { name: sender.card.name, kind: sender.card.kind, size: sender.card.size }, id: sender.id, level: show.level, top: show.steps.length - 1, pieces: sender.plan.pieces });
    } else if (m.type === 'resize') {
      show.level = m.level;
      show.resize(m.width, m.height);
      postMessage({ type: 'resized', level: show.level, first: show.firstStep(), top: show.steps.length - 1, round: m.round });
    } else if (m.type === 'draw') {
      show.level = m.level;
      show.trial = m.trial;
      show.heard = m.heard;
      show.count = m.count;
      show.stopping = m.stopping;
      const screen = show.draw();
      const wall = screen.step.wall;
      postMessage({
        type: 'screen', round: m.round, dots: screen.dots, hold: screen.hold, level: screen.level,
        wall: { width: wall.width, height: wall.height, dot: wall.dot, cols: wall.cols, rows: wall.rows }, blips: screen.step.blips, perSecond: screen.step.perSecond,
      }, [screen.dots.buffer]);
    }
  } catch (e) {
    postMessage({ type: 'failed', trouble: e instanceof RangeError ? 'NO_MEMORY' : 'CANNOT_READ', why: String(e) });
  }
};
