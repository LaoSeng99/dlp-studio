import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tr } from '../i18n';
import { flatten } from '../core/args/build';
import { createFakePlatform } from '../platform/fake';
import type { Platform } from '../platform/types';
import { createAppStore } from '.';
import { CANCELLED_TOAST } from './slices/queue';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

const ALBUM = 'https://example.com/album/mixtape';
const BLANK = { name: '', presetId: '', dir: '', dirTouched: false, urls: '' };
const ALL = { status: 'all', source: 'all', q: '' } as const;

const newPlatform = () => createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light' });

async function setup(settings: object = { pickFirst: false }, platform: Platform = newPlatform()) {
  const run = vi.spyOn(platform.runner, 'run');
  const store = createAppStore(platform);
  await store.app.getState().bootstrap();
  const toasts: string[] = [];
  store.app.subscribe((s, p) => {
    if (s.toast && s.toast !== p.toast) toasts.push(s.toast.text);
  });
  const s = () => store.app.getState();
  await s().updateSettings(settings);
  const paste = async (url: string) => {
    s().addFromText(url);
    await vi.advanceTimersByTimeAsync(0);
    return s().order[s().order.length - 1];
  };
  return { platform, s, run, paste, toasts, task: (id: string) => s().tasks[id] };
}
const asks = { status: 'awaiting-collection', collection: { title: 'CC Mixtape', count: 4 }, files: [], stage: null };

describe('a link to an album on any site (round10 P1)', () => {
  it.each([
    ['the download finds out', { pickFirst: false, prefetch: false }],
    ['picking first, the prefetch finds out', { pickFirst: true }],
    ['both run', { pickFirst: false, prefetch: true }],
  ])('stops and asks before any file: %s', async (_name, settings) => {
    const { platform, s, paste, task, toasts } = await setup(settings);
    const id = await paste(ALBUM);
    await vi.runAllTimersAsync();
    expect(task(id)).toMatchObject({ ...asks, meta: { state: 'ok', title: 'CC Mixtape' } });
    expect(s().order).toEqual([id]);
    expect(s().counters).toEqual({ running: 0, prefetching: 0, live: 0 });
    expect(await platform.db.history.count(ALL)).toBe(0);
    expect(toasts).toEqual([]);
  });

  it('a queued one asks as soon as the prefetch answers, and gives up its place', async () => {
    const { paste, task } = await setup({ pickFirst: false, prefetch: true, downloadLimit: 1 });
    await paste('https://example.com/v/slow');
    const id = await paste(ALBUM);
    await vi.advanceTimersByTimeAsync(1000);
    expect(task(id)).toMatchObject(asks);
  });

  it('a post holding several videos still downloads into its card', async () => {
    const { paste, task } = await setup();
    const id = await paste('https://example.com/multi-post');
    await vi.runAllTimersAsync();
    expect(task(id).status).toBe('done');
    expect(task(id).files).toHaveLength(4);
  });

  it('all here: downloads every entry with the preset and does not ask again', async () => {
    const { platform, s, run, paste, task } = await setup({ pickFirst: true });
    const id = await paste(ALBUM);
    await vi.runAllTimersAsync();
    s().downloadCollection(id);
    expect(task(id)).toMatchObject({ status: 'running', collection: null });
    await vi.runAllTimersAsync();
    expect(task(id)).toMatchObject({ status: 'done', meta: { title: 'CC Mixtape' } });
    expect(task(id).files).toHaveLength(4);
    // What ran is what the card shows.
    expect(run.mock.calls.filter(([x]) => x === id).map(([, args]) => args)).toEqual([flatten(task(id).segments!)]);
    expect(await platform.db.history.count(ALL)).toBe(1);
  });

  it('as a list: the card stays until the list exists, then leaves quietly', async () => {
    const { platform, s, paste, task, toasts } = await setup({ pickFirst: false, queuePresetId: 'music-compat' });
    const id = await paste(ALBUM);
    await vi.runAllTimersAsync();
    s().collectionToList(id);
    expect(s().newList).toEqual({ draft: { name: 'CC Mixtape', presetId: 'music-compat', urls: ALBUM }, replaces: id });
    s().closeNewList();
    expect(task(id)).toMatchObject(asks);

    s().collectionToList(id);
    expect(await s().createList({ ...BLANK, ...s().newList!.draft })).toBeNull();
    await vi.runAllTimersAsync();
    expect(s()).toMatchObject({ view: 'lists', newList: null, order: [], tasks: {} });
    expect(toasts).toEqual(['已创建「CC Mixtape」，正在检查 1 个频道']);
    expect(await platform.db.history.count(ALL)).toBe(0);
  });

  it('cancelling works while asking, and while the download is being stopped', async () => {
    const { s, paste, toasts } = await setup();
    const id = await paste(ALBUM);
    await vi.runAllTimersAsync();
    s().cancel(id);
    expect(s()).toMatchObject({ order: [], tasks: {} });
    expect(toasts).toEqual([tr(CANCELLED_TOAST)]);

    const again = await setup({ pickFirst: false, prefetch: false });
    const b = await again.paste(ALBUM);
    await vi.advanceTimersByTimeAsync(200);
    again.s().cancel(b);
    await vi.runAllTimersAsync();
    expect(again.s()).toMatchObject({ order: [], tasks: {} });
  });

  it('still asks after a restart, and can go on from there', async () => {
    const platform = newPlatform();
    const first = await setup({ pickFirst: false }, platform);
    await first.paste(ALBUM);
    await vi.runAllTimersAsync();
    await first.s().prepareClose();

    const { s, task, run } = await setup({ pickFirst: false }, platform);
    run.mockClear();
    await vi.runAllTimersAsync();
    const [id] = s().order;
    expect(task(id)).toMatchObject(asks);
    expect(run).not.toHaveBeenCalled();
    s().downloadCollection(id);
    await vi.runAllTimersAsync();
    expect(task(id).status).toBe('done');
  });

  it('retrying an old failure of such a link asks too, and leaves its row until something is downloaded', async () => {
    const { platform, s, task } = await setup();
    await platform.db.history.insert({
      kind: 'video', status: 'failed', url: ALBUM, urlKey: null, host: 'example.com', title: 'One of its videos', uploader: null, thumbnail: null, extractor: null, videoId: null,
      filePath: null, sizeBytes: null, presetId: 'video-best', listId: null, argsJson: '[]', jobJson: null, error: 'x', startedAt: null, finishedAt: 1,
    });
    await s().openHistory();
    await s().retryHistory(s().history![0].id);
    await vi.runAllTimersAsync();
    const [id] = s().order;
    expect(task(id)).toMatchObject({ ...asks, meta: { title: 'CC Mixtape' } });
    expect(await platform.db.history.count(ALL)).toBe(1);
    s().downloadCollection(id);
    await vi.runAllTimersAsync();
    expect((await platform.db.history.page(ALL, null, 10)).map((h) => h.status)).toEqual(['done']);
  });

  it('several albums at once each ask', async () => {
    const { s, task } = await setup();
    s().addFromText(`${ALBUM}\nhttps://example.com/album/b\nhttps://example.com/album/c`);
    await vi.runAllTimersAsync();
    expect(s().order.map((id) => task(id).status)).toEqual(Array(3).fill('awaiting-collection'));
  });
});
