import { createStore, type StoreApi } from 'zustand/vanilla';
import { flatten } from '../core/args/build';
import { resolveLang, resolveSkin } from '../core/settings';
import { DOWNLOAD_LIMIT, PREFETCH_LIMIT, Pool, type RunFn } from '../core/runner/pool';
import { setLanguage } from '../i18n';
import type { Platform } from '../platform/types';
import { type ProgressSink, type ProgressState, createProgress } from './progress';
import { createAppSlice } from './slices/app';
import { createDepsSlice } from './slices/deps';
import { createHistorySlice } from './slices/history';
import { createListsSlice } from './slices/lists';
import { createPickerSlice } from './slices/picker';
import { createPlatformsSlice } from './slices/platforms';
import { createPresetsSlice } from './slices/presets';
import { createQueueSlice } from './slices/queue';
import { createSettingsSlice } from './slices/settings';
import { createUiSlice } from './slices/ui';
import type { AppState, Pools } from './types';

export type { AppState, Pools } from './types';

export interface AppStore {
  app: StoreApi<AppState>;
  progress: { store: StoreApi<ProgressState>; sink: ProgressSink };
  pools: Pools;
  waitIdle(): Promise<void>;
}

// Live recordings hold no slot but are still processes; an update must wait for them too.
const isIdle = ({ counters: c }: AppState) => c.running === 0 && c.prefetching === 0 && c.live === 0;

export function createAppStore(platform: Platform): AppStore {
  const run: RunFn = (id, segs, onEvent) => platform.runner.run(id, flatten(segs), onEvent);
  const deps = { run, cancel: (id: string) => platform.runner.cancel(id), onChange: () => syncCounters() };
  const pools: Pools = { download: new Pool(DOWNLOAD_LIMIT, deps), prefetch: new Pool(PREFETCH_LIMIT, deps) };

  const syncCounters = () => {
    const c = app.getState().counters;
    const live = pools.download.detached;
    const running = pools.download.running - live;
    const prefetching = pools.prefetch.running;
    if (c.running !== running || c.prefetching !== prefetching || c.live !== live) {
      app.setState({ counters: { running, prefetching, live } });
    }
  };

  const until = (done: (s: AppState) => boolean): Promise<void> =>
    new Promise((resolve) => {
      if (done(app.getState())) return resolve();
      const off = app.subscribe((s) => {
        if (!done(s)) return;
        off();
        resolve();
      });
    });
  const waitIdle = () => until(isIdle);

  const progress = createProgress();
  const ctx = { platform, pools, waitIdle, until, progress: progress.sink };
  const app = createStore<AppState>()((set, get) => ({
    ...createAppSlice(set, get, ctx),
    ...createSettingsSlice(set, get, ctx),
    ...createDepsSlice(set, get, ctx),
    ...createUiSlice(set, get, ctx),
    ...createQueueSlice(set, get, ctx),
    ...createPickerSlice(set, get, ctx),
    ...createListsSlice(set, get, ctx),
    ...createPresetsSlice(set, get, ctx),
    ...createHistorySlice(set, get, ctx),
    ...createPlatformsSlice(set, get, ctx),
  }));
  platform.win.onThemeChange((t) => app.setState((s) => ({ systemTheme: t, resolvedSkin: resolveSkin(s.settings.skin, t) })));
  const applyLang = (s: AppState) => setLanguage(resolveLang(s.settings.language, platform.win.language()));
  applyLang(app.getState());
  app.subscribe((s, prev) => {
    if (s.settings.language !== prev.settings.language) applyLang(s);
  });
  platform.win.onCloseRequested(() => void app.getState().requestClose());
  return { app, progress, pools, waitIdle };
}
