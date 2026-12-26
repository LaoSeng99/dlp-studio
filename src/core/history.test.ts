import { describe, expect, it } from 'vitest';
import { tr } from '../i18n';
import type { HistoryItem } from '../shared/history';
import { defaultOptions } from './args/presets';
import { blocksOf, dayOf, groupByDay, historyActions, onlyChannelLink, presetLabel, timeLabel } from './history';

const at = (d: number, h: number, m = 0, mo = 12, y = 2026) => new Date(y, mo - 1, d, h, m).getTime();
const NOW = at(25, 14, 30);
const row = (id: number, finishedAt: number, o: Partial<HistoryItem> = {}): HistoryItem => ({
  id, kind: 'video', status: 'done', url: 'https://example.com/v', title: 't', uploader: 'u', thumbnail: null, extractor: 'Example', videoId: 'v1',
  filePath: 'C:\\x.mp4', sizeBytes: 1, presetId: 'video-best', listId: null, error: null, finishedAt, ...o,
});

describe('days', () => {
  it.each([
    [at(25, 0), 'today', '00:00'],
    [at(24, 23, 59), 'yesterday', '23:59'],
    [at(24, 0), 'yesterday', '00:00'],
    [at(23, 23, 59), 'earlier', '12月23日'],
    [at(3, 9, 5, 1, 2025), 'earlier', '2025年1月3日'],
  ])('%#', (t, day, label) => {
    expect(dayOf(t, NOW)).toBe(day);
    expect(timeLabel(t, NOW, 'zh-Hans')).toBe(label);
  });

  it('the clock was set back: a row from the future is today', () => {
    expect(dayOf(at(26, 1), NOW)).toBe('today');
  });

  it('groups in order and leaves out the count of a group that may go on', () => {
    const rows = [row(4, at(25, 9)), row(3, at(24, 9)), row(2, at(24, 8)), row(1, at(3, 8))];
    expect(groupByDay(rows, NOW, true).map((g) => [g.day, g.items.length, g.count])).toEqual([['today', 1, 1], ['yesterday', 2, 2], ['earlier', 1, null]]);
    expect(groupByDay(rows, NOW, false)[2].count).toBe(1);
    expect(groupByDay([], NOW, false)).toEqual([]);
  });
});

describe('historyActions', () => {
  const of = (o: Partial<HistoryItem>, list = false) => [...historyActions(row(1, NOW, o), list)].sort();

  it('a manual download', () => expect(of({})).toEqual(['copy', 'open', 'remove', 'remove-file', 'reveal']));
  it('from a list that still exists', () => expect(of({ listId: 'l' }, true)).toContain('remove-resync'));
  it('from a deleted list, or without an id', () => {
    expect(of({ listId: 'l' })).not.toContain('remove-resync');
    expect(of({ listId: 'l', videoId: null }, true)).not.toContain('remove-resync');
  });
  it.each(['failed', 'interrupted'] as const)('%s has no file to open or delete', (status) => {
    expect(of({ status, listId: 'l' }, true)).toEqual(['copy', 'remove', 'retry']);
  });
});
it('names the preset: built-in, custom, or the kind once it is deleted', () => {
  const mine = [{ id: 'p-1', name: '通勤', builtin: false, base: 'video-best' as const, opts: defaultOptions() }];
  expect(tr(presetLabel({ presetId: 'video-best', kind: 'video' }, mine))).toBe('视频·最高');
  expect(tr(presetLabel({ presetId: 'p-1', kind: 'video' }, mine))).toBe('通勤');
  expect(tr(presetLabel({ presetId: 'p-gone', kind: 'music' }, mine))).toBe('音乐');
});

it('knows a row that only has its channel link', () => {
  const h = { url: 'https://example.com/v/a', title: null, videoId: 'a', listId: 'l' };
  const channels = ['https://example.com/@cc'];
  expect(onlyChannelLink(h, channels)).toBe(false);
  expect(onlyChannelLink({ ...h, videoId: null }, channels)).toBe(true);
  expect(onlyChannelLink({ ...h, url: 'https://EXAMPLE.com/@cc' }, channels)).toBe(true);
  expect(onlyChannelLink(h, null)).toBe(true);
  expect(onlyChannelLink({ ...h, title: 'A' }, null)).toBe(false);
  expect(onlyChannelLink({ ...h, videoId: null, listId: null }, null)).toBe(false);
});

describe('blocksOf', () => {
  const ids = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: from - i }));

  it('keeps every row in its order and gives each block its own key, also when the ids are not in order', () => {
    const rows = [...ids(120, 60), { id: 119_000 }, ...ids(60, 30), { id: 118 }];
    const blocks = blocksOf(rows);
    expect(blocks.flatMap((b) => b.items)).toEqual(rows);
    expect(new Set(blocks.map((b) => b.key)).size).toBe(blocks.length);
    expect(Math.max(...blocks.map((b) => b.items.length))).toBeLessThanOrEqual(50);
  });

  it('moves no other row to another block when one is deleted', () => {
    const rows = ids(200, 150);
    const where = (r: typeof rows) => new Map(blocksOf(r).flatMap((b) => b.items.map((it) => [it.id, b.key] as const)));
    const before = where(rows);
    before.delete(170);
    expect(where(rows.filter((r) => r.id !== 170))).toEqual(before);
  });
});
