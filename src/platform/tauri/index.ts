import { invoke } from '@tauri-apps/api/core';
import { audioDir, videoDir } from '@tauri-apps/api/path';
import type { AppPaths } from '../../shared/paths';
import { lazyExecutor } from '../sql/executor';
import { createRepos } from '../sql/repos';
import type { Platform } from '../types';
import { openTauriDb } from './db';
import { tauriDeps } from './deps';
import { tauriDialog } from './dialog';
import { tauriRunner } from './runner';
import { tauriWindow } from './window';

export function createTauriPlatform(): Platform {
  const paths = () => invoke<AppPaths>('app_paths');
  return {
    kind: 'tauri',
    paths,
    userDirs: async () => ({ videoDir: await videoDir(), musicDir: await audioDir() }),
    runner: tauriRunner,
    deps: tauriDeps,
    db: createRepos(lazyExecutor(async () => openTauriDb((await paths()).dbUrl))),
    win: tauriWindow(),
    dialog: tauriDialog,
    files: {
      replace: (tmp, target) => invoke('replace_file', { tmp, target }),
      discardGapOutput: (file) => invoke('discard_gap_output', { file }),
      removeFragments: (file) => invoke('remove_fragments', { file }),
    },
  };
}
