import { createStore, type StoreApi } from 'zustand/vanilla';

export interface ProgressSnap {
  percent: number | null;
  downloaded: number | null;
  total: number | null;
  speed: number | null;
  eta: number | null;
  /** Seconds recorded so far; live recordings only report this and the size. */
  elapsed?: number | null;
}

export interface ProgressState {
  byId: Record<string, ProgressSnap>;
}

export interface ProgressSink {
  push(id: string, snap: ProgressSnap): void;
  flush(): void;
  /** Drops the id together with anything still buffered for it, in one write. */
  settle(id: string): void;
}

export const FLUSH_MS = 100;

/** setTimeout rather than rAF: WebView2 pauses rAF while the window is minimized (components.md §3.2). */
export function createProgress(): { store: StoreApi<ProgressState>; sink: ProgressSink } {
  const store = createStore<ProgressState>(() => ({ byId: {} }));
  const pending = new Map<string, ProgressSnap>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const write = (drop?: string) => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const has = drop !== undefined && drop in store.getState().byId;
    if (pending.size === 0 && !has) return;
    const byId = { ...store.getState().byId };
    for (const [id, snap] of pending) byId[id] = snap;
    pending.clear();
    if (drop !== undefined) delete byId[drop];
    store.setState({ byId });
  };

  return {
    store,
    sink: {
      push(id, snap) {
        pending.set(id, snap);
        timer ??= setTimeout(() => write(), FLUSH_MS);
      },
      flush: () => write(),
      settle(id) {
        pending.delete(id);
        write(id);
      },
    },
  };
}
