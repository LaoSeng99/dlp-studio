import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import { audioDir, videoDir } from '@tauri-apps/api/path';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import { openPath, openUrl, revealItemInDir } from '@tauri-apps/plugin-opener';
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
    app: { version: getVersion, latest: () => invoke('app_latest'), openReleases: () => openUrl('https://github.com/LaoSeng99/dlp-studio/releases/latest') },
    db: createRepos(lazyExecutor(async () => openTauriDb((await paths()).dbUrl))),
    win: tauriWindow(),
    dialog: tauriDialog,
    files: {
      replace: (tmp, target) => invoke('replace_file', { tmp, target }),
      discardGapOutput: (file, temp) => invoke('discard_gap_output', { file, temp }),
      prepareTemp: (dir) => invoke('prepare_temp', { dir }),
      removeTemp: (dir) => invoke('remove_temp', { dir }),
      size: (path) => invoke('file_size', { path }),
    },
    archive: {
      read: (listId) => invoke('archive_read', { listId }),
      add: (listId, lines) => invoke('archive_add', { listId, lines }),
      removeLines: (listId, lines) => invoke('archive_remove', { listId, lines }),
      remove: (listId) => invoke('archive_delete', { listId }),
    },
    shell: { openPath: (p) => openPath(p), revealInFolder: (p) => revealItemInDir(p), trash: (path) => invoke('trash_file', { path }) },
    notify: {
      async notify(title, body) {
        if (!(await isPermissionGranted()) && (await requestPermission()) !== 'granted') return;
        sendNotification({ title, body });
      },
    },
  };
}
