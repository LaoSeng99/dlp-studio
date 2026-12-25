import type { HistoryItem } from '../shared/history';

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

/** `12:01` today and yesterday, then `12月3日`, with the year once it differs. */
export function timeLabel(at: number, now: number): string {
  const d = new Date(at);
  if (dayOf(at, now) !== '更早') return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const md = `${d.getMonth() + 1}月${d.getDate()}日`;
  return d.getFullYear() === new Date(now).getFullYear() ? md : `${d.getFullYear()}年${md}`;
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