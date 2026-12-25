import type { FilesApi } from '../types';
import { DURATION } from './fixtures';

/** What fake ffprobe reports for a path. `unfixable` makes the fake remux keep MPEG-TS. */
export interface FileFacts {
  formatName: string;
  durationSec: number;
  unfixable?: boolean;
}

export interface FakeFiles extends FilesApi {
  facts: Map<string, FileFacts>;
  /** Finished files with kept fragments (`--keep-fragments`), as `<temp folder>|<url that wrote them>`. */
  kept: Map<string, string>;
  /** URLs whose gap output was discarded; a `heal` URL then downloads without gaps. */
  refilled: Set<string>;
  /** Sizes tests give to finished files; any other path has none. */
  sizes: Map<string, number>;
  /** Task temp folders that exist; a kept-fragment file's temp must be among them. */
  temps: Set<string>;
  tempLog: { op: 'prepare' | 'remove'; dir: string }[];
}

const CONTAINER: Record<string, string> = { mp4: 'mov,mp4,m4a,3gp,3g2,mj2', m4a: 'mov,mp4,m4a,3gp,3g2,mj2', mov: 'mov,mp4,m4a,3gp,3g2,mj2', mkv: 'matroska,webm', webm: 'matroska,webm', ts: 'mpegts' };
export const containerOf = (ext: string): string => CONTAINER[ext.toLowerCase()] ?? ext.toLowerCase();

/** URL markers: `disguised` = raw MPEG-TS lasting 25 h (disguised-hls.md #5), `unfixable` survives the remux, `broken` = unopenable. */
export function factsOfDownload(url: string, path: string, opts: { skipped: boolean; liveSec?: number }): FileFacts | null {
  if (url.includes('broken')) return null;
  const ext = /\.([^.\\]+)$/.exec(path)?.[1] ?? '';
  if (url.includes('disguised') || url.includes('unfixable')) return { formatName: 'mpegts', durationSec: 90034.9, unfixable: url.includes('unfixable') };
  const full = opts.liveSec ?? DURATION;
  return { formatName: containerOf(ext), durationSec: opts.skipped ? full - 2 : full };
}

export function createFakeFiles(): FakeFiles {
  const facts = new Map<string, FileFacts>();
  const kept = new Map<string, string>();
  const refilled = new Set<string>();
  const temps = new Set<string>();
  const sizes = new Map<string, number>();
  const tempLog: FakeFiles['tempLog'] = [];
  return {
    facts,
    kept,
    refilled,
    temps,
    sizes,
    tempLog,
    size: async (path) => sizes.get(path) ?? null,
    async prepareTemp(dir) {
      temps.add(dir);
      tempLog.push({ op: 'prepare', dir });
    },
    async removeTemp(dir) {
      temps.delete(dir);
      tempLog.push({ op: 'remove', dir });
      for (const [file, url] of kept) if (url.startsWith(`${dir}|`)) kept.delete(file);
    },
    async replace(tmp, target) {
      const f = facts.get(tmp);
      if (!f || !facts.has(target)) throw `replace ${target}: both files must exist`;
      facts.set(target, f);
      facts.delete(tmp);
    },
    async discardGapOutput(file, temp) {
      const entry = kept.get(file);
      if (entry === undefined || !entry.startsWith(`${temp}|`)) throw `no kept fragments in ${temp}`;
      facts.delete(file);
      refilled.add(entry.slice(temp.length + 1));
    },
  };
}
