import type { AppPaths } from '../../shared/paths';
import type { Platform } from '../types';
import { type Clock, realClock } from './clock';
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

export function createFakePlatform(opts: { scenario?: string | null; clock?: Clock } = {}): Platform {
  const clock = opts.clock ?? realClock;
  return {
    kind: 'fake',
    paths: async () => ({ ...PATHS }),
    runner: createFakeRunner(clock),
    deps: createFakeDeps(opts.scenario ?? null, clock),
  };
}
