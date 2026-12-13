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
  return {
    facts,
    async replace(tmp, target) {
      const f = facts.get(tmp);
      if (!f || !facts.has(target)) throw `replace ${target}: both files must exist`;
      facts.set(target, f);
      facts.delete(tmp);
    },
  };
}
