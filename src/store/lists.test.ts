import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tr } from '../i18n';
import { says } from '../i18n/says';
import { flatten } from '../core/args/build';
import { createFakePlatform } from '../platform/fake';
import { createAppStore } from '.';
import { presetFor } from './slices/presets';
import { CHANNEL_DUPLICATE_TOAST, CHANNEL_STOPPED_TOAST, LIST_DELETED_TOAST, previewListCommands } from './slices/lists';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

const settle = () => vi.advanceTimersByTimeAsync(0);

async function setup(platform = createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light' })) {
  const run = vi.spyOn(platform.runner, 'run');
  const store = createAppStore(platform);
  await store.app.getState().bootstrap();
  await settle();
  const toasts: string[] = [];
  store.app.subscribe((s, p) => {
    if (s.toast && s.toast !== p.toast) toasts.push(s.toast.text);
  });
  const s = () => store.app.getState();
  const make = async (urls: string[], name = 'CC') => {
    expect(await s().createList({ name, presetId: 'video-best', dir: '', dirTouched: false, urls: urls.join('\n') })).toBeNull();
    const id = s().currentListId!;
    return { id, ch: s().channelIds[id] };
  };
  const history = vi.spyOn(platform.db.history, 'insertFromList');
  const argsOf = (pid: string) => run.mock.calls.filter(([x]) => x === pid).map(([, a]) => a);
  return { platform, store, s, run, toasts, make, history, argsOf };
}
const all = () => vi.runAllTimersAsync();

describe('creating', () => {
  it('saves the list, checks each channel and shows what it found', async () => {
    const { s, make, platform, run } = await setup();
    const { id, ch } = await make(['https://example.com/@cc', 'https://example.com/@empty']);
    expect(s().lists[id]).toMatchObject({ name: 'CC', outputDir: 'C:\\Users\\fake\\Videos\\CC' });
    expect(s().runs[ch[0]].phase).toBe('list');
    await all();
    expect(s().channels[ch[0]]).toMatchObject({ name: 'cc', total: 4, recorded: 0, fresh: 4 });
    expect(s().channels[ch[1]]).toMatchObject({ total: 0, fresh: 0 });
    expect(s().runs[ch[0]].phase).toBe('checked');
    expect(run.mock.calls.every(([x]) => x.endsWith(':check'))).toBe(true);
    const saved = await platform.db.lists.load();
    expect(saved.items.map((i) => [i.name, i.total])).toEqual([['cc', 4], ['empty', 0]]);
  });

  it('refuses a taken name; music presets go under the music folder', async () => {
    const { s, make } = await setup();
    await make([]);
    expect(tr((await s().createList({ name: 'CC ', presetId: 'video-best', dir: '', dirTouched: false, urls: '' }))!)).toContain('已经有叫');
    expect(await s().createList({ name: '歌', presetId: 'music-compat', dir: '', dirTouched: false, urls: '' })).toBeNull();
    expect(s().lists[s().currentListId!].outputDir).toBe('C:\\Users\\fake\\Music\\歌');
  });

  it('a removed channel fails alone', async () => {
    const { s, make } = await setup();
    const { ch } = await make(['https://example.com/@removed', 'https://example.com/@cc']);
    await all();
    expect(s().runs[ch[0]]).toMatchObject({ phase: 'error', error: says('频道不存在或已被删除，其他频道不受影响') });
    expect(s().runs[ch[1]].phase).toBe('checked');
  });
});

describe('syncing', () => {
  it('downloads what is new, once; writes history, archive, counts and one notification', async () => {
    const { s, make, platform, history, argsOf, run } = await setup();
    const { id, ch } = await make(['https://example.com/@cc']);
    await all();
    const notify = vi.spyOn(platform.notify, 'notify');
    s().syncChannels(ch);
    await all();
    expect(s().runs[ch[0]]).toMatchObject({ phase: 'done', i: 4, n: 4, result: { added: 4, skipped: 0, failed: 0 } });
    expect(s().channels[ch[0]]).toMatchObject({ recorded: 4, fresh: 0 });
    expect(s().channels[ch[0]].lastSyncedAt).not.toBeNull();
    expect(s().lists[id].lastSyncedAt).not.toBeNull();
    expect(history.mock.calls.map(([r]) => [r.status, r.listId, r.title, r.url])).toContainEqual(['done', id, 'Sintel', 'https://example.com/watch?v=cc-1']);
    expect(history).toHaveBeenCalledTimes(4);
    expect(notify.mock.calls).toEqual([['列表同步完成', 'CC：新增 4 个']]);
    expect(platform.files.temps.size).toBe(0);

    const shown = previewListCommands(s().lists[id], presetFor(s(), 'video-best'), s().channels[ch[0]], s().paths!);
    expect(argsOf(`ch:${ch[0]}:sync`)[0]).toEqual(flatten(shown.sync));
    expect(argsOf(`ch:${ch[0]}:check`)[0]).toEqual(flatten(shown.check));

    run.mockClear();
    s().syncChannels(ch);
    await all();
    expect(run.mock.calls.map(([x]) => x)).toEqual([`ch:${ch[0]}:check`]);
    expect(s().runs[ch[0]]).toMatchObject({ phase: 'done', result: { added: 0 } });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('a failed video is counted, recorded with its link, and tried again next time without piling up', async () => {
    const { s, make, platform, history } = await setup();
    const { ch } = await make(['https://example.com/@one-fails']);
    await all();
    s().syncChannels(ch);
    await all();
    expect(s().runs[ch[0]]).toMatchObject({ phase: 'done', result: { added: 3, failed: 1 } });
    expect(s().channels[ch[0]].fresh).toBe(1);
    expect(history.mock.calls.map(([r]) => r).find((r) => r.status === 'failed')).toMatchObject({
      url: 'https://example.com/watch?v=one-fails-3', title: 'Elephants Dream', videoId: 'one-fails-3', error: says('视频已不可用'),
    });
    // Kept so the next sync resumes.
    expect(platform.files.temps.size).toBe(1);
    s().syncChannels(ch);
    await all();
    expect(s().runs[ch[0]]).toMatchObject({ phase: 'done', result: { added: 0, failed: 1, skipped: 3 } });
  });

  it('two videos with one title both arrive', async () => {
    const { s, make } = await setup();
    const { ch } = await make(['https://example.com/@twins']);
    await all();
    s().syncChannels(ch);
    await all();
    expect(s().runs[ch[0]].result.added).toBe(4);
  });

  it('a listing without ids syncs everything; live videos are skipped', async () => {
    const { s, make } = await setup();
    const { ch } = await make(['https://example.com/@no-ids', 'https://example.com/@with-live']);
    await all();
    expect(s().channels[ch[0]]).toMatchObject({ total: 4, recorded: null, fresh: null });
    expect(s().channels[ch[1]]).toMatchObject({ total: 4, fresh: 3 });
    s().syncChannels(ch);
    await all();
    expect(s().runs[ch[0]]).toMatchObject({ phase: 'done', i: 4, n: 4 });
    expect(s().runs[ch[1]]).toMatchObject({ phase: 'done', i: 3, n: 3, result: { added: 3, live: 1 } });
  });

  it('shares the download slots, and a second click changes nothing', async () => {
    const { s, make, store } = await setup();
    const { ch } = await make(['https://example.com/@a', 'https://example.com/@b', 'https://example.com/@c']);
    expect(store.pools.download.running).toBe(2);
    expect(s().runs[ch[2]].phase).toBe('wait');
    s().syncChannels(ch);
    expect(s().runs[ch[2]].mode).toBe('check');
    await all();
    expect(s().runs[ch[2]].phase).toBe('checked');
  });
});

describe('redownload', () => {
  it('runs without the archive, fetches only the deleted file, archives new ones and unticks itself', async () => {
    const { s, make, platform, argsOf, history } = await setup();
    const { id, ch } = await make(['https://example.com/@cc']);
    await all();
    s().syncChannels(ch);
    await all();
    const file = [...platform.files.facts.keys()].find((f) => f.includes('Sintel'))!;
    platform.files.facts.delete(file);
    // As if one video were new since: it is on the site but not in the archive.
    platform.archive.lines.set(id, platform.archive.lines.get(id)!.slice(0, 3));
    history.mockClear();

    s().setRedownload(id, true);
    s().syncChannels(ch);
    await all();
    const args = argsOf(`ch:${ch[0]}:sync`)[1];
    expect(args).not.toContain('--download-archive');
    expect(args).not.toContain('--force-overwrites');
    expect(s().runs[ch[0]]).toMatchObject({ n: 4, result: { added: 1, skipped: 3 } });
    expect(history).toHaveBeenCalledTimes(1);
    expect(s().lists[id].redownloadNext).toBe(false);
    expect(await platform.archive.read(id)).toHaveLength(4);
    expect(s().channels[ch[0]].fresh).toBe(0);
  });

  it('stays ticked when the sync is stopped half way', async () => {
    const { s, make } = await setup();
    const { id, ch } = await make(['https://example.com/@slow']);
    await all();
    s().setRedownload(id, true);
    s().syncChannels(ch);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(s().runs[ch[0]].phase).toBe('dl');
    s().stopChannel(ch[0]);
    await all();
    expect(s().runs[ch[0]].phase).toBe('idle');
    expect(s().lists[id].redownloadNext).toBe(true);
  });
});

describe('stopping, removing, deleting', () => {
  it('stop ends the process, keeps finished videos and the temp folder', async () => {
    const { s, make, platform, toasts, history } = await setup();
    const { id, ch } = await make(['https://example.com/@slow']);
    await all();
    s().syncChannels(ch);
    await vi.advanceTimersByTimeAsync(40_000);
    const done = (await platform.archive.read(id)).length;
    expect(done).toBeGreaterThan(0);
    s().stopChannel(ch[0]);
    s().stopChannel(ch[0]);
    await all();
    expect(s().runs[ch[0]].phase).toBe('idle');
    expect(s().channels[ch[0]]).toMatchObject({ recorded: done, fresh: 4 - done });
    expect(history.mock.calls.every(([r]) => r.status === 'done')).toBe(true);
    expect(platform.files.temps.size).toBe(1);
    expect(toasts.filter((t) => t === tr(CHANNEL_STOPPED_TOAST))).toHaveLength(1);
    s().syncChannels(ch);
    await all();
    expect(s().runs[ch[0]]).toMatchObject({ phase: 'done', result: { added: 4 - done } });
  });

  it('a stop while it waits for a slot also works', async () => {
    const { s, make } = await setup();
    const { ch } = await make(['https://example.com/@a', 'https://example.com/@b', 'https://example.com/@c']);
    s().stopChannel(ch[2]);
    await settle();
    expect(s().runs[ch[2]].phase).toBe('idle');
    await all();
  });

  it('a stop between the two processes starts no download', async () => {
    const { s, make, platform, run } = await setup();
    const { ch } = await make(['https://example.com/@cc']);
    await all();
    let go = () => {};
    vi.spyOn(platform.archive, 'read').mockImplementationOnce(() => new Promise((r) => (go = () => r([]))));
    s().syncChannels(ch);
    await all();
    s().stopChannel(ch[0]);
    run.mockClear();
    go();
    await all();
    expect(s().runs[ch[0]].phase).toBe('idle');
    expect(run).not.toHaveBeenCalled();
  });

  it('an unreadable archive ends the channel as failed, not busy forever', async () => {
    const { s, make, platform } = await setup();
    vi.spyOn(platform.archive, 'read').mockRejectedValueOnce('disk gone');
    const { ch } = await make(['https://example.com/@cc']);
    await all();
    expect(s().runs[ch[0]]).toMatchObject({ phase: 'error', error: 'disk gone' });
  });

  it('deleting a syncing list waits for its processes, then leaves no archive, temp or record', async () => {
    const { s, make, platform, toasts, store } = await setup();
    await make([], 'other');
    const { id, ch } = await make(['https://example.com/@slow']);
    await all();
    s().syncChannels(ch);
    await vi.advanceTimersByTimeAsync(40_000);
    const deleting = s().deleteList(id);
    await all();
    await deleting;
    expect(store.pools.download.running).toBe(0);
    expect(s().lists[id]).toBeUndefined();
    expect(s().channels).toEqual({});
    expect(s().currentListId).toBe(s().listOrder[0]);
    expect(platform.archive.lines.has(id)).toBe(false);
    expect(platform.files.temps.size).toBe(0);
    expect((await platform.db.lists.load()).items).toEqual([]);
    expect(toasts[toasts.length - 1]).toBe(tr(LIST_DELETED_TOAST));
  });

  it('removing a channel keeps the archive, so adding it back finds nothing new; not while busy', async () => {
    const { s, make } = await setup();
    const { id, ch } = await make(['https://example.com/@cc']);
    s().removeChannel(ch[0]);
    expect(s().channelIds[id]).toHaveLength(1);
    await all();
    s().syncChannels(ch);
    await all();
    s().removeChannel(ch[0]);
    expect(s().channelIds[id]).toEqual([]);
    expect(s().addChannels(id, 'https://example.com/@cc')).toBe(1);
    await all();
    expect(s().channels[s().channelIds[id][0]]).toMatchObject({ recorded: 4, fresh: 0 });
  });
});

describe('editing', () => {
  it('adds several links, skipping ones already there', async () => {
    const { s, make, toasts } = await setup();
    const { id } = await make(['https://example.com/@a']);
    expect(s().addChannels(id, 'https://EXAMPLE.com/@a')).toBe(0);
    expect(toasts[toasts.length - 1]).toBe(tr(CHANNEL_DUPLICATE_TOAST));
    expect(s().addChannels(id, 'https://example.com/@a https://example.com/@b\nhttps://example.com/@c')).toBe(2);
    expect(s().addChannels(id, 'nothing')).toBe(0);
    await all();
    expect(s().channelIds[id].map((c) => s().channels[c].position)).toEqual([0, 1, 2]);
  });

  it('rename keeps the folder and refuses a taken name; edits survive a restart, runs do not', async () => {
    const a = await setup();
    await a.make([], 'one');
    const { id } = await a.make(['https://example.com/@cc'], 'two');
    await all();
    expect(tr(a.s().renameList(id, 'one')!)).toContain('已经有叫');
    expect(a.s().renameList(id, ' three ')).toBeNull();
    a.s().setListPreset(id, 'music-best');
    a.s().setListDir(id, 'E:\\x');
    a.s().setRedownload(id, true);
    await settle();
    const b = await setup(a.platform);
    expect(b.s().lists[id]).toMatchObject({ name: 'three', presetId: 'music-best', outputDir: 'E:\\x', redownloadNext: true });
    expect(b.s().channels[b.s().channelIds[id][0]]).toMatchObject({ name: 'cc', total: 4 });
    expect(b.s().runs).toEqual({});
  });

  it('a list moved during a sync drops the temp folder it leaves behind', async () => {
    const { s, make, platform } = await setup();
    const { id, ch } = await make(['https://example.com/@one-fails']);
    await all();
    s().syncChannels(ch);
    await vi.advanceTimersByTimeAsync(5000);
    s().setListDir(id, 'E:\\x');
    expect(platform.files.temps.size).toBe(1);
    await all();
    expect(platform.files.temps.size).toBe(0);
  });
});

it('closing the window kills a sync without failing it or writing history', async () => {
  const { s, make, history, platform } = await setup();
  const { ch } = await make(['https://example.com/@slow']);
  await all();
  s().syncChannels(ch);
  await vi.advanceTimersByTimeAsync(20_000);
  const before = history.mock.calls.length;
  await s().confirmExit();
  await all();
  expect(s().runs[ch[0]].phase).toBe('dl');
  expect(history.mock.calls.length).toBe(before);
  expect(platform.files.temps.size).toBe(1);
});

it('a preview without a channel shows placeholders', async () => {
  const { s } = await setup();
  const p = previewListCommands({ id: '<列表 id>', outputDir: 'D:\\V', redownloadNext: false }, presetFor(s(), 'video-best'), null, s().paths!);
  expect(flatten(p.sync)).toEqual(expect.arrayContaining(['<url>', 'temp:D:\\V\\.dlp-studio\\<链接的 hash>']));
  expect(flatten(p.sync).some((a) => a.endsWith('<列表 id>.txt'))).toBe(true);
});
