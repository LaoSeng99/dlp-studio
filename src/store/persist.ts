import type { QueueRepo, QueueRow } from '../platform/sql/repos';

export interface QueuePersist {
  /** Until armed, changes are not written: the rows on disk have not been read back yet. */
  arm(): void;
  /** Stops writing; what is on disk is what the next start resumes. */
  disarm(): void;
  schedule(): void;
  /** Writes what changed since the last write; resolves once it is on disk. */
  flush(): Promise<void>;
}

const sig = (r: QueueRow) => `${r.pos}\n${r.taskJson}\n${r.jobJson}`;

/** Debounced diff writer: upserts rows whose content changed and removes ids no longer in the snapshot. */
export function createQueuePersist(repo: QueueRepo, snapshot: () => QueueRow[], onError: (e: unknown) => void, delayMs = 300): QueuePersist {
  let armed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let written: Map<string, string> | null = null;
  let chain: Promise<void> = Promise.resolve();

  async function write() {
    written ??= new Map((await repo.list()).map((r) => [r.id, sig(r)]));
    const rows = snapshot();
    const ids = new Set(rows.map((r) => r.id));
    for (const r of rows) {
      const s = sig(r);
      if (written.get(r.id) === s) continue;
      await repo.upsert(r);
      written.set(r.id, s);
    }
    for (const id of [...written.keys()]) {
      if (ids.has(id)) continue;
      await repo.remove(id);
      written.delete(id);
    }
  }

  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!armed) return chain;
    chain = chain.then(write).catch(onError);
    return chain;
  };

  return {
    arm() {
      armed = true;
      this.schedule();
    },
    disarm() {
      clearTimeout(timer);
      timer = undefined;
      armed = false;
    },
    schedule() {
      if (armed && timer === undefined) timer = setTimeout(() => void flush(), delayMs);
    },
    flush,
  };
}
