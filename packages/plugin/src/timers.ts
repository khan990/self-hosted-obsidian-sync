// Timers for the sync engine that keep their pace while Obsidian is in the
// background, and that cannot stop working.
//
// Chromium slows timers in hidden or covered windows to once a second and,
// after five minutes, to once a minute; timers in a worker are exempt. But a
// worker can fail to start without any error being thrown (some WebViews
// refuse one made from a blob, or load it too late), and then nothing it was
// asked to time would ever happen: no push, no keepalive, no reconnect.
//
// So every timer is set twice, in the worker and in the page, and whichever
// answers first runs it. A healthy worker wins in the background; without one
// the page's own timers do the work, exactly as if this class were not used.

import type { Timers } from '@vaultsync/core/engine';

/** The part of a Worker this needs, so tests can supply one that is silent or prompt. */
export interface TimerWorker {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: number }) => void) | null;
  terminate(): void;
}

const SOURCE = `
  const handles = new Map();
  onmessage = (e) => {
    const { op, id, ms } = e.data;
    if (op === 'timeout') handles.set(id, setTimeout(() => { handles.delete(id); postMessage(id); }, ms));
    else if (op === 'interval') handles.set(id, setInterval(() => postMessage(id), ms));
    else { clearTimeout(handles.get(id)); clearInterval(handles.get(id)); handles.delete(id); }
  };`;

/** A worker from the source above, or null where workers cannot be made. Releases its address when disposed. */
function blobWorker(): { worker: TimerWorker; release: () => void } | null {
  try {
    const url = URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' }));
    try {
      // The address is kept until the timers are disposed: a worker loads its script later, and
      // WebKit (iPhone, iPad) fails to load one whose address was released in the meantime.
      return { worker: new Worker(url) as unknown as TimerWorker, release: () => URL.revokeObjectURL(url) };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  } catch {
    return null;
  }
}

interface Entry {
  fn: () => void;
  /** For an interval, its period; for a timeout, 0. */
  every: number;
  /** The page's own timer for the same thing. */
  local: ReturnType<typeof setTimeout>;
  lastRun: number;
}

export class BackgroundTimers implements Timers {
  private worker: TimerWorker | null;
  private release: () => void = () => {};
  private entries = new Map<number, Entry>();
  private nextId = 1;

  /** `makeWorker` is for tests; by default a worker is made from a blob, and its absence is not an error. */
  constructor(makeWorker?: () => TimerWorker | null) {
    if (makeWorker) {
      this.worker = safely(makeWorker);
    } else {
      const made = blobWorker();
      this.worker = made?.worker ?? null;
      if (made) this.release = made.release;
    }
    if (this.worker) this.worker.onmessage = (event) => this.fire(event.data);
  }

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.entries.set(id, { fn, every: 0, local: setTimeout(() => this.fire(id), ms), lastRun: 0 });
    this.tell({ op: 'timeout', id, ms });
    return id;
  }

  setInterval(fn: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.entries.set(id, { fn, every: ms, local: setInterval(() => this.fire(id), ms), lastRun: Date.now() });
    this.tell({ op: 'interval', id, ms });
    return id;
  }

  clearTimeout(handle: unknown): void {
    if (typeof handle !== 'number') return;
    const entry = this.entries.get(handle);
    if (!entry) return;
    this.entries.delete(handle);
    clearTimeout(entry.local);
    clearInterval(entry.local);
    this.tell({ op: 'clear', id: handle });
  }

  clearInterval(handle: unknown): void {
    this.clearTimeout(handle);
  }

  dispose(): void {
    for (const entry of this.entries.values()) {
      clearTimeout(entry.local);
      clearInterval(entry.local);
    }
    this.entries.clear();
    safely(() => this.worker?.terminate());
    this.worker = null;
    this.release();
  }

  /** Either side reports that a timer is due. It runs once per period, whoever reported first. */
  private fire(id: number): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (entry.every === 0) {
      this.entries.delete(id);
      clearTimeout(entry.local);
      this.tell({ op: 'clear', id });
    } else {
      // The other side's report of the same tick arrives a moment later.
      const now = Date.now();
      if (now - entry.lastRun < entry.every / 2) return;
      entry.lastRun = now;
    }
    entry.fn();
  }

  private tell(message: unknown): void {
    const worker = this.worker;
    if (!worker) return;
    try {
      worker.postMessage(message);
    } catch {
      // A worker that cannot be spoken to is as good as none.
      this.worker = null;
    }
  }
}

function safely<T>(action: () => T): T | null {
  try {
    return action();
  } catch {
    return null;
  }
}
