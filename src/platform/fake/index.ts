import type { SqlJsStatic } from 'sql.js';
import type { AppPaths } from '../../shared/paths';
import { lazyExecutor } from '../sql/executor';
import { createRepos } from '../sql/repos';
import type { Platform } from '../types';
import { type Clock, realClock } from './clock';
import { loadBrowserSqlJs, openSqlJsDb } from './db';
import { createFakeDeps } from './deps';
import { createFakeRunner } from './runner';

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
}

export function createFakePlatform(opts: FakeOptions = {}): Platform {
  const clock = opts.clock ?? realClock;
  const sqlJs = opts.sqlJs ?? loadBrowserSqlJs;
  return {
    kind: 'fake',
    paths: async () => ({ ...PATHS }),
    runner: createFakeRunner(clock),
    deps: createFakeDeps(opts.scenario ?? null, clock),
    db: createRepos(lazyExecutor(async () => openSqlJsDb(await sqlJs()))),
  };
}
