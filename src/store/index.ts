import { createStore, type StoreApi } from 'zustand/vanilla';
import { flatten } from '../core/args/build';
import { resolveSkin } from '../core/settings';
import { DOWNLOAD_LIMIT, PREFETCH_LIMIT, Pool, type RunFn } from '../core/runner/pool';
import type { Platform } from '../platform/types';
import { type ProgressSink, type ProgressState, createProgress } from './progress';
import { createAppSlice } from './slices/app';
import { createSettingsSlice } from './slices/settings';
import { createUiSlice } from './slices/ui';
import type { AppState, Pools } from './types';

export type { AppState, Pools } from './types';

export interface AppStore {
  app: StoreApi<AppState>;
  progress: { store: StoreApi<ProgressState>; sink: ProgressSink };
  pools: Pools;
}

export function createAppStore(platform: Platform): AppStore {
  const run: RunFn = (id, segs, onEvent) => platform.runner.run(id, flatten(segs), onEvent);
  const deps = { run, cancel: (id: string) => platform.runner.cancel(id) };
  const pools: Pools = { download: new Pool(DOWNLOAD_LIMIT, deps), prefetch: new Pool(PREFETCH_LIMIT, deps) };
  const ctx = { platform, pools };
  const app = createStore<AppState>()((set, get) => ({
    ...createAppSlice(set, get, ctx),
    ...createSettingsSlice(set, get, ctx),
    ...createUiSlice(set, get, ctx),
  }));
  platform.win.onThemeChange((t) => app.setState((s) => ({ systemTheme: t, resolvedSkin: resolveSkin(s.settings.skin, t) })));
  return { app, progress: createProgress(), pools };
}
