import { type TileAction, type TileState, depProblem, hasUpdate, isNewer, tileFromStatus, tileReducer } from '../../core/deps';
import type { Dep, DepStatus, Release } from '../../shared/events';
import { msg } from '../../shared/msg';
import { type Slice, errText } from '../types';

export const DEPS: Dep[] = ['yt-dlp', 'ffmpeg', 'deno'];

/** F8 only reminds about yt-dlp; ffmpeg's rolling `latest` build would flag an update every day. */
export const UPDATE_DEP: Dep = 'yt-dlp';

export type UpdateState = 'unknown' | 'checking' | 'latest' | 'available' | 'blocked' | 'updating';

export interface DepEntry {
  status: DepStatus | null;
  latest: Release | null;
  tile: TileState;
}

export interface DepsSlice {
  deps: Record<Dep, DepEntry>;
  /** About UPDATE_DEP. `blocked`: both pools are paused and the update waits for running processes to end. */
  updateState: UpdateState;
  appVersion: string | null;
  /** The tag of a newer version of this app, once a check has found one. */
  appUpdate: string | null;
  checkingApp: boolean;
  /** Fills `deps` from a status read; bootstrap calls it. */
  loadDeps(status: DepStatus[]): void;
  /** Installs every dep that is not installed, in parallel. Never rejects: failures land in the tile. */
  installMissing(): Promise<void>;
  /** Installs one dep again. While that dep is installing, returns the running install. Never rejects. */
  retry(dep: Dep): Promise<void>;
  /** Never rejects. `quiet` (the boot check) skips the toasts. */
  checkUpdates(opts?: { quiet?: boolean }): Promise<void>;
  /** Never rejects. `quiet` (the boot check) skips the toasts. */
  checkApp(opts?: { quiet?: boolean }): Promise<void>;
  /** The page to get the new version from. This app never installs itself. */
  openReleases(): void;
  /** Pauses both pools, waits until nothing runs, installs, then resumes. Never rejects. */
  update(dep: Dep): Promise<void>;
}

export const createDepsSlice: Slice<DepsSlice> = (set, get, { platform, pools, waitIdle }) => {
  const inflight = new Map<Dep, Promise<boolean>>();
  const attempt: Record<Dep, number> = { 'yt-dlp': 0, ffmpeg: 0, deno: 0 };
  let checking: Promise<void> | null = null;
  let updating: Promise<void> | null = null;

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

  async function run(dep: Dep): Promise<boolean> {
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
        ...e,
        status: { dep, installed: true, version: { tag, publishedAt, asset, digest } },
        tile: tileReducer(e.tile, { type: 'installed', release }),
      }));
      return true;
    } catch (e) {
      console.warn(`install ${dep} failed:`, e);
      act({ type: 'failed', error: depProblem(errText(e)) });
      return false;
    }
  }

  function install(dep: Dep): Promise<boolean> {
    const running = inflight.get(dep);
    if (running) return running;
    const p: Promise<boolean> = run(dep).finally(() => {
      if (inflight.get(dep) === p) inflight.delete(dep);
    });
    inflight.set(dep, p);
    return p;
  }

  // An available update clears the stamp, so the next boot checks again and the nav dot survives a restart.
  const stampCheck = (available: boolean) => void get().updateSettings({ lastDepsCheck: available ? null : Date.now() });

  async function check(quiet: boolean) {
    const before = get().updateState;
    set({ updateState: 'checking' });
    try {
      const latest = await platform.deps.latest(UPDATE_DEP);
      const available = hasUpdate(get().deps[UPDATE_DEP].status?.version ?? null, latest);
      patch(UPDATE_DEP, (e) => ({ ...e, latest }));
      set({ updateState: available ? 'available' : 'latest' });
      stampCheck(available);
      if (!quiet && !available) get().showToast(msg('toast.depLatest', { dep: UPDATE_DEP, tag: latest.tag }));
    } catch (e) {
      set({ updateState: before });
      if (quiet) console.warn('update check failed:', e);
      else get().showToast(msg('toast.depCheckFailed', { why: depProblem(errText(e)) }));
    }
  }

  async function runUpdate(dep: Dep) {
    const { download, prefetch } = pools;
    download.pause();
    prefetch.pause();
    try {
      // A check in flight would overwrite updateState when it lands.
      if (checking) await checking;
      const { running, prefetching, live } = get().counters;
      if (running + prefetching + live > 0) set({ updateState: 'blocked' });
      await waitIdle();
      set({ updateState: 'updating' });
      const ok = await install(dep);
      const tile = get().deps[dep].tile;
      if (ok && tile.kind === 'done') {
        set({ updateState: 'latest' });
        stampCheck(false);
        get().showToast(msg('toast.depUpdated', { dep, tag: tile.tag }));
      } else {
        set({ updateState: 'available' });
        get().showToast(msg('toast.depUpdateFailed', { why: tile.kind === 'error' ? tile.message : msg('error.unknown') }));
      }
    } finally {
      download.resume();
      prefetch.resume();
    }
  }

  return {
    deps: Object.fromEntries(DEPS.map((d) => [d, { status: null, latest: null, tile: tileFromStatus(null) }])) as Record<Dep, DepEntry>,
    updateState: 'unknown',
    appVersion: null,
    appUpdate: null,
    checkingApp: false,
    loadDeps(status) {
      const byDep = new Map(status.map((s) => [s.dep, s]));
      set({
        deps: Object.fromEntries(
          DEPS.map((d) => {
            const s = byDep.get(d) ?? null;
            return [d, { status: s, latest: null, tile: tileFromStatus(s) }];
          }),
        ) as Record<Dep, DepEntry>,
      });
    },
    async installMissing() {
      const missing = DEPS.filter((d) => !get().deps[d].status?.installed);
      await Promise.all(missing.map(install));
    },
    async retry(dep) {
      await install(dep);
    },
    checkUpdates({ quiet = false } = {}) {
      if (updating) return Promise.resolve();
      checking ??= check(quiet).finally(() => {
        checking = null;
      });
      return checking;
    },
    async checkApp({ quiet = false } = {}) {
      if (get().checkingApp) return;
      set({ checkingApp: true });
      try {
        const [version, tag] = await Promise.all([platform.app.version(), platform.app.latest()]);
        const appUpdate = tag && isNewer(tag, version) ? tag : null;
        set({ appUpdate });
        // Cleared by an available update for the same reason as in stampCheck.
        void get().updateSettings({ lastAppCheck: appUpdate ? null : Date.now() });
        if (!quiet && !appUpdate) get().showToast(msg('toast.depLatest', { dep: 'dlp-studio', tag: version }));
      } catch (e) {
        if (quiet) console.warn('app update check failed:', e);
        else get().showToast(msg('toast.depCheckFailed', { why: depProblem(errText(e)) }));
      } finally {
        set({ checkingApp: false });
      }
    },
    openReleases() {
      platform.app.openReleases().catch((e: unknown) => get().showToast(msg('toast.pageNotOpened', { why: errText(e) })));
    },
    update(dep) {
      updating ??= runUpdate(dep).finally(() => {
        updating = null;
      });
      return updating;
    },
  };
};
