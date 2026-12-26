import type { SqlJsStatic } from 'sql.js';
import type { AppPaths } from '../../shared/paths';
import { lazyExecutor } from '../sql/executor';
import { createRepos } from '../sql/repos';
import type { Platform, Theme } from '../types';
import { createFakeArchive, type FakeArchive } from './archive';
import { createFakeApp, type FakeApp } from './app';
import { type Clock, realClock } from './clock';
import { loadBrowserSqlJs, openSqlJsDb } from './db';
import { createFakeDeps } from './deps';
import { createFakeFiles, type FakeFiles } from './files';
import { type FakeDialog, createFakeDialog } from './dialog';
import { createFakeRunner } from './runner';
import { createFakeNotify, createFakeShell, type FakeNotify, type FakeShell } from './shell';
import { type FakeWindow, createFakeWindow } from './window';

const ROOT = 'C:\\Users\\fake\\AppData\\Local\\dlp-studio';

const PATHS: AppPaths = {
  root: ROOT,
  bin: `${ROOT}\\bin`,
  cache: `${ROOT}\\cache`,
  archives: `${ROOT}\\archives`,
  db: `${ROOT}\\data.db`,
  dbUrl: `sqlite:${ROOT}\\data.db`,
};

export interface FakeOptions {
  scenario?: string | null;
  clock?: Clock;
  /** Node tests pass sql.js's own init; the default fetches the wasm the browser way. */
  sqlJs?: () => Promise<SqlJsStatic>;
  /** Fixes the system theme instead of following prefers-color-scheme. */
  theme?: Theme;
  /** The system language; Chinese by default, whatever the machine running the tests uses. */
  language?: string;
}

export interface FakePlatform extends Platform {
  win: FakeWindow;
  app: FakeApp;
  dialog: FakeDialog;
  files: FakeFiles;
  archive: FakeArchive;
  shell: FakeShell;
  notify: FakeNotify;
}

export function createFakePlatform(opts: FakeOptions = {}): FakePlatform {
  const clock = opts.clock ?? realClock;
  const sqlJs = opts.sqlJs ?? loadBrowserSqlJs;
  const files = createFakeFiles();
  const archive = createFakeArchive();
  return {
    kind: 'fake',
    paths: async () => ({ ...PATHS }),
    userDirs: async () => ({ videoDir: 'C:\\Users\\fake\\Videos', musicDir: 'C:\\Users\\fake\\Music' }),
    runner: createFakeRunner(clock, files, archive),
    files,
    archive,
    deps: createFakeDeps(opts.scenario ?? null, clock),
    app: createFakeApp(opts.scenario ?? null),
    db: createRepos(lazyExecutor(async () => openSqlJsDb(await sqlJs()))),
    win: createFakeWindow(opts.theme, opts.language),
    dialog: createFakeDialog(),
    shell: createFakeShell(files),
    notify: createFakeNotify(),
  };
}
