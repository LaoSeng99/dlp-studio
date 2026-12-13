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
