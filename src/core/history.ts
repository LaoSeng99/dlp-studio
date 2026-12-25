import type { HistoryItem } from '../shared/history';
import { SCENES } from './args/presets';
import type { Preset, SceneId } from './args/types';
import { normalizeUrl } from './urls';

export type Day = '今天' | '昨天' | '更早';

const midnightOf = (at: number) => new Date(at).setHours(0, 0, 0, 0);

export function dayOf(at: number, now: number): Day {
  const today = midnightOf(now);
  if (at >= today) return '今天';
  // Noon of the day before, so a 23 or 25 hour day does not land on the wrong date.
  return at >= midnightOf(today - 12 * 3_600_000) ? '昨天' : '更早';
}

/** Rows come newest first. `more` means older rows are not loaded, so the last group's size is not known yet. */
export function groupByDay(items: HistoryItem[], now: number, more: boolean): { day: Day; items: HistoryItem[]; count: number | null }[] {
  const groups: { day: Day; items: HistoryItem[]; count: number | null }[] = [];
  for (const it of items) {
    const day = dayOf(it.finishedAt, now);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(it);
    else groups.push({ day, items: [it], count: null });
  }
  groups.forEach((g, i) => (g.count = more && i === groups.length - 1 ? null : g.items.length));
  return groups;
}

const BLOCK = 50;

/** Cuts rows into runs the page can skip while off screen. Cut by id, so deleting a row moves no other row to another block. */
export function blocksOf<T extends { id: number }>(items: T[]): { key: string; items: T[] }[] {
  const blocks: { key: string; items: T[] }[] = [];
  const used = new Map<number, number>();
  let last = NaN;
  for (const it of items) {
    const n = Math.floor(it.id / BLOCK);
    if (n !== last) {
      const nth = used.get(n) ?? 0;
      used.set(n, nth + 1);
      blocks.push({ key: `${n}:${nth}`, items: [] });
      last = n;
    }
    blocks[blocks.length - 1].items.push(it);
  }
  return blocks;
}

/** `12:01` today and yesterday, then `12月3日`, with the year once it differs. */
export function timeLabel(at: number, now: number): string {
  const d = new Date(at);
  if (dayOf(at, now) !== '更早') return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const md = `${d.getMonth() + 1}月${d.getDate()}日`;
  return d.getFullYear() === new Date(now).getFullYear() ? md : `${d.getFullYear()}年${md}`;
}

/** A custom preset goes by its name; one since deleted by its kind. */
export function presetLabel(h: Pick<HistoryItem, 'presetId' | 'kind'>, mine: Preset[]): string {
  if (Object.keys(SCENES).includes(h.presetId)) return SCENES[h.presetId as SceneId].short;
  return mine.find((p) => p.id === h.presetId)?.name ?? (h.kind === 'music' ? '音乐' : '视频');
}

/** A list's video that failed before yt-dlp named it may only have its channel's link, which would download the whole channel. */
export function onlyChannelLink(h: Pick<HistoryItem, 'url' | 'title' | 'videoId' | 'listId'>, channelUrls: string[] | null): boolean {
  if (h.listId === null) return false;
  if (h.videoId === null) return true;
  const key = normalizeUrl(h.url);
  return channelUrls ? channelUrls.some((u) => normalizeUrl(u) === key) : h.title === null;
}

export type HistoryAction = 'open' | 'reveal' | 'copy' | 'retry' | 'remove' | 'remove-file' | 'remove-resync';

/** design §7. `list` is the row's list when it still exists. */
export function historyActions(h: HistoryItem, list: boolean): Set<HistoryAction> {
  const out = new Set<HistoryAction>(['copy', 'remove']);
  if (h.status !== 'done') return out.add('retry');
  if (h.filePath) out.add('open').add('reveal').add('remove-file');
  // Without both, its archive line is unknown.
  if (list && h.extractor && h.videoId) out.add('remove-resync');
  return out;
}