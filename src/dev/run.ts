import { isolationArgs } from '../core/args/build';
import type { Platform } from '../platform/types';

export interface DevRunResult {
  argv: string[];
  code: number | null;
  cancelled: boolean;
  stdout: string[];
  stderr: string[];
}

/** Console probe for run_job: `await __dlp.run(['--version'])`. Prepends the isolation args. */
export function devRun(platform: Platform) {
  let seq = 0;
  return async (args: string[]): Promise<DevRunResult> => {
    const p = await platform.paths();
    const argv = [...isolationArgs({ bin: p.bin, cache: p.cache, outputDir: '', archivesDir: p.archives }), ...args];
    const stdout: string[] = [];
    const stderr: string[] = [];
    return new Promise((resolve, reject) => {
      platform.runner
        .run(`dev-${Date.now()}-${seq++}`, argv, (ev) => {
          if (ev.type === 'line') (ev.stream === 'stdout' ? stdout : stderr).push(ev.text);
          else resolve({ argv, code: ev.code, cancelled: ev.cancelled, stdout, stderr });
        })
        .catch(reject);
    });
  };
}
