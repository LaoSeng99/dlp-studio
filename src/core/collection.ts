import { parseInfo } from './meta';
import { isObj, parseLine } from './runner/parse';

/** An album, set or channel: its entries are pages of their own. A post holding several videos is not one (stage7-errors.md). */
export interface Collection {
  title: string | null;
  /** Null when the site does not say, or when the entries are lists themselves, like a channel's tabs. */
  count: number | null;
}

const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
const PAGE_ENTRY = new Set<unknown>(['url', 'url_transparent', 'playlist']);

/** Reads the prefetch, which lists at most two entries without opening them. */
export function collectionFromJson(stdout: string): Collection | null {
  const v = parseInfo(stdout);
  if (!isObj(v) || v._type !== 'playlist' || !Array.isArray(v.entries)) return null;
  const entries = v.entries.filter(isObj);
  if (entries.length < 2 || !PAGE_ENTRY.has(entries[0]._type)) return null;
  const countable = entries[0]._type !== 'playlist' && typeof v.playlist_count === 'number';
  return { title: str(v.title), count: countable ? (v.playlist_count as number) : null };
}

const PLAYLIST_RE = /^\[download\] Downloading playlist: (.*)$/;
const OPENS_PAGE_RE = /^\[[^\]]+\] Extracting URL: /;
/** The first entry is a video on this very page, or one video in parts. */
const INLINE_RE = /^(\[info\] |DLP|\[download\] (Destination|Downloading multi_video): )/;

/** Fed a download's stdout, answers at the first entry that is another page, before any file has started. */
export function collectionWatch(): (line: string) => Collection | null {
  let state: 'before' | 'listing' | 'first-item' | 'over' = 'before';
  let title: string | null = null;
  let count = 0;
  return (line) => {
    if (state === 'over') return null;
    const list = PLAYLIST_RE.exec(line);
    if (state === 'first-item' && (list || OPENS_PAGE_RE.test(line))) {
      state = 'over';
      return { title, count: list ? null : count };
    }
    if (INLINE_RE.test(line)) state = 'over';
    else if (state === 'before' && list) {
      state = 'listing';
      title = list[1] && list[1] !== '<Untitled>' ? list[1] : null;
    } else if (state === 'listing') {
      const item = parseLine(line);
      if (item.kind === 'item') {
        count = item.count;
        state = count > 1 ? 'first-item' : 'over';
      }
    }
    return null;
  };
}
