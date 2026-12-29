// A worker that is asked for one thing after another and answers each; ending it cancels whatever it does.

export class Cancelled extends Error {}

export function rpc(url, onEvent = () => {}) {
  let worker = null, n = 0;
  const waiting = new Map();
  const start = () => {
    worker = new Worker(url, { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.event) return onEvent(data);
      const w = waiting.get(data.n);
      if (!w) return;
      if (data.progress !== undefined) return w.progress?.(data.progress);
      waiting.delete(data.n);
      if (data.error !== undefined) w.reject(new Error(data.error));
      else w.resolve(data.result);
    };
    worker.onerror = e => {
      e.preventDefault();
      end(new Error('STOPPED'));
    };
  };
  const end = why => {
    worker?.terminate();
    worker = null;
    const all = [...waiting.values()];
    waiting.clear();
    for (const w of all) w.reject(why);
  };
  return {
    call(job, data = {}, { transfer = [], progress } = {}) {
      if (!worker) start();
      return new Promise((resolve, reject) => {
        waiting.set(++n, { resolve, reject, progress });
        worker.postMessage({ n, job, ...data }, transfer);
      });
    },
    get busy() { return waiting.size > 0; },
    get running() { return !!worker; },
    end: () => end(new Cancelled()),
  };
}
