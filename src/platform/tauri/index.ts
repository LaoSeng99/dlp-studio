import { invoke } from '@tauri-apps/api/core';
import type { AppPaths } from '../../shared/paths';
import type { Platform } from '../types';
import { tauriDeps } from './deps';
import { tauriRunner } from './runner';

export function createTauriPlatform(): Platform {
  return {
    kind: 'tauri',
    paths: () => invoke<AppPaths>('app_paths'),
    runner: tauriRunner,
    deps: tauriDeps,
  };
}
