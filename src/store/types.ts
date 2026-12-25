import type { StoreApi } from 'zustand/vanilla';
import type { Pool } from '../core/runner/pool';
import type { Platform } from '../platform/types';
import type { ProgressSink } from './progress';
import type { AppSlice } from './slices/app';
import type { DepsSlice } from './slices/deps';
import type { HistorySlice } from './slices/history';
import type { ListsSlice } from './slices/lists';
import type { PickerSlice } from './slices/picker';
import type { PlatformsSlice } from './slices/platforms';
import type { PresetsSlice } from './slices/presets';
import type { QueueSlice } from './slices/queue';
import type { SettingsSlice } from './slices/settings';
import type { UiSlice } from './slices/ui';

export type AppState = AppSlice & SettingsSlice & DepsSlice & UiSlice & QueueSlice & PickerSlice & ListsSlice & PresetsSlice & HistorySlice & PlatformsSlice;

export interface Pools {
  download: Pool;
  prefetch: Pool;
}

export interface SliceCtx {
  platform: Platform;
  pools: Pools;
  progress: ProgressSink;
  /** Resolves once neither pool has a process running. Pause both pools first, or new tasks can start right after. */
  waitIdle(): Promise<void>;
  until(done: (s: AppState) => boolean): Promise<void>;
}

export type Slice<T> = (set: StoreApi<AppState>['setState'], get: StoreApi<AppState>['getState'], ctx: SliceCtx) => T;

export const errText = (e: unknown): string =>
  typeof e === 'string' ? e : e instanceof Error ? e.message : String(e);
