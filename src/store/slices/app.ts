import { dueForCheck } from '../../core/deps';
import { isLiveRun, isRecording, unfinishedWork } from '../../core/exit';
import { defaultSettings, parseSettings, resolveSkin } from '../../core/settings';
import { type View, needsSetup } from '../../core/view';
import type { Theme } from '../../platform/types';
import type { AppPaths } from '../../shared/paths';
import { type Slice, errText } from '../types';

export type Anchor = 'deps';

/** How long quitting waits for recordings to become finished files. */
export const SAVE_LIVE_MS = 30_000;

export interface AppSlice {
  boot: 'booting' | 'ready' | 'error';
  bootError: string | null;
  view: View;
  /** A section the new page should scroll to; the page clears it once it has scrolled. */
  anchor: Anchor | null;
  paths: AppPaths | null;
  systemTheme: Theme;
  /** Calling it again while it runs returns the same promise; calling it after an error retries. */
  bootstrap(): Promise<void>;
  setView(v: View, anchor?: Anchor): void;
  clearAnchor(): void;
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  /** The exit window (round3 D1): asking, or stopping recordings and waiting for their files. */
  exiting: 'ask' | 'saving' | null;
  /** The title bar and system close both land here. Asks first when work is unfinished; otherwise resolves once closed. */
  requestClose(): Promise<void>;
  /** Keeps the window open. While saving, the recordings already told to stop still end. */
  cancelExit(): void;
  /** Saves live recordings, then closes. Called again while saving, it closes without waiting. */
  confirmExit(): Promise<void>;
  /** Shows the hidden window once; later calls do nothing. */
  reveal(): void;
}

export const createAppSlice: Slice<AppSlice> = (set, get, { platform, pools, until }) => {
  let inflight: Promise<void> | null = null;
  let closing: Promise<void> | null = null;
  let revealed = false;

  const killLeftovers = () =>
    platform.runner.cancelAll().catch((e) => {
      console.warn('cancelAll failed:', e);
      return 0;
    });

  async function run() {
    set({ boot: 'booting', bootError: null });
    try {
      const paths = await platform.paths();
      await killLeftovers();
      const [dirs, theme] = await Promise.all([
        platform.userDirs(),
        platform.win.theme().catch((): Theme => 'light'),
      ]);
      const settings = parseSettings(await platform.db.settings.getAll(), defaultSettings(dirs));
      const [status, appVersion] = await Promise.all([platform.deps.status(), platform.app.version().catch(() => null)]);
      pools.download.setLimit(settings.downloadLimit);
      pools.prefetch.setLimit(settings.prefetchLimit);
      get().loadDeps(status);
      // Before the page shows: loading later would overwrite a list made meanwhile.
      await get().loadPresets();
      await get().loadLists();
      const setup = needsSetup(status);
      set({
        paths,
        appVersion,
        settings,
        systemTheme: theme,
        resolvedSkin: resolveSkin(settings.skin, theme),
        view: setup ? 'setup' : 'queue',
        boot: 'ready',
      });
      if (!setup) void get().restoreQueue();
      if (setup) void get().installMissing();
      else if (dueForCheck(settings.lastDepsCheck, Date.now())) void get().checkUpdates({ quiet: true });
      if (dueForCheck(settings.lastAppCheck, Date.now())) void get().checkApp({ quiet: true });
    } catch (e) {
      set({ boot: 'error', bootError: errText(e) });
    }
  }

  /** Later calls get the same promise; the window closes even if saving fails. */
  const shutdown = () => {
    closing ??= (async () => {
      await get().flushPresets();
      try {
        await get().prepareClose();
        get().closeLists();
      } catch (e) {
        console.warn('prepareClose failed:', e);
      }
      await killLeftovers();
      await platform.win.destroy();
    })();
    return closing;
  };

  const hasUnfinished = () => {
    const { boot, view, tasks, order, channelIds, runs } = get();
    if (boot !== 'ready' || view === 'setup') return false;
    const work = unfinishedWork(tasks, order, channelIds, runs);
    return work.taskIds.length + work.listIds.length > 0;
  };

  return {
    boot: 'booting',
    bootError: null,
    view: 'queue',
    anchor: null,
    paths: null,
    systemTheme: 'light',
    bootstrap() {
      if (get().boot === 'ready') return Promise.resolve();
      inflight ??= run().finally(() => {
        inflight = null;
      });
      return inflight;
    },
    setView(view, anchor) {
      // The last queue resumes only once yt-dlp is there to run it.
      if (get().view === 'setup' && view !== 'setup') void get().restoreQueue();
      set({ view, anchor: anchor ?? null, sheet: null });
    },
    clearAnchor: () => set({ anchor: null }),
    minimize: () => platform.win.minimize(),
    toggleMaximize: () => platform.win.toggleMaximize(),
    exiting: null,
    async requestClose() {
      if (closing || (get().exiting === null && !hasUnfinished())) return shutdown();
      if (get().exiting === null) set({ exiting: 'ask' });
      // From the taskbar it may be minimized, and the question would show where nobody sees it.
      await platform.win.focus().catch((e) => console.warn('focus failed:', e));
    },
    cancelExit() {
      const { exiting, updateState } = get();
      if (exiting === null || closing) return;
      set({ exiting: null });
      // A component update holds the pools paused as well and resumes them itself.
      if (exiting === 'saving' && updateState !== 'blocked' && updateState !== 'updating') {
        pools.download.resume();
        pools.prefetch.resume();
      }
    },
    async confirmExit() {
      const { exiting, tasks } = get();
      const lives = Object.keys(tasks).filter((id) => isLiveRun(tasks[id]));
      if (exiting !== 'ask' || lives.length === 0) return shutdown();
      set({ exiting: 'saving' });
      // A slot freed meanwhile must not start another download.
      pools.download.pause();
      pools.prefetch.pause();
      for (const id of lives) if (isRecording(tasks[id])) void get().stopLive(id);
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        until((s) => s.exiting !== 'saving' || !lives.some((id) => isLiveRun(s.tasks[id]))),
        new Promise((resolve) => (timer = setTimeout(resolve, SAVE_LIVE_MS))),
      ]);
      clearTimeout(timer);
      if (get().exiting === 'saving') await shutdown();
    },
    reveal() {
      if (revealed) return;
      revealed = true;
      platform.win.show().catch((e) => console.warn('show failed:', e));
    },
  };
};
