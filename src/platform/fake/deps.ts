import type { Dep, DepEvent, DepStatus, Installed, Release } from '../../shared/events';
import type { DepsApi } from '../types';
import { type Clock, type Step, play, realClock } from './clock';

const DEPS: Dep[] = ['yt-dlp', 'ffmpeg', 'deno'];

const RELEASES: Record<Dep, Release> = {
  'yt-dlp': { tag: '2026.12.01', publishedAt: '2026-12-01T00:00:00Z', asset: 'yt-dlp_win.zip', digest: 'sha256:' + 'a'.repeat(64), size: 18_874_368 },
  ffmpeg: { tag: 'latest', publishedAt: '2026-12-10T00:00:00Z', asset: 'ffmpeg-master-latest-win64-gpl-shared.zip', digest: 'sha256:' + 'b'.repeat(64), size: 94_371_840 },
  deno: { tag: 'v2.6.0', publishedAt: '2026-11-20T00:00:00Z', asset: 'deno-x86_64-pc-windows-msvc.zip', digest: 'sha256:' + 'c'.repeat(64), size: 44_040_192 },
};

const toInstalled = ({ tag, publishedAt, asset, digest }: Release): Installed => ({ tag, publishedAt, asset, digest });

const OLD_YTDLP: Installed = { tag: '2026.11.01', publishedAt: '2026-11-01T00:00:00Z', asset: 'yt-dlp_win.zip', digest: 'sha256:' + 'd'.repeat(64) };

/** `fresh`: nothing installed. `setup-error`: also fails deno's first install at 23%. `update`: yt-dlp is old. Else up to date. */
export function createFakeDeps(scenario: string | null, clock: Clock = realClock): DepsApi {
  const empty = scenario === 'fresh' || scenario === 'setup-error';
  const installed = new Map<Dep, Installed>(empty ? [] : DEPS.map((d) => [d, toInstalled(RELEASES[d])]));
  if (scenario === 'update') installed.set('yt-dlp', OLD_YTDLP);
  let denoTimeouts = scenario === 'setup-error' ? 1 : 0;

  return {
    async status(): Promise<DepStatus[]> {
      return DEPS.map((dep) => ({ dep, installed: installed.has(dep), version: installed.get(dep) ?? null }));
    },

    async latest(dep) {
      return RELEASES[dep];
    },

    install(dep, onEvent: (ev: DepEvent) => void) {
      const r = RELEASES[dep];
      const failAt = dep === 'deno' && denoTimeouts > 0 ? 23 : null;
      if (failAt !== null) denoTimeouts--;
      return new Promise<Release>((resolve, reject) => {
        const steps: Step[] = [{ delay: 50, run: () => onEvent({ type: 'resolved', tag: r.tag, size: r.size }) }];
        for (let pct = 1; pct <= 100; pct++) {
          if (failAt !== null && pct === failAt) {
            steps.push({ delay: 30, run: () => reject(`download ${r.asset}: operation timed out`) });
            break;
          }
          const downloaded = Math.round((r.size * pct) / 100);
          steps.push({ delay: 30, run: () => onEvent({ type: 'progress', downloaded, total: r.size }) });
        }
        if (failAt === null) {
          steps.push(
            { delay: 200, run: () => onEvent({ type: 'verifying' }) },
            { delay: 300, run: () => onEvent({ type: 'extracting' }) },
            {
              delay: 400,
              run: () => {
                installed.set(dep, toInstalled(r));
                resolve(r);
              },
            },
          );
        }
        play(clock, steps);
      });
    },
  };
}
