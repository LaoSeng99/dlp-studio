import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunEvent } from '../../shared/events';
import { type NewHistoryRow, historyRepo } from '../sql/repos/history';
import { type ListItemRow, type ListRow, listsRepo } from '../sql/repos/lists';
import { createFakeArchive } from './archive';
import { openSqlJsDb } from './db';
import { createFakeFiles } from './files';
import { createFakeRunner } from './runner';

const open = async () => openSqlJsDb(await initSqlJs());
const list = (o: Partial<ListRow> = {}): ListRow => ({
  id: 'l-1', name: '动画短片', presetId: 'video-best', outputDir: 'D:\\V', createdAt: 1, redownloadNext: false, lastSyncedAt: null, ...o,
});
const item = (id: string, o: Partial<ListItemRow> = {}): ListItemRow => ({
  id, listId: 'l-1', url: `https://example.com/@${id}`, position: 0, name: null, avatar: null, banner: null, total: null, recorded: null, fresh: null, lastSyncedAt: null, ...o,
});

describe('lists repo', () => {
  it('reads back what was created and patched, in order', async () => {
    const repo = listsRepo(await open());
    await repo.create(list(), [item('b', { position: 1 }), item('a')]);
    await repo.update('l-1', { redownloadNext: true, name: '新名字', lastSyncedAt: undefined });
    await repo.updateItem('a', { total: 5, recorded: 3, fresh: 1, banner: 'b.jpg', avatar: 'a.jpg' });
    await repo.updateItem('a', {});
    expect(await repo.load()).toEqual({
      lists: [list({ redownloadNext: true, name: '新名字' })],
      items: [item('a', { total: 5, recorded: 3, fresh: 1, banner: 'b.jpg', avatar: 'a.jpg' }), item('b', { position: 1 })],
    });
  });

  it('a create that fails half way leaves no list', async () => {
    const repo = listsRepo(await open());
    await expect(repo.create(list(), [item('a'), item('b', { url: item('a').url })])).rejects.toMatch(/UNIQUE/);
    expect(await repo.load()).toEqual({ lists: [], items: [] });
  });

  it('removing a list takes its items; a taken name is refused', async () => {
    const repo = listsRepo(await open());
    await repo.create(list(), [item('a')]);
    await expect(repo.create(list({ id: 'l-2' }), [])).rejects.toMatch(/UNIQUE/);
    await repo.addItem(item('b', { position: 1 }));
    await repo.removeItem('a');
    expect((await repo.load()).items.map((i) => i.id)).toEqual(['b']);
    await repo.remove('l-1');
    expect(await repo.load()).toEqual({ lists: [], items: [] });
  });
});

it("insertFromList replaces that video's earlier failure in the same list only", async () => {
  const db = await open();
  const repo = historyRepo(db);
  const row: NewHistoryRow = {
    kind: 'video', status: 'failed', url: 'https://example.com/watch?v=1', urlKey: null, host: null, title: null, uploader: null, thumbnail: null, extractor: null,
    videoId: null, filePath: null, sizeBytes: null, presetId: 'video-best', listId: 'l-1', argsJson: '[]', jobJson: null, error: 'x', startedAt: null, finishedAt: 1,
  };
  await repo.insertFromList(row);
  await repo.insertFromList({ ...row, listId: 'l-2' });
  await repo.insertFromList({ ...row, status: 'done', finishedAt: 2 });
  await repo.insertFromList({ ...row, url: 'https://example.com/watch?v=2' });
  expect(await db.select('SELECT status, list_id FROM history ORDER BY id')).toEqual([
    { status: 'failed', list_id: 'l-2' },
    { status: 'done', list_id: 'l-1' },
    { status: 'failed', list_id: 'l-1' },
  ]);
});

it('insertFromList tells failures apart by id when they share the link of their channel', async () => {
  const db = await open();
  const repo = historyRepo(db);
  const failed: NewHistoryRow = {
    kind: 'video', status: 'failed', url: 'https://example.com/feed.xml', urlKey: null, host: null, title: null, uploader: null, thumbnail: null, extractor: null,
    videoId: 'a', filePath: null, sizeBytes: null, presetId: 'video-best', listId: 'l-1', argsJson: '[]', jobJson: null, error: 'x', startedAt: null, finishedAt: 1,
  };
  await repo.insertFromList(failed);
  await repo.insertFromList({ ...failed, videoId: 'b' });
  await repo.insertFromList({ ...failed, status: 'done', url: 'https://example.com/a.mp4', extractor: 'generic' });
  expect(await db.select('SELECT status, video_id FROM history ORDER BY id')).toEqual([
    { status: 'failed', video_id: 'b' },
    { status: 'done', video_id: 'a' },
  ]);
});

describe('fake channel', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const ISO = ['--ignore-config', '--encoding', 'utf-8'];

  async function runOne(r: ReturnType<typeof createFakeRunner>, args: string[]) {
    const events: RunEvent[] = [];
    await r.run('x', [...ISO, ...args], (e) => events.push(e));
    await vi.runAllTimersAsync();
    return { text: events.flatMap((e) => (e.type === 'line' ? [e.text] : [])), exit: events[events.length - 1] };
  }
  const sync = (url: string, archived = true) =>
    ['-P', 'D:\\V', '-o', '%(uploader)s/%(title)s [%(id)s].%(ext)s', '--match-filters', 'x', '-i', ...(archived ? ['--download-archive', 'C:\\a\\l-1.txt'] : []), '--merge-output-format', 'mkv', url];

  it('lists, then syncs once, then has nothing left; the archive is what yt-dlp would write', async () => {
    const archive = createFakeArchive();
    const r = createFakeRunner(undefined, createFakeFiles(), archive);
    const flat = await runOne(r, ['-J', '--flat-playlist', 'https://example.com/@cc']);
    expect(JSON.parse(flat.text[0]).entries).toHaveLength(4);
    const first = await runOne(r, sync('https://example.com/@cc'));
    expect(first.text.filter((l) => l.startsWith('DLPFILE|'))).toHaveLength(4);
    expect(first.text).toContain('DLPFILE|D:\\V\\cc\\Sintel [cc-1].mkv');
    expect(await archive.read('l-1')).toEqual(['fakesite cc-1', 'fakesite cc-2', 'fakesite cc-3', 'fakesite cc-4']);
    const again = await runOne(r, sync('https://example.com/@cc'));
    expect(again.text.filter((l) => l.includes('already been recorded'))).toHaveLength(4);
    const redo = await runOne(r, sync('https://example.com/@cc', false));
    expect(redo.text.filter((l) => l.endsWith('has already been downloaded'))).toHaveLength(4);
  });

  it('one-fails exits 1 with the rest done; removed prints null', async () => {
    const r = createFakeRunner();
    const s = await runOne(r, sync('https://example.com/@one-fails'));
    expect(s.text.filter((l) => l.startsWith('DLPFILE|'))).toHaveLength(3);
    expect(s.exit).toMatchObject({ code: 1 });
    const gone = await runOne(r, ['-J', '--flat-playlist', 'https://example.com/@removed']);
    expect(gone.text).toContain('null');
    expect(gone.exit).toMatchObject({ code: 1 });
  });
});
