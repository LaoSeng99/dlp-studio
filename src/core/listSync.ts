import { type Msg, msg } from '../shared/msg';
import { errorLines, humanizeError, type TaskError } from './outcome';
import { type DownloadMeta, isObj, type ParsedLine } from './runner/parse';
import { extractUrls, sanitizeName } from './urls';

export interface ListEntry {
  /** Its archive line, or null when the listing does not say which video it is (stage5-lists.md L3). */
  key: string | null;
  title: string | null;
  url: string | null;
  /** Live now or upcoming; a sync skips it. */
  live: boolean;
}

export interface FlatPlaylist {
  name: string | null;
  avatar: string | null;
  banner: string | null;
  entries: ListEntry[];
}

type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** One line of a --download-archive file. */
export const archiveKey = (extractor: string, id: string): string => `${extractor.toLowerCase()} ${id}`;

/** An entry can itself be a playlist, e.g. on a channel's /playlists page; yt-dlp expands it, a flat listing does not. */
const NOT_A_VIDEO = /(Tab|Playlist|Channel|User)$/;

function entryOf(e: Obj): ListEntry {
  const extractor = str(e.ie_key) ?? str(e.extractor_key);
  const id = str(e.id);
  return {
    key: extractor && id && !NOT_A_VIDEO.test(extractor) ? archiveKey(extractor, id) : null,
    title: str(e.title),
    url: str(e.webpage_url) ?? str(e.url),
    live: e.live_status === 'is_live' || e.live_status === 'is_upcoming' || e.is_live === true,
  };
}

function collect(o: Obj, out: Map<string, ListEntry>): void {
  if (!Array.isArray(o.entries)) return;
  for (const e of o.entries) {
    if (!isObj(e)) continue;
    // A channel's root URL nests one playlist per tab (L1).
    if (Array.isArray(e.entries)) {
      collect(e, out);
      continue;
    }
    const entry = entryOf(e);
    out.set(entry.key ?? entry.url ?? `#${out.size}`, entry);
  }
}

function images(o: Obj): { avatar: string | null; banner: string | null } {
  const all = (Array.isArray(o.thumbnails) ? o.thumbnails : []).filter(isObj).flatMap((t) => {
    const url = str(t.url);
    const w = num(t.width);
    const h = num(t.height);
    return url ? [{ url, id: str(t.id) ?? '', w, ratio: w && h ? w / h : null }] : [];
  });
  const byWidth = (a: { w: number | null }, b: { w: number | null }) => (a.w ?? 0) - (b.w ?? 0);
  const square = all.filter((t) => t.ratio !== null && t.ratio > 0.9 && t.ratio < 1.1).sort(byWidth);
  const wide = all.filter((t) => t.ratio !== null && t.ratio >= 1.3).sort(byWidth);
  const named = (s: string) => all.find((t) => t.id.startsWith(s))?.url ?? null;
  return { avatar: square[0]?.url ?? named('avatar'), banner: wide[0]?.url ?? named('banner') };
}

/** Reads `-J --flat-playlist`. Null when yt-dlp printed no playlist or video. A single video counts as a list of one. */
export function parseFlatPlaylist(json: unknown): FlatPlaylist | null {
  if (!isObj(json)) return null;
  const { avatar, banner } = images(json);
  const name = str(json.title);
  if (!Array.isArray(json.entries)) {
    if (!str(json.id)) return null;
    return { name, avatar: null, banner: str(json.thumbnail) ?? banner, entries: [entryOf(json)] };
  }
  const entries = new Map<string, ListEntry>();
  collect(json, entries);
  const first = json.entries.find(isObj);
  return { name, avatar, banner: banner ?? (first ? images(first).banner : null), entries: [...entries.values()] };
}

export interface PlaylistInfo {
  name: string;
  count: number | null;
  /** The playlist's own page, without the video the pasted link also named. */
  url: string;
}

/** Reads `-J --flat-playlist --playlist-items 0`. Null for a single video, which is what a list yt-dlp cannot open comes back as. */
export function parsePlaylistInfo(json: unknown): PlaylistInfo | null {
  if (!isObj(json) || json._type !== 'playlist') return null;
  const name = str(json.title);
  const url = str(json.webpage_url);
  return name && url ? { name, count: num(json.playlist_count), url } : null;
}

/** `Films`, then `Films 2`: a new list may not share a name. */
export function freeName(name: string, taken: string[]): string {
  let n = name.trim();
  for (let i = 2; taken.includes(n); i++) n = `${name.trim()} ${i}`;
  return n;
}

export interface ChannelCounts {
  total: number;
  /** Null when some entry has no key, so the archive cannot be compared. */
  recorded: number | null;
  /** An estimate: yt-dlp makes the final decision from its archive. Live entries are not counted. */
  fresh: number | null;
}

export function countAgainstArchive(entries: ListEntry[], archiveLines: string[]): ChannelCounts {
  const total = entries.length;
  if (entries.some((e) => e.key === null)) return { total, recorded: null, fresh: null };
  const known = new Set(archiveLines.map((l) => l.trim()));
  const recorded = entries.filter((e) => known.has(e.key!)).length;
  return { total, recorded, fresh: entries.filter((e) => !e.live && !known.has(e.key!)).length };
}

export type ItemOutcome =
  | { kind: 'added'; meta: DownloadMeta | null; file: string }
  | { kind: 'existing'; meta: DownloadMeta | null; file: string }
  | { kind: 'archived' }
  | { kind: 'filtered' }
  | { kind: 'failed'; meta: DownloadMeta | null; error: TaskError; errorId: string | null };

interface Item {
  meta: DownloadMeta | null;
  file: string | null;
  /** A path yt-dlp found on disk. Resuming a merge names a stream here, so it only counts when it is the final file. */
  existing: string | null;
  skip: 'archived' | 'filtered' | null;
  errors: string[];
}

/** Splits a sync's output into videos. `head` keeps the errors printed before the first one: those are the channel's own. */
export interface SyncState {
  item: Item | null;
  /** Videos ended so far. */
  seen: number;
  head: string[];
}

export const syncStart = (): SyncState => ({ item: null, seen: 0, head: [] });
const newItem = (): Item => ({ meta: null, file: null, existing: null, skip: null, errors: [] });

/** `ERROR:` lines, and the line after a bare one, which holds its text. */
const withError = (errors: string[], text: string): string[] =>
  text.startsWith('ERROR:') || errors[errors.length - 1]?.trim() === 'ERROR:' ? [...errors, text] : errors;

function outcomeOf(it: Item | null): ItemOutcome | null {
  if (!it) return null;
  if (it.file !== null) return { kind: it.existing === it.file ? 'existing' : 'added', meta: it.meta, file: it.file };
  const errors = errorLines(it.errors);
  if (errors.length > 0) {
    const id = errors.map((e) => /^\[[^\]]+\] (\S+): /.exec(e)?.[1]).find(Boolean) ?? null;
    return { kind: 'failed', meta: it.meta, error: humanizeError(it.errors), errorId: it.meta?.id ?? id };
  }
  return it.skip ? { kind: it.skip } : null;
}

/** Feeds one line. `ended` is the previous video, complete once the next one begins. */
export function syncLine(s: SyncState, line: ParsedLine): { state: SyncState; ended: ItemOutcome | null } {
  const patch = (p: Partial<Item>) => ({ state: { ...s, item: { ...(s.item ?? newItem()), ...p } }, ended: null });
  switch (line.kind) {
    case 'item': {
      const ended = outcomeOf(s.item);
      return { state: { ...s, item: newItem(), seen: s.seen + (ended ? 1 : 0) }, ended };
    }
    case 'meta':
      return patch({ meta: line.meta });
    case 'file':
      return patch({ file: line.path });
    case 'already-downloaded':
      return patch({ existing: line.path });
    case 'archived':
    case 'filtered':
      return patch({ skip: line.kind });
    case 'log': {
      const errors = withError(s.item ? s.item.errors : s.head, line.text);
      if (errors === (s.item ? s.item.errors : s.head)) return { state: s, ended: null };
      return s.item ? patch({ errors }) : { state: { ...s, head: errors }, ended: null };
    }
    default:
      return { state: s, ended: null };
  }
}

export function syncEnd(s: SyncState): { state: SyncState; ended: ItemOutcome | null } {
  const ended = outcomeOf(s.item);
  return { state: { ...s, item: null, seen: s.seen + (ended ? 1 : 0) }, ended };
}

/** Why a whole channel failed, as opposed to one of its videos. */
export function channelError(lines: string[], exitCode: number | null): Msg {
  const e = humanizeError(lines, exitCode);
  return e.code === 'unavailable' ? msg('error.channelGone') : e.message;
}

export type ChannelPhase = 'idle' | 'wait' | 'list' | 'dl' | 'done' | 'checked' | 'error';

export interface SyncResult {
  added: number;
  /** In the archive or already on disk. */
  skipped: number;
  failed: number;
  live: number;
}

export interface ChannelRun {
  phase: ChannelPhase;
  mode: 'check' | 'sync';
  redownload: boolean;
  /** Videos handled, out of `n`. With `every`, archived and live ones count too. */
  i: number;
  n: number;
  every: boolean;
  current: string | null;
  result: SyncResult;
  error: Msg | null;
}

export type ChannelEvent =
  | { type: 'wait'; mode: 'check' | 'sync'; redownload: boolean }
  | { type: 'listing' }
  | { type: 'checked' }
  /** Listed, and back in the pool's queue for the download itself. */
  | { type: 'listed' }
  | { type: 'syncing'; counts: ChannelCounts }
  | { type: 'current'; title: string }
  | { type: 'item'; outcome: ItemOutcome }
  | { type: 'done' }
  | { type: 'failed'; error: Msg }
  | { type: 'stopped' };

const NO_RESULT: SyncResult = { added: 0, skipped: 0, failed: 0, live: 0 };
const RESULT_KEY = { added: 'added', existing: 'skipped', archived: 'skipped', failed: 'failed', filtered: 'live' } as const;

export const isBusy = (r: ChannelRun | undefined): boolean => r?.phase === 'wait' || r?.phase === 'list' || r?.phase === 'dl';

/** An event that does not fit the phase returns the same run, as in core/task.ts. */
export function reduceChannel(r: ChannelRun | undefined, ev: ChannelEvent): ChannelRun | undefined {
  if (ev.type === 'wait') {
    if (isBusy(r)) return r;
    return { phase: 'wait', mode: ev.mode, redownload: ev.redownload, i: 0, n: 0, every: false, current: null, result: NO_RESULT, error: null };
  }
  if (!r || !isBusy(r)) return r;
  switch (ev.type) {
    case 'listing':
      return { ...r, phase: 'list' };
    case 'checked':
      return { ...r, phase: 'checked' };
    case 'listed':
      return { ...r, phase: 'wait' };
    case 'syncing': {
      const every = r.redownload || ev.counts.fresh === null;
      return { ...r, phase: 'dl', every, n: every ? ev.counts.total : ev.counts.fresh! };
    }
    case 'current':
      return r.phase === 'dl' && r.current !== ev.title ? { ...r, current: ev.title } : r;
    case 'item': {
      if (r.phase !== 'dl') return r;
      const k = RESULT_KEY[ev.outcome.kind];
      const counts = r.every || (ev.outcome.kind !== 'archived' && ev.outcome.kind !== 'filtered');
      return { ...r, i: counts ? Math.min(r.i + 1, r.n) : r.i, result: { ...r.result, [k]: r.result[k] + 1 } };
    }
    case 'done':
      return { ...r, phase: 'done', current: null };
    case 'failed':
      return { ...r, phase: 'error', current: null, error: ev.error };
    case 'stopped':
      return { ...r, phase: 'idle', current: null };
  }
}

/** `current` is the channel the sync bar names: one downloading if any, else the first busy one. */
export function aggregateList(chIds: string[], runs: Record<string, ChannelRun>): { busy: boolean; current: string | null } {
  const busy = chIds.filter((id) => isBusy(runs[id]));
  return { busy: busy.length > 0, current: busy.find((id) => runs[id].phase === 'dl') ?? busy[0] ?? null };
}

/** "Only the next sync": cleared once that sync is over, unless a channel was stopped half way. */
export function shouldClearRedownload(chIds: string[], runs: Record<string, ChannelRun>): boolean {
  const rs = chIds.flatMap((id) => (runs[id]?.redownload ? [runs[id]] : []));
  return rs.some((r) => r.phase === 'done') && rs.every((r) => r.phase === 'done' || r.phase === 'error' || r.phase === 'checked');
}

/** '' while nothing is typed yet counts as a problem too; the form decides when to show it. */
export function listNameProblem(name: string, others: string[]): Msg | null {
  const n = name.trim();
  if (!n) return msg('lists.nameRequired');
  return others.includes(n) ? msg('lists.nameTaken', { name: n }) : null;
}

export interface NewListDraft {
  name: string;
  presetId: string;
  dir: string;
  /** Once typed or picked, the folder stops following the name. */
  dirTouched: boolean;
  urls: string;
}

const ABSOLUTE = /^([a-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/i;

export function validateNewList(d: NewListDraft, existingNames: string[], root: string): { problem: Msg | null; dir: string; urls: string[]; ignored: number } {
  const dir = d.dirTouched ? d.dir.trim() : `${root.replace(/[\\/]+$/, '')}\\${sanitizeName(d.name)}`;
  const problem = listNameProblem(d.name, existingNames) ?? (ABSOLUTE.test(dir) ? null : msg('lists.fullPath'));
  return { problem, dir, ...extractUrls(d.urls) };
}

/** Shown until the first check brings the real name. */
export function channelLabel(url: string): string {
  return url.trim().replace(/^https?:\/\/[^/]+\/?@?/i, '').replace(/\/+$/, '') || url.trim().replace(/^https?:\/\//i, '');
}
