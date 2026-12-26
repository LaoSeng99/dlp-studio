import type { ItemOutcome, ListEntry } from '../core/listSync';
import type { Task } from '../core/task';
import { t as text } from '../i18n';
import { hostOf, urlKey } from '../core/urls';
import type { NewHistoryRow } from '../platform/sql/repos';
import type { Platform } from '../platform/types';

export function historyRow(t: Task, status: 'done' | 'failed' | 'interrupted', at: number): NewHistoryRow {
  const m = t.meta;
  return {
    kind: t.kind,
    status,
    url: t.url,
    urlKey: urlKey(t.url),
    host: t.host || null,
    title: m.title ?? null,
    uploader: m.uploader ?? null,
    thumbnail: m.thumbnail ?? null,
    extractor: m.extractor ?? null,
    videoId: m.videoId ?? null,
    filePath: t.files.length > 0 ? t.files[t.files.length - 1] : null,
    sizeBytes: m.sizeBytes ?? null,
    presetId: t.presetId,
    listId: null,
    argsJson: JSON.stringify(t.segments ?? []),
    jobJson: null,
    error: t.error?.message ?? null,
    startedAt: t.startedAt ?? null,
    finishedAt: t.finishedAt ?? at,
  };
}

/** One video of a list sync. `entry` is what the listing said about it, for one that failed before yt-dlp printed its metadata. */
export function listHistoryRow(
  o: Extract<ItemOutcome, { kind: 'added' | 'existing' | 'failed' }>,
  c: { listId: string; presetId: string; kind: 'video' | 'music'; channelUrl: string; entry: ListEntry | undefined; argsJson: string },
): NewHistoryRow {
  const m = o.meta;
  const url = m?.webpageUrl ?? c.entry?.url ?? c.channelUrl;
  const failed = o.kind === 'failed' ? o : null;
  return {
    kind: c.kind,
    status: failed ? 'failed' : 'done',
    url,
    urlKey: urlKey(url),
    host: hostOf(url) || null,
    title: m?.title ?? c.entry?.title ?? null,
    uploader: m?.uploader ?? null,
    thumbnail: m?.thumbnail ?? null,
    extractor: m?.extractor ?? null,
    videoId: m?.id ?? failed?.errorId ?? null,
    filePath: o.kind === 'failed' ? null : o.file,
    sizeBytes: m?.sizeBytes ?? null,
    presetId: c.presetId,
    listId: c.listId,
    argsJson: c.argsJson,
    jobJson: null,
    error: failed?.error.message ?? null,
    startedAt: null,
    finishedAt: Date.now(),
  };
}

/** What is really on disk; the site's figure is often an estimate, or from before a conversion. */
export async function withRealSize(platform: Platform, row: NewHistoryRow): Promise<NewHistoryRow> {
  if (!row.filePath) return row;
  const size = await platform.files.size(row.filePath).catch(() => null);
  return size === null ? row : { ...row, sizeBytes: size };
}

const baseName = (p: string) => p.slice(Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/')) + 1);

/** Runs on a status change. Cancelled tasks are not written (components.md §7.2). */
export function runEffects(
  prev: Task,
  next: Task,
  deps: { platform: Platform; record(row: NewHistoryRow): void; notifyOnDone(): boolean },
): void {
  if (prev.status === next.status) return;
  if (next.status === 'done' || next.status === 'failed') {
    deps.record(historyRow(next, next.status, Date.now()));
  }
  if (next.status === 'done' && deps.notifyOnDone()) {
    const file = next.files[next.files.length - 1];
    const name = next.meta.title ?? (file ? baseName(file) : next.url);
    deps.platform.notify
      .notify(text(next.incomplete ? 'notify.incomplete' : 'notify.done'), name)
      .catch(() => {});
  }
}
