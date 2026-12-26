import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tr } from '../i18n';
import { says } from '../i18n/says';
import { flatten } from '../core/args/build';
import { createFakePlatform, type FakePlatform } from '../platform/fake';
import type { NewHistoryRow } from '../platform/sql/repos';
import { createAppStore } from '.';
import { CHANNEL_ONLY_TOAST, HISTORY_PAGE, RETRIED_TOAST } from './slices/history';
import { DUPLICATE_TOAST } from './slices/queue';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());
const settle = () => vi.advanceTimersByTimeAsync(0);
const all = () => vi.runAllTimersAsync();

async function setup(platform: FakePlatform = createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light' })) {
  const run = vi.spyOn(platform.runner, 'run');
  const store = createAppStore(platform);
  await store.app.getState().bootstrap();
  await settle();
  const toasts: string[] = [];
  store.app.subscribe((s, p) => {
    if (s.toast && s.toast !== p.toast) toasts.push(s.toast.text);
  });
  const s = () => store.app.getState();
  const tasks = () => s().order.map((id) => s().tasks[id]);
  const open = async () => {
    s().setView('history');
    await s().openHistory();
    return s().history!;
  };
  const makeList = async (urls: string[]) => {
    await s().createList({ name: 'CC', presetId: 'video-best', dir: '', dirTouched: false, urls: urls.join('\n') });
    await all();
    const id = s().currentListId!;
    return { id, ch: s().channelIds[id] };
  };
  /** The args of the last download started for a task on the queue page. */
  const lastArgs = () => run.mock.calls.filter(([id]) => /^t\d+$/.test(id)).pop()![1];
  return { platform, s, run, toasts, tasks, open, makeList, lastArgs };
}

const row = (o: Partial<NewHistoryRow>): NewHistoryRow => ({
  kind: 'video', status: 'done', url: 'https://example.com/v/ok', urlKey: null, host: null, title: 'T', uploader: null, thumbnail: null, extractor: null,
  videoId: null, filePath: null, sizeBytes: null, presetId: 'video-best', listId: null, argsJson: '[]', jobJson: null, error: null, startedAt: null, finishedAt: 1, ...o,
});

describe('reading', () => {
  it('pages, filters, and follows new rows while open', async () => {
    const { s, open, platform } = await setup();
    for (let i = 1; i <= HISTORY_PAGE + 5; i++) await platform.db.history.insert(row({ title: `v${i}`, finishedAt: i, status: i % 2 ? 'done' : 'failed' }));
    expect(await open()).toHaveLength(HISTORY_PAGE);
    expect(s().historyCounts).toEqual({ all: 105, matched: 105 });
    expect(s().historyMore).toBe(true);
    await Promise.all([s().loadMoreHistory(), s().loadMoreHistory()]);
    expect(s().history).toHaveLength(105);
    expect(s().historyMore).toBe(false);
    await s().setHistoryFilter({ status: 'err' });
    expect(s().historyCounts).toEqual({ all: 105, matched: 52 });

    await s().setHistoryFilter({ status: 'all' });
    s().addFromText('https://example.com/v/ok');
    await all();
    expect(s().history![0]).toMatchObject({ title: 'Sample Clip', status: 'done' });
  });

  it('typing fast shows the last search, whichever read answers first', async () => {
    const { s, open, platform } = await setup();
    await platform.db.history.insert(row({ title: 'alpha' }));
    await platform.db.history.insert(row({ title: 'beta' }));
    await open();
    const page = platform.db.history.page;
    let release = () => {};
    vi.spyOn(platform.db.history, 'page').mockImplementationOnce(async (...a) => {
      await new Promise<void>((r) => (release = r));
      return page(...a);
    });
    const slow = s().setHistoryFilter({ q: 'al' });
    await s().setHistoryFilter({ q: 'beta' });
    release();
    await slow;
    expect(s().history!.map((h) => h.title)).toEqual(['beta']);
  });
});

it('a link that lists nothing is a failure, not a download without a file', async () => {
  const { s, open, tasks } = await setup();
  s().addFromText('https://example.com/empty-feed');
  await all();
  expect(tasks()[0]).toMatchObject({ status: 'failed', error: { code: 'empty' } });
  expect((await open())[0]).toMatchObject({ status: 'failed', filePath: null, error: says('这个链接里没有找到可以下载的视频') });
});

describe('retrying a pasted link', () => {
  it('brings back the pick and the args; success takes the place of the failure', async () => {
    const { s, open, tasks, toasts, lastArgs, platform } = await setup();
    s().addFromText('https://example.com/v/removed');
    await all();
    const before = lastArgs();
    const [failed] = await open();
    expect(failed).toMatchObject({ status: 'failed' });
    s().clearFinished();
    // The same source works the second time.
    const real = platform.runner.run;
    platform.runner.run = (id, args, on, tool) => real(id, args.map((a) => a.replace('/removed', '/ok')), on, tool);
    await s().updateSettings({ queuePresetId: 'music-best', videoDir: 'E:\\new' });
    await s().retryHistory(failed.id);
    expect(toasts).toContain(tr(RETRIED_TOAST));
    await settle();
    expect(tasks()).toHaveLength(1);
    expect(flatten(tasks()[0].segments!)).toEqual(before);
    await all();
    expect(tasks()[0].status).toBe('done');
    expect(s().history).toHaveLength(1);
    expect(s().history![0]).toMatchObject({ status: 'done', kind: 'video' });
    expect(await platform.db.history.jobOf(s().history![0].id)).toBeNull();
  });

  it('failing again leaves one row; so does the retry button on the card', async () => {
    const { s, open, tasks } = await setup();
    s().addFromText('https://example.com/v/removed');
    await all();
    const [first] = await open();
    s().retryTask(tasks()[0].id);
    await all();
    expect(s().history).toHaveLength(1);
    expect(s().history![0].id).not.toBe(first.id);
    // The failed card is still there, so history runs that one again.
    await s().retryHistory(s().history![0].id);
    expect(tasks()).toHaveLength(1);
    expect(tasks()[0].status).not.toBe('failed');
    await all();
    expect(s().history).toHaveLength(1);
  });

  it('a cancelled retry keeps the old row; one already in the queue is refused', async () => {
    const { s, open, tasks, toasts, platform } = await setup();
    await platform.db.history.insert(row({ status: 'failed', url: 'https://example.com/v/slow', presetId: 'gone', kind: 'music', title: 'Song' }));
    const [h] = await open();
    await s().retryHistory(h.id);
    await settle();
    expect(tasks()[0]).toMatchObject({ kind: 'music', presetId: 'music-compat', meta: { title: 'Song' } });
    await s().retryHistory(h.id);
    expect(toasts).toContain(tr(DUPLICATE_TOAST));
    s().cancel(tasks()[0].id);
    await all();
    await s().openHistory();
    expect(s().history!.map((x) => x.id)).toEqual([h.id]);
  });

  it('a retry picked up after a restart still replaces the row', async () => {
    const a = await setup();
    await a.platform.db.history.insert(row({ status: 'failed', url: 'https://example.com/v/slow' }));
    const [h] = await a.open();
    await a.s().retryHistory(h.id);
    await vi.advanceTimersByTimeAsync(2000);
    await a.s().confirmExit();
    const b = await setup(a.platform);
    await all();
    expect(b.tasks()[0].status).toBe('done');
    expect((await b.open()).map((x) => x.status)).toEqual(['done']);
  });
});

describe('sizes and leftovers', () => {
  it('shows what is on disk, for a pasted link and for a list', async () => {
    const { s, open, makeList, platform } = await setup();
    platform.files.size = async (p) => (p.endsWith('.mp4') ? 111 : p.includes('Sintel') ? 222 : null);
    s().addFromText('https://example.com/v/ok');
    await all();
    const { ch } = await makeList(['https://example.com/@ok']);
    s().syncChannels(ch);
    await all();
    const rows = await open();
    expect(rows.find((h) => h.listId === null)).toMatchObject({ status: 'done', sizeBytes: 111 });
    expect(rows.find((h) => h.title === 'Sintel')?.sizeBytes).toBe(222);
    // Unreadable: the site's figure stays.
    expect(rows.find((h) => h.title === 'Big Buck Bunny')?.sizeBytes).toBeGreaterThan(1000);
  });

  it('deleting a failed row clears its temp folder, unless a card still needs it', async () => {
    const { s, open, platform, toasts } = await setup();
    s().addFromText('https://example.com/v/removed');
    await all();
    const [h] = await open();
    const [dir] = platform.files.temps;
    await s().removeHistory(h.id, 'record');
    expect(toasts[toasts.length - 1]).toBe('已删除记录');
    expect([...platform.files.temps]).toEqual([dir]);

    s().retryTask(s().order[0]);
    await all();
    s().clearFinished();
    await s().removeHistory(s().history![0].id, 'record');
    expect(toasts[toasts.length - 1]).toBe('已删除记录和没下完的文件');
    expect(platform.files.temps.size).toBe(0);
  });

  it('retries every failed card at once, except refused links', async () => {
    const { s, tasks } = await setup();
    s().addFromText(['removed', 'offline', 'denied', 'ok'].map((x) => `https://example.com/v/${x}`).join('\n'));
    await all();
    expect(tasks().map((t) => t.status)).toEqual(['failed', 'failed', 'failed', 'done']);
    s().retryAllFailed();
    expect(tasks().map((t) => t.status === 'failed' || t.status === 'done')).toEqual([false, false, true, true]);
    await all();
    expect(tasks()[0].status).toBe('failed');
  });
});

describe('retrying a video of a list', () => {
  it('downloads that one into the list folder, then records it, so the next sync skips it', async () => {
    const { s, open, makeList, tasks, lastArgs, platform, toasts } = await setup();
    const { id, ch } = await makeList(['https://example.com/@one-fails']);
    s().syncChannels(ch);
    await all();
    const failed = (await open()).find((h) => h.status === 'failed')!;
    expect(failed.listId).toBe(id);
    const before = platform.archive.lines.get(id)!.length;
    const real = platform.runner.run;
    platform.runner.run = (pid, args, on, tool) => real(pid, args.map((a) => (a === failed.url ? 'https://fakesite.example/v/ok' : a)), on, tool);
    await s().retryHistory(failed.id);
    await settle();
    const args = lastArgs();
    expect(args).toContain('%(uploader)s/%(title).200s [%(id)s].%(ext)s');
    expect(args).toContain('C:\\Users\\fake\\Videos\\CC');
    expect(args).not.toContain('--download-archive');
    await all();
    expect(tasks()[0].status).toBe('done');
    expect(platform.archive.lines.get(id)).toHaveLength(before + 1);
    expect(s().history!.filter((h) => h.status === 'failed')).toEqual([]);
    expect(s().history![0]).toMatchObject({ listId: id, status: 'done' });
    expect(toasts).toContain(tr(RETRIED_TOAST));
  });

  it('is refused while the list syncs, and when the row only has the channel link', async () => {
    const { s, open, makeList, toasts, platform } = await setup();
    const { id, ch } = await makeList(['https://example.com/@slow']);
    await platform.db.history.insert(row({ status: 'failed', listId: id, url: 'https://example.com/@slow', videoId: null, title: null, finishedAt: 1 }));
    await platform.db.history.insert(row({ status: 'failed', listId: id, url: 'https://example.com/v/a', videoId: 'a', finishedAt: 2 }));
    const [video, channel] = await open();
    await s().retryHistory(channel.id);
    expect(toasts.pop()).toBe(tr(CHANNEL_ONLY_TOAST));
    s().syncChannels(ch);
    await settle();
    await s().retryHistory(video.id);
    expect(toasts.pop()).toContain('正在同步');
    expect(s().order).toEqual([]);
  });

  it('a deleted list leaves a plain download', async () => {
    const { s, open, tasks, lastArgs, platform } = await setup();
    await platform.db.history.insert(row({ status: 'failed', listId: 'l-gone', videoId: 'a' }));
    const [h] = await open();
    await s().retryHistory(h.id);
    await settle();
    expect(lastArgs()).toContain('C:\\Users\\fake\\Videos');
    await all();
    expect(tasks()[0].status).toBe('done');
    expect(platform.archive.lines.has('l-gone')).toBe(false);
    expect(s().history![0].listId).toBeNull();
  });
});

describe('deleting', () => {
  const FILE = 'C:\\v\\a.mp4';
  async function withListVideo() {
    const x = await setup();
    const { id, ch } = await x.makeList(['https://example.com/@slow']);
    x.platform.archive.lines.set(id, ['fakesite a', 'fakesite b']);
    x.platform.files.facts.set(FILE, { formatName: 'mov,mp4', durationSec: 1 });
    await x.platform.db.history.insert(row({ listId: id, extractor: 'FakeSite', videoId: 'a', filePath: FILE }));
    const [h] = await x.open();
    return { ...x, id, ch, h };
  }

  it('the record alone leaves the file and the archive', async () => {
    const { s, h, id, platform, toasts } = await withListVideo();
    await s().removeHistory(h.id, 'record');
    expect(s().history).toEqual([]);
    expect(s().historyCounts).toEqual({ all: 0, matched: 0 });
    expect(platform.shell.calls).toEqual([]);
    expect(platform.archive.lines.get(id)).toHaveLength(2);
    expect(toasts.pop()).toBe('已删除记录，文件和 archive 都没动');
  });

  it('record and file; a file already gone does not stop it', async () => {
    const { s, h, id, platform, toasts, open } = await withListVideo();
    await s().removeHistory(h.id, 'file');
    expect(platform.files.facts.has(FILE)).toBe(false);
    expect(platform.archive.lines.get(id)).toHaveLength(2);
    expect(toasts.pop()).toBe('已删除记录，文件已移到回收站');
    await platform.db.history.insert(row({ filePath: FILE }));
    await s().removeHistory((await open())[0].id, 'file');
    expect(s().history).toEqual([]);
    expect(toasts.pop()).toBe('已删除记录，文件之前就不在了');
  });

  it('a file in use keeps the row and the archive', async () => {
    const { s, h, id, platform, toasts, open } = await withListVideo();
    platform.shell.inUse.add(FILE);
    await s().removeHistory(h.id, 'resync');
    expect(toasts.pop()).toContain('可能正被别的程序使用');
    expect(platform.archive.lines.get(id)).toHaveLength(2);
    expect(await open()).toHaveLength(1);
  });

  it('to download again: file, archive line and row all go; refused while the list syncs', async () => {
    const { s, h, id, ch, platform, toasts } = await withListVideo();
    s().syncChannels(ch);
    await settle();
    await s().removeHistory(h.id, 'resync');
    expect(toasts.pop()).toContain('正在同步');
    expect(platform.files.facts.has(FILE)).toBe(true);
    s().stopChannel(ch[0]);
    await settle();
    await s().removeHistory(h.id, 'resync');
    expect(platform.archive.lines.get(id)).toEqual(['fakesite b']);
    expect(platform.files.facts.has(FILE)).toBe(false);
    expect(s().history).toEqual([]);
    expect(toasts.pop()).toBe('已删除，下次同步「CC」会重新下载它');
  });

  it('a sync that starts while Windows asks about the file keeps the row', async () => {
    const { s, h, id, ch, platform, toasts, open } = await withListVideo();
    const trash = platform.shell.trash;
    platform.shell.trash = async (p) => {
      s().syncChannels(ch);
      return trash(p);
    };
    await s().removeHistory(h.id, 'resync');
    expect(toasts.pop()).toContain('开始同步了');
    expect(platform.archive.lines.get(id)).toContain('fakesite a');
    expect(await open()).toHaveLength(1);
  });
});

describe('many at once', () => {
  async function seeded(n = 6) {
    const x = await setup();
    for (let i = 1; i <= n; i++) {
      const failed = i % 3 === 0;
      const filePath = failed ? null : `C:\\v\\${i}.mp4`;
      if (filePath) x.platform.files.facts.set(filePath, { formatName: 'mov,mp4', durationSec: 1 });
      await x.platform.db.history.insert(row({ title: `v${i}`, url: `https://example.com/v/${i}`, status: failed ? 'failed' : 'done', filePath, finishedAt: i }));
    }
    const rows = await x.open();
    const id = (title: string) => rows.find((h) => h.title === title)!.id;
    const titles = () => x.s().history!.map((h) => h.title);
    const picked = () => x.s().history!.filter((h) => x.s().historyPicked.has(h.id)).map((h) => h.title);
    return { ...x, id, titles, picked };
  }

  it('ticking: one, a range from the last one, and off again', async () => {
    const { s, id, picked } = await seeded();
    s().pickHistory(id('v5'));
    s().pickHistory(id('v2'), true);
    expect(picked()).toEqual(['v5', 'v4', 'v3', 'v2']);
    s().pickHistory(id('v4'));
    expect(picked()).toEqual(['v5', 'v3', 'v2']);
    s().pickHistory(id('v6'), true);
    expect(picked()).toEqual(['v6', 'v5', 'v4', 'v3', 'v2']);
    s().clearHistoryPicks();
    // Nothing to range from any more: it is a plain tick.
    s().pickHistory(id('v1'), true);
    expect(picked()).toEqual(['v1']);
    await s().openHistory();
    expect(picked()).toEqual([]);
  });

  it('all of a filter reaches rows not loaded yet; only they go, and files stay', async () => {
    const { s, platform, toasts } = await seeded(HISTORY_PAGE * 3 + 30);
    await s().setHistoryFilter({ status: 'ok' });
    s().pickHistory(s().history![0].id);
    await s().pickAllHistory();
    expect(s().historyPicked.size).toBe(220);
    await s().removePicked('record');
    expect(s().historyCounts).toEqual({ all: 110, matched: 0 });
    expect(s().historyPicked.size).toBe(0);
    expect(platform.shell.calls).toEqual([]);
    expect(toasts.pop()).toBe('已删除 220 条记录，下载好的文件没有动');
  });

  it('with files: one in use keeps its row, ticked; the rest go', async () => {
    const { s, id, platform, toasts, titles, picked } = await seeded();
    platform.shell.inUse.add('C:\\v\\4.mp4');
    s().pickHistory(id('v5'));
    s().pickHistory(id('v2'), true);
    await s().removePicked('file');
    expect(titles()).toEqual(['v6', 'v4', 'v1']);
    expect(picked()).toEqual(['v4']);
    expect([...platform.files.facts.keys()]).toEqual(['C:\\v\\1.mp4', 'C:\\v\\4.mp4']);
    expect(toasts.pop()).toBe('已删除 3 条记录，2 个文件移到了回收站。还有 1 条没删：文件没有删除，可能正被别的程序使用');
  });

  it('stopping finishes the file in hand and keeps the rest ticked', async () => {
    const { s, platform, toasts, titles, picked } = await seeded();
    const trash = platform.shell.trash;
    const seen: unknown[] = [];
    platform.shell.trash = async (p) => {
      seen.push(s().historyRemoving);
      if (seen.length === 2) s().stopRemoving();
      // Neither ticks nor single deletes get in between.
      s().pickHistory(s().history![0].id);
      await s().removeHistory(s().history![0].id, 'record');
      return trash(p);
    };
    s().pickHistory(s().history![0].id);
    await s().pickAllHistory();
    await s().removePicked('file');
    expect(seen).toEqual([{ done: 2, total: 6 }, { done: 3, total: 6 }]);
    expect(titles()).toEqual(['v2', 'v1']);
    expect(picked()).toEqual(['v2', 'v1']);
    expect(s().historyRemoving).toBeNull();
    expect(toasts.pop()).toBe('已删除 4 条记录，2 个文件移到了回收站。已停止，还有 2 条没删');
  });

  it('the cleanup menu: failed, older than 30 days, all, whatever the filter', async () => {
    const { s, platform, titles, toasts } = await seeded();
    await platform.db.history.insert(row({ title: 'today', finishedAt: Date.now() }));
    await platform.db.history.insert(row({ title: 'failed today', status: 'failed', finishedAt: Date.now() }));
    await s().setHistoryFilter({ q: 'nothing like it' });
    expect(await s().countCleanup()).toEqual({ failed: 3, old: 6, all: 8 });
    await s().cleanHistory('failed');
    await s().setHistoryFilter({ q: '' });
    expect(titles()).toEqual(['today', 'v5', 'v4', 'v2', 'v1']);
    await s().cleanHistory('old');
    expect(titles()).toEqual(['today']);
    await s().cleanHistory('all');
    expect(s().historyCounts).toEqual({ all: 0, matched: 0 });
    expect(platform.shell.calls).toEqual([]);
    expect(toasts).toEqual(['已删除 3 条记录，下载好的文件没有动', '已删除 4 条记录，下载好的文件没有动', '已删除 1 条记录，下载好的文件没有动']);
  });

  it('a failed download takes its .part along', async () => {
    const { s, open, platform } = await setup();
    s().addFromText('https://example.com/v/removed');
    await all();
    s().clearFinished();
    await open();
    expect(platform.files.temps.size).toBe(1);
    await s().cleanHistory('failed');
    expect(platform.files.temps.size).toBe(0);
  });
});
