import { type TileAction, type TileState, tileFromStatus, tileReducer } from '../../core/deps';
import type { Dep, DepStatus } from '../../shared/events';
import { type Slice, errText } from '../types';

export const DEPS: Dep[] = ['yt-dlp', 'ffmpeg', 'deno'];

export interface DepEntry {
  status: DepStatus | null;
  tile: TileState;
}

export interface DepsSlice {
  deps: Record<Dep, DepEntry>;
  /** Fills `deps` from a status read; bootstrap calls it. */
  loadDeps(status: DepStatus[]): void;
  /** Installs every dep that is not installed, in parallel. Never rejects: failures land in the tile. */
  installMissing(): Promise<void>;
  /** Installs one dep again. While that dep is installing, returns the running install. Never rejects. */
  retry(dep: Dep): Promise<void>;
}

export const createDepsSlice: Slice<DepsSlice> = (set, get, { platform }) => {
  const inflight = new Map<Dep, Promise<void>>();
  const attempt: Record<Dep, number> = { 'yt-dlp': 0, ffmpeg: 0, deno: 0 };

  const patch = (dep: Dep, f: (e: DepEntry) => DepEntry) =>
    set((s) => {
      const prev = s.deps[dep];
      const next = f(prev);
      return next === prev ? s : { deps: { ...s.deps, [dep]: next } };
    });

  const step = (dep: Dep, a: TileAction) =>
    patch(dep, (e) => {
      const tile = tileReducer(e.tile, a);
      return tile === e.tile ? e : { ...e, tile };
    });

  async function run(dep: Dep) {
    const n = ++attempt[dep];
    // A late channel event from an earlier attempt must not move this attempt's tile.
    const act = (a: TileAction) => {
      if (attempt[dep] === n) step(dep, a);
    };
    act({ type: 'start' });
    try {
      const release = await platform.deps.install(dep, act);
      const { tag, publishedAt, asset, digest } = release;
      patch(dep, (e) => ({
        status: { dep, installed: true, version: { tag, publishedAt, asset, digest } },
        tile: tileReducer(e.tile, { type: 'installed', release }),
      }));
    } catch (e) {
      act({ type: 'failed', error: errText(e) });
    }
  }

  function install(dep: Dep): Promise<void> {
    const running = inflight.get(dep);
    if (running) return running;
    const p: Promise<void> = run(dep).finally(() => {
      if (inflight.get(dep) === p) inflight.delete(dep);
    });
    inflight.set(dep, p);
    return p;
  }

  return {
    deps: Object.fromEntries(DEPS.map((d) => [d, { status: null, tile: tileFromStatus(null) }])) as Record<Dep, DepEntry>,
    loadDeps(status) {
      const byDep = new Map(status.map((s) => [s.dep, s]));
      set({
        deps: Object.fromEntries(
          DEPS.map((d) => {
            const s = byDep.get(d) ?? null;
            return [d, { status: s, tile: tileFromStatus(s) }];
          }),
        ) as Record<Dep, DepEntry>,
      });
    },
    async installMissing() {
      const missing = DEPS.filter((d) => !get().deps[d].status?.installed);
      await Promise.all(missing.map(install));
    },
    retry: install,
  };
};
