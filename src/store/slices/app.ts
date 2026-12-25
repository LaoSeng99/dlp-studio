import { dueForCheck } from '../../core/deps';
import { defaultSettings, parseSettings, resolveSkin } from '../../core/settings';
import { type View, needsSetup } from '../../core/view';
import type { Theme } from '../../platform/types';
import type { AppPaths } from '../../shared/paths';
import { type Slice, errText } from '../types';

export type Anchor = 'deps';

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
  /** The title bar and system close both land here. Later calls get the same promise; the window closes even if saving fails. */
  requestClose(): Promise<void>;
  /** Shows the hidden window once; later calls do nothing. */
  reveal(): void;
}

export const createAppSlice: Slice<AppSlice> = (set, get, { platform, pools }) => {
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
      const status = await platform.deps.status();
      pools.download.setLimit(settings.downloadLimit);
      pools.prefetch.setLimit(settings.prefetchLimit);
      get().loadDeps(status);
      // Before the page shows: loading later would overwrite a list made meanwhile.
      await get().loadPresets();
      await get().loadLists();
      const setup = needsSetup(status);
      set({
        paths,
        settings,
        systemTheme: theme,
        resolvedSkin: resolveSkin(settings.skin, theme),
        view: setup ? 'setup' : 'queue',
        boot: 'ready',
      });
      if (!setup) void get().restoreQueue();
      if (setup) void get().installMissing();
      else if (dueForCheck(settings.lastDepsCheck, Date.now())) void get().checkUpdates({ quiet: true });
    } catch (e) {
      set({ boot: 'error', bootError: errText(e) });
    }
  }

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
    requestClose() {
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
    },
    reveal() {
      if (revealed) return;
      revealed = true;
      platform.win.show().catch((e) => console.warn('show failed:', e));
    },
  };
};
