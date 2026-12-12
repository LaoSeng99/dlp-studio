import type { StoreApi } from 'zustand/vanilla';
import type { Pool } from '../core/runner/pool';
import type { Platform } from '../platform/types';
import type { AppSlice } from './slices/app';
import type { SettingsSlice } from './slices/settings';
import type { UiSlice } from './slices/ui';

export type AppState = AppSlice & SettingsSlice & UiSlice;

export interface Pools {
  download: Pool;
  prefetch: Pool;
}

export interface SliceCtx {
  platform: Platform;
  pools: Pools;
}

export type Slice<T> = (set: StoreApi<AppState>['setState'], get: StoreApi<AppState>['getState'], ctx: SliceCtx) => T;

export const errText = (e: unknown): string =>
  typeof e === 'string' ? e : e instanceof Error ? e.message : String(e);
