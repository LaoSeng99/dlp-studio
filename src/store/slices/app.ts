import { defaultSettings, parseSettings, resolveSkin } from '../../core/settings';
import { type View, needsSetup } from '../../core/view';
import type { Theme } from '../../platform/types';
import type { AppPaths } from '../../shared/paths';
import { type Slice, errText } from '../types';

export interface AppSlice {
  boot: 'booting' | 'ready' | 'error';
  bootError: string | null;
  view: View;
  paths: AppPaths | null;
  systemTheme: Theme;
  /** Calling it again while it runs returns the same promise; calling it after an error retries. */
  bootstrap(): Promise<void>;
  setView(v: View): void;
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  requestClose(): Promise<void>;
  /** Shows the hidden window once; later calls do nothing. */
  reveal(): void;
}

export const createAppSlice: Slice<AppSlice> = (set, get, { platform, pools }) => {
  let inflight: Promise<void> | null = null;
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
      const setup = needsSetup(status);
      set({
        paths,
        settings,
        systemTheme: theme,
        resolvedSkin: resolveSkin(settings.skin, theme),
        view: setup ? 'setup' : 'queue',
        boot: 'ready',
      });
      if (setup) void get().installMissing();
    } catch (e) {
      set({ boot: 'error', bootError: errText(e) });
    }
  }

  return {
    boot: 'booting',
    bootError: null,
    view: 'queue',
    paths: null,
    systemTheme: 'light',
    bootstrap() {
      if (get().boot === 'ready') return Promise.resolve();
      inflight ??= run().finally(() => {
        inflight = null;
      });
      return inflight;
    },
    setView: (view) => set({ view }),
    minimize: () => platform.win.minimize(),
    toggleMaximize: () => platform.win.toggleMaximize(),
    async requestClose() {
      await killLeftovers();
      await platform.win.close();
    },
    reveal() {
      if (revealed) return;
      revealed = true;
      platform.win.show().catch((e) => console.warn('show failed:', e));
    },
  };
};
