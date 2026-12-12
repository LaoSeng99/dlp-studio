import { invoke } from '@tauri-apps/api/core';
import type { AppPaths } from '../../shared/paths';
import { lazyExecutor } from '../sql/executor';
import { createRepos } from '../sql/repos';
import type { Platform } from '../types';
import { openTauriDb } from './db';
import { tauriDeps } from './deps';
import { tauriRunner } from './runner';

export function createTauriPlatform(): Platform {
  const paths = () => invoke<AppPaths>('app_paths');
  return {
    kind: 'tauri',
    paths,
    runner: tauriRunner,
    deps: tauriDeps,
    db: createRepos(lazyExecutor(async () => openTauriDb((await paths()).dbUrl))),
  };
}
