import initSqlJs from 'sql.js';
import { beforeEach, expect, it } from 'vitest';
import type { HistoryFilter } from '../../shared/history';
import { type HistoryRepo, historyRepo, type NewHistoryRow } from '../sql/repos/history';
import { presetsRepo } from '../sql/repos/presets';
import { openSqlJsDb } from './db';

const ALL: HistoryFilter = { status: 'all', source: 'all', q: '' };
const row = (title: string | null, finishedAt: number, o: Partial<NewHistoryRow> = {}): NewHistoryRow => ({
  kind: 'video', status: 'done', url: `https://example.com/${finishedAt}`, urlKey: null, host: null, title, uploader: 'Open Movie', thumbnail: null, extractor: null,
  videoId: null, filePath: null, sizeBytes: 5, presetId: 'video-best', listId: null, argsJson: '[]', jobJson: null, error: null, startedAt: null, finishedAt, ...o,
});

let repo: HistoryRepo;
beforeEach(async () => {
  repo = historyRepo(await openSqlJsDb(await initSqlJs()));
});
const titles = async (f: Partial<HistoryFilter>) => (await repo.page({ ...ALL, ...f }, null, 50)).map((r) => r.title);

it('pages newest first; rows of one moment are neither lost nor repeated', async () => {
  for (const [t, at] of [['a', 1], ['b', 2], ['c', 2], ['d', 2], ['e', 3]] as const) await repo.insert(row(t, at));
  const seen: (string | null)[] = [];
  let last = null;
  for (;;) {
    const p = await repo.page(ALL, last, 2);
    if (p.length === 0) break;
    seen.push(...p.map((r) => r.title));
    last = p[p.length - 1];
  }
  expect(seen).toEqual(['e', 'd', 'c', 'b', 'a']);
  expect(Object.keys((await repo.page(ALL, null, 1))[0])).not.toContain('argsJson');
});

it('filters by result and source, and counts the same rows', async () => {
  await repo.insert(row('ok', 1));
  await repo.insert(row('bad', 2, { status: 'failed' }));
  await repo.insert(row('cut', 3, { status: 'interrupted', listId: 'l' }));
  expect(await titles({ status: 'ok' })).toEqual(['ok']);
  expect(await titles({ status: 'err' })).toEqual(['cut', 'bad']);
  expect(await titles({ status: 'err', source: 'manual' })).toEqual(['bad']);
  expect(await repo.count({ ...ALL, source: 'list' })).toBe(1);
  expect(await repo.count(ALL)).toBe(3);
});

it('searches title and uploader, the link only without a title; % and _ are plain text', async () => {
  await repo.insert(row('100% Real_Clip', 1));
  await repo.insert(row('1000 RealXClip', 2, { uploader: null }));
  await repo.insert(row(null, 3, { url: 'https://example.com/members', uploader: null }));
  expect(await titles({ q: '100%' })).toEqual(['100% Real_Clip']);
  expect(await titles({ q: 'real_clip' })).toEqual(['100% Real_Clip']);
  expect(await titles({ q: ' open movie ' })).toEqual(['100% Real_Clip']);
  expect(await titles({ q: 'members' })).toEqual([null]);
  expect(await titles({ q: 'example.com' })).toEqual([null]);
  expect(await titles({ q: "x' OR 1=1 --\\" })).toEqual([]);
});

it('a retry replaces its failure and keeps the job', async () => {
  const id = await repo.insert(row('a', 1, { status: 'failed', jobJson: '{"x":1}' }));
  expect(await repo.jobOf(id)).toBe('{"x":1}');
  const next = await repo.insert(row('a', 2), id);
  expect((await repo.page(ALL, null, 9)).map((r) => [r.id, r.status])).toEqual([[next, 'done']]);
  expect(await repo.jobOf(id)).toBeNull();
  await repo.remove(next);
  expect(await repo.count(ALL)).toBe(0);
});

it('presets: upsert keeps the creation time', async () => {
  const p = presetsRepo(await openSqlJsDb(await initSqlJs()));
  await p.upsert({ id: 'b', name: 'B', base: 'video-best', optsJson: '{}', createdAt: 2 });
  await p.upsert({ id: 'a', name: 'A', base: 'video-best', optsJson: '{}', createdAt: 1 });
  await p.upsert({ id: 'b', name: 'B2', base: 'music-best', optsJson: '{"x":1}', createdAt: 9 });
  expect(await p.list()).toEqual([
    { id: 'a', name: 'A', base: 'video-best', optsJson: '{}', createdAt: 1 },
    { id: 'b', name: 'B2', base: 'music-best', optsJson: '{"x":1}', createdAt: 2 },
  ]);
  await p.remove('a');
  expect(await p.list()).toHaveLength(1);
});