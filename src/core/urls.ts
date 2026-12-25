import type { Task } from './task';

/** Dedupe key: host lowercased (the URL parser does it), fragment dropped. null if not an http(s) URL. */
export function normalizeUrl(u: string): string | null {
  let x: URL;
  try {
    x = new URL(u.trim());
  } catch {
    return null;
  }
  if ((x.protocol !== 'http:' && x.protocol !== 'https:') || !x.hostname) return null;
  x.hash = '';
  return x.href;
}

export function hostOf(u: string): string {
  try {
    return new URL(u.trim()).hostname;
  } catch {
    return '';
  }
}

const DIRECT_EXT = /\.(m3u8|mpd|mp4|m4v|mkv|webm|mov|ts|flv|mp3|m4a|aac|opus|ogg|wav|flac)$/i;

/** A media file or manifest by its path. Judged from the URL alone, since `-o` is fixed at paste time. */
export function isDirectUrl(u: string): boolean {
  try {
    return DIRECT_EXT.test(new URL(u.trim()).pathname);
  } catch {
    return false;
  }
}

/** How a pasted link is matched to a past download (round6 D1): host (with a non-default port) and path, fragment dropped.
 * A direct link drops the query too, so a re-signed link still matches; a page keeps it, since `watch?v=` is the video. */
export function urlKey(u: string): string | null {
  try {
    const x = new URL(u.trim());
    return x.host + x.pathname + (DIRECT_EXT.test(x.pathname) ? '' : x.search);
  } catch {
    return null;
  }
}

/** Mixes and the signed-in user's own lists answer as a single video, after 5 s (stage7-errors.md). */
const NO_LOOKUP = /^(RD|WL|LL)/;

function listOf(u: string): { id: string; page: boolean } | null {
  try {
    const x = new URL(u.trim());
    const id = x.searchParams.get('list');
    if (!id || NO_LOOKUP.test(id)) return null;
    return { id, page: !x.searchParams.get('v') && /\/(playlist|watch)\/?$/.test(x.pathname) };
  } catch {
    return null;
  }
}

/** The playlist a video link also names (`watch?v=…&list=…`). Null for a playlist's own page: it names no video to choose instead. */
export function playlistIdOf(u: string): string | null {
  const l = listOf(u);
  return l && !l.page ? l.id : null;
}

const HANDLE = /^\/@[^/]+(\/(featured|videos|shorts|streams|releases|podcasts|courses|playlists|community|posts))?\/?$/;
const CHANNEL = /^\/(channel|c|user)\/[^/]+(\/(?!live\/?$)[^/]+)?\/?$/;

/** A channel's page or one of its tabs. Not `/live`: that is the one video on air. */
function isChannelPage(u: string): boolean {
  try {
    const x = new URL(u.trim());
    return HANDLE.test(x.pathname) || (/(^|\.)youtube\.com$/.test(x.hostname) && CHANNEL.test(x.pathname));
  } catch {
    return false;
  }
}

/** A playlist or channel and no video. `--no-playlist` does nothing for it, so as a card it would download every video (stage7-errors.md). */
export const isListPage = (u: string): boolean => !!listOf(u)?.page || isChannelPage(u);

/** FNV-1a over host and path, query left out, so a re-signed link of the same file keeps its name. */
const fnv8 = (s: string): string => {
  let h = 0x811c9dc5;
  for (const c of s) {
    h ^= c.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
};

export function urlHash8(u: string): string {
  const x = new URL(u.trim());
  return fnv8(x.hostname + x.pathname);
}

/** Names a task's temp folder. The whole normalized link, query included: two links that may run side by side never share one. */
export const tempKey = (u: string): string => fnv8(normalizeUrl(u) ?? u.trim());

/** The same for a list's channel. Its id, not its URL: two lists may hold one channel and share a folder. */
export const channelTempKey = (channelId: string): string => fnv8(channelId);

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** A file name Windows accepts: no reserved characters, no trailing dot or space, no device names. '' if nothing is left. */
export function sanitizeName(raw: string): string {
  let s = raw.replace(/\s+/g, ' ').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim();
  s = s.replace(/[. ]+$/, '');
  if (s.length > 200) s = s.slice(0, 200).replace(/[. ]+$/, '');
  if (RESERVED.test(s)) s = `_${s}`;
  return s;
}

/** URLs keep their original text for yt-dlp. A non-empty line with no URL counts as ignored. */
export function extractUrls(text: string): { urls: string[]; ignored: number } {
  const urls: string[] = [];
  const seen = new Set<string>();
  let ignored = 0;
  for (const line of text.split(/\r\n|\r|\n/)) {
    const tokens = line.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    let found = false;
    for (const tok of tokens) {
      const key = normalizeUrl(tok);
      if (key === null) continue;
      found = true;
      if (seen.has(key)) continue;
      seen.add(key);
      urls.push(tok);
    }
    if (!found) ignored++;
  }
  return { urls, ignored };
}

/** A failed task counts too: the user retries it instead of adding a second card. */
export function findDuplicate(url: string, tasks: Iterable<Task>): Task | null {
  const key = normalizeUrl(url);
  if (key === null) return null;
  for (const t of tasks) {
    if (t.status !== 'done' && t.status !== 'cancelled' && normalizeUrl(t.url) === key) return t;
  }
  return null;
}
