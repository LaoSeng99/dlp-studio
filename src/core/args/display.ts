import type { Segment } from './types';

/** Display only: hides query values, which often carry signed tokens. Copy and the real args keep the full URL. */
export const maskQuery = (url: string): string => url.replace(/([?&][^=&#]+=)[^&#]*/g, '$1…');

export type ToolName = 'yt-dlp' | 'ffprobe' | 'ffmpeg';

/** Stands in for the link in the queue preview while the URL box is empty. */
export const URL_PLACEHOLDER = '<url>';

/** Mirrors `Dep::exe_path` (src-tauri/src/deps.rs) and the ffprobe arm of runner.rs: change both together. */
export function exePath(tool: ToolName, bin: string): string {
  const root = bin.replace(/[\\/]+$/, '');
  return tool === 'yt-dlp' ? `${root}\\yt-dlp\\yt-dlp.exe` : `${root}\\ffmpeg\\${tool}.exe`;
}

const BARE = /^[A-Za-z0-9_\-.:=,/\\+?]+$/;
const wrap = (a: string) => `'${a.replace(/'/g, "''")}'`;

/** PowerShell single quotes: nothing inside expands, and `'` is written twice. */
export const psQuote = (a: string): string => (BARE.test(a) ? a : wrap(a));

/** What the copy button puts on the clipboard: runs in PowerShell exactly as the app ran it. */
export const copyText = (exe: string, args: readonly string[]): string =>
  ['&', `'${exe.replace(/'/g, "''")}'`, ...args.map(psQuote)].join(' ');

export interface DisplayCtx {
  /** The app's data folder (the parent of bin); shown as `…\dlp-studio`. */
  dataRoot: string;
}

export const dataRootOf = (bin: string): string => bin.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]+$/, '');

export interface DisplayToken {
  text: string;
  /** The full argument, for the hover title; null when nothing was shortened. */
  full: string | null;
  tag: Segment['tag'];
}

/** Shortens for the eye only: the data folder, query values, and header values (they may carry a token). */
export function displayTokens(segments: readonly Segment[], ctx: DisplayCtx): DisplayToken[] {
  const out: DisplayToken[] = [];
  const root = ctx.dataRoot;
  for (const seg of segments) {
    seg.args.forEach((a, i) => {
      let text = a;
      if (seg.tag === 'url') text = maskQuery(a);
      else if (i > 0 && seg.args[i - 1] === '--add-headers') text = a.replace(/^([^:]*:).*$/, '$1…');
      else if (root && a.toLowerCase().includes(root.toLowerCase())) text = replaceAll(a, root, '…\\dlp-studio');
      // Quoted as the real arg would be, so a shortened value never looks safer to paste than it is.
      const shown = BARE.test(a) || a === URL_PLACEHOLDER ? text : wrap(text);
      out.push({ text: shown, full: text === a ? null : a, tag: seg.tag });
    });
  }
  return out;
}

function replaceAll(s: string, find: string, by: string): string {
  const lower = s.toLowerCase();
  const f = find.toLowerCase();
  let out = '';
  let at = 0;
  for (let i = lower.indexOf(f); i >= 0; i = lower.indexOf(f, at)) {
    out += s.slice(at, i) + by;
    at = i + find.length;
  }
  return out + s.slice(at);
}

/** Indexes in `next` of args that `prev` did not have, counted by occurrence so a shift does not light up the whole row. */
export function freshTokens(prev: readonly string[], next: readonly string[]): Set<number> {
  const left = new Map<string, number>();
  for (const a of prev) left.set(a, (left.get(a) ?? 0) + 1);
  const fresh = new Set<number>();
  next.forEach((a, i) => {
    const n = left.get(a) ?? 0;
    if (n > 0) left.set(a, n - 1);
    else fresh.add(i);
  });
  return fresh;
}
