import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tr } from '../i18n';
import { says } from '../i18n/says';
import { flatten } from '../core/args/build';
import { type FormatChoice, recommend } from '../core/formats';
import { createFakePlatform } from '../platform/fake';
import { createAppStore } from '.';
import { NEW_LIST_OPEN_TOAST } from './slices/lists';
import { PICKED_TOAST, STARTED_TOAST } from './slices/picker';
import { CANCELLED_TOAST, playlistJobId, prefetchId } from './slices/queue';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

const settle = () => vi.advanceTimersByTimeAsync(0);

async function setup(settings: object = { pickFirst: true }) {
  const platform = createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light' });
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
    await settle();
    return s().order[s().order.length - 1];
  };
  const task = (id: string) => s().tasks[id];
  const argsOf = (id: string) => run.mock.calls.find(([x]) => x === id)?.[1];
  return { platform, store, s, task, run, paste, argsOf, toasts };
}
const rec = (t: { streams: unknown }, i: number) => recommend(t.streams as Parameters<typeof recommend>[0])[i]!;

describe('a link that names a playlist too (round3 F2)', () => {
  const LINK = 'https://example.com/watch?v=ok&list=PLopen';
  const OK = { state: 'ok', name: 'Open Movie Projects', count: 24, url: 'https://example.com/playlist?list=PLopen' };

  it('picking first: looks the playlist up along with the formats, once', async () => {
    const { s, run, paste } = await setup();
    const id = await paste(LINK);
    expect(s().playlists[id]).toEqual({ state: 'loading' });
    await vi.runAllTimersAsync();
    expect(s().playlists[id]).toEqual(OK);
    s().openPicker(id);
    await vi.runAllTimersAsync();
    expect(run.mock.calls.map(([x]) => x)).toEqual([prefetchId(id), playlistJobId(id)]);
    expect(run.mock.calls[1][1]).toEqual(expect.arrayContaining(['-J', '--flat-playlist', '--playlist-items', '0', LINK]));
  });

  it('without picking first nothing is looked up until the picker opens', async () => {
    const { s, run, paste } = await setup({ pickFirst: false, downloadLimit: 1 });
    await paste('https://example.com/v/slow');
    const id = await paste(LINK);
    await vi.advanceTimersByTimeAsync(1000);
    expect(s().playlists).toEqual({});
    s().openPicker(id);
    await vi.advanceTimersByTimeAsync(1500);
    expect(s().playlists[id]).toEqual(OK);
    expect(run.mock.calls.filter(([x]) => x === playlistJobId(id))).toHaveLength(1);
  });

  it('a list that cannot be opened, or a plain link, offers nothing', async () => {
    const { s, paste } = await setup();
    const gone = await paste('https://example.com/watch?v=ok&list=gone');
    const plain = await paste('https://example.com/v/ok');
    await vi.runAllTimersAsync();
    expect(s().playlists).toEqual({ [gone]: { state: 'none' } });
    s().openPicker(gone);
    s().playlistToList('video-best');
    expect(s().newList).toBeNull();
    s().openPicker(plain);
    expect(s().playlists[plain]).toBeUndefined();
  });

  it('the whole playlist: the new list takes the card’s place, without a cancel toast or a history row', async () => {
    const { platform, s, task, paste, toasts } = await setup();
    const id = await paste(LINK);
    await vi.runAllTimersAsync();
    s().openPicker(id);
    s().playlistToList('video-best');
    expect(s().newList).toEqual({ draft: { name: 'Open Movie Projects', presetId: 'video-best', urls: OK.url }, replaces: id });
    // Backing out returns to the picker with the card still held.
    s().closeNewList();
    expect(s().picker).toEqual({ taskId: id });
    expect(task(id).status).toBe('awaiting-format');

    s().playlistToList('video-best');
    const { draft } = s().newList!;
    expect(await s().createList({ name: '', presetId: '', dir: '', dirTouched: false, urls: '', ...draft })).toBeNull();
    await vi.runAllTimersAsync();
    expect(s()).toMatchObject({ view: 'lists', picker: null, newList: null, order: [], playlists: {} });
    expect(s().tasks).toEqual({});
    const [listId] = s().listOrder;
    expect(s().channelIds[listId].map((c) => s().channels[c].url)).toEqual([OK.url]);
    expect(toasts).toEqual(['已创建「Open Movie Projects」，正在检查 1 个频道']);
    expect((await platform.db.history.count({ status: 'all', source: 'all', q: '' }))).toBe(0);
  });

  it('a second list of the same playlist gets its own name', async () => {
    const { s, paste } = await setup();
    await s().createList({ name: 'Open Movie Projects', presetId: 'video-best', dir: '', dirTouched: false, urls: '' });
    const id = await paste(LINK);
    await vi.runAllTimersAsync();
    s().openPicker(id);
    s().playlistToList('video-best');
    expect(s().newList?.draft.name).toBe('Open Movie Projects 2');
  });

  it('cancelling the card stops the lookup before it says everything has ended', async () => {
    const { s, paste, toasts } = await setup();
    const id = await paste(LINK);
    s().cancel(id);
    await vi.runAllTimersAsync();
    expect(s().playlists).toEqual({});
    expect(toasts).toEqual([tr(CANCELLED_TOAST)]);
  });
});

describe('a link to a whole playlist', () => {
  const PAGE = 'https://example.com/playlist?list=PLopen';
  const BLANK = { name: '', presetId: '', dir: '', dirTouched: false, urls: '' };

  it('opens the new list at once, then its name arrives; creating it shows the lists page', async () => {
    const { s, run, toasts } = await setup({ pickFirst: false, queuePresetId: 'music-compat' });
    s().setDraft(PAGE);
    s().submitDraft();
    expect(s()).toMatchObject({ order: [], draftUrl: '', newList: { draft: { presetId: 'music-compat', urls: PAGE }, replaces: null, naming: true } });
    await vi.runAllTimersAsync();
    expect(s().newList).toEqual({ draft: { name: 'Open Movie Projects', presetId: 'music-compat', urls: PAGE }, replaces: null, naming: false });
    expect(run.mock.calls).toHaveLength(1);
    expect(run.mock.calls[0][1]).toEqual(expect.arrayContaining(['-J', '--flat-playlist', '--playlist-items', '0', PAGE]));

    expect(await s().createList({ ...BLANK, ...s().newList!.draft })).toBeNull();
    expect(s()).toMatchObject({ view: 'lists', newList: null });
    expect(toasts).toEqual(['已创建「Open Movie Projects」，正在检查 1 个频道']);
  });

  it('videos pasted along with it still become cards', async () => {
    const { s } = await setup({ pickFirst: false });
    expect(s().addFromText(`https://example.com/v/slow\n${PAGE}\nhttps://example.com/watch?v=slow&list=PLopen`)).toBe(3);
    expect(s().order.map((id) => s().tasks[id].url)).toEqual(['https://example.com/v/slow', 'https://example.com/watch?v=slow&list=PLopen']);
    expect(s().newList?.draft.urls).toBe(PAGE);
  });

  it('several go into one list, which the user names', async () => {
    const { s, run } = await setup({ pickFirst: false });
    s().addFromText(`${PAGE}\nhttps://example.com/playlist?list=PLb`);
    await vi.runAllTimersAsync();
    expect(s().newList).toMatchObject({ draft: { urls: `${PAGE}\nhttps://example.com/playlist?list=PLb` }, naming: false });
    expect(s().newList?.draft.name).toBeUndefined();
    expect(run).not.toHaveBeenCalled();
  });

  it('a channel goes the same way', async () => {
    const { s } = await setup({ pickFirst: false });
    s().addFromText('https://example.com/@open-movies');
    await vi.runAllTimersAsync();
    expect(s()).toMatchObject({ order: [], newList: { draft: { name: 'open movies', urls: 'https://example.com/@open-movies' }, naming: false } });
  });

  it('a name that cannot be read is left to the user', async () => {
    const { s } = await setup({ pickFirst: false });
    s().addFromText('https://example.com/playlist?list=gone');
    await vi.runAllTimersAsync();
    expect(s().newList).toMatchObject({ naming: false });
    expect(s().newList?.draft.name).toBeUndefined();
  });

  it('while the window is open a second paste is refused, and the draft stays', async () => {
    const { s, toasts } = await setup({ pickFirst: false });
    s().openNewList();
    s().setDraft(PAGE);
    s().submitDraft();
    expect(s()).toMatchObject({ draftUrl: PAGE, newList: { draft: {} } });
    expect(toasts).toEqual([tr(NEW_LIST_OPEN_TOAST)]);
  });

  it.each([['running', 1], ['still queued', 0]])('closing while the lookup is %s: its answer does not reach the next window', async (_, ms) => {
    const { s } = await setup({ pickFirst: false, prefetchLimit: 1 });
    if (!ms) await s().addFromText('https://example.com/v/slow');
    s().addFromText(PAGE);
    await vi.advanceTimersByTimeAsync(ms);
    s().closeNewList();
    expect(s().newList).toBeNull();
    s().openNewList();
    await vi.runAllTimersAsync();
    expect(s().newList).toEqual({ draft: {}, replaces: null });
  });
});

describe('picking first', () => {
  it('waits, then downloads exactly what was picked', async () => {
    const { s, task, paste, argsOf, toasts, run } = await setup();
    const id = await paste('https://example.com/v/ok');
    s().openPicker(id);
    expect(s().picker).toBeNull();
    await vi.runAllTimersAsync();
    expect(task(id).status).toBe('awaiting-format');

    s().openPicker(id);
    expect(s().picker).toEqual({ taskId: id });
    s().applyPicker(rec(task(id), 1));
    expect(s().picker).toBeNull();
    expect(toasts).toEqual([tr(PICKED_TOAST)]);
    expect(task(id)).toMatchObject({ status: 'running', choice: { video: '401', audio: '251' }, meta: { sizeBytes: 1112 * 1024 * 1024, sizeApprox: true } });
    await vi.runAllTimersAsync();
    expect(task(id)).toMatchObject({ status: 'done', files: ['C:\\Users\\fake\\Videos\\Sample Clip.mkv'], plan: { nodes: ['start', 'video', 'audio', 'pp', 'done'] } });
    expect(argsOf(id)).toEqual(flatten(task(id).segments!));
    expect(argsOf(id)).toEqual(expect.arrayContaining(['-f', '401+251', '--merge-output-format', 'mkv']));
    expect(run.mock.calls.map(([x]) => x)).toEqual([prefetchId(id), id]);
  });

  it('closing keeps it waiting', async () => {
    const { s, task, paste, run } = await setup();
    const id = await paste('https://example.com/v/ok');
    await vi.runAllTimersAsync();
    s().openPicker(id);
    s().closePicker();
    await vi.runAllTimersAsync();
    expect(task(id).status).toBe('awaiting-format');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('audio only from a video preset goes to the music folder, temp folder included', async () => {
    const { platform, s, task, paste, argsOf } = await setup();
    const id = await paste('https://example.com/v/ok');
    await vi.runAllTimersAsync();
    s().openPicker(id);
    s().applyPicker(rec(task(id), 3));
    expect(task(id)).toMatchObject({ kind: 'music', plan: { nodes: ['start', 'audio', 'pp', 'done'] } });
    const args = argsOf(id)!;
    expect(args[args.indexOf('-P') + 1]).toBe('C:\\Users\\fake\\Music');
    expect(platform.files.tempLog.map((x) => [x.op, x.dir.split('\\')[3]])).toEqual([['prepare', 'Videos'], ['remove', 'Videos'], ['prepare', 'Music']]);
    await vi.runAllTimersAsync();
    expect(task(id)).toMatchObject({ status: 'done', plan: { nodes: ['start', 'audio', 'pp', 'done'] }, files: ['C:\\Users\\fake\\Music\\Sample Clip.opus'] });
    expect(platform.files.temps.size).toBe(0);
  });

  it('the same folder for both kinds leaves the temp folder alone', async () => {
    const { platform, s, task, paste } = await setup({ pickFirst: true, videoDir: 'D:\\dl', musicDir: 'D:\\dl' });
    const id = await paste('https://example.com/v/ok');
    await vi.runAllTimersAsync();
    s().openPicker(id);
    s().applyPicker(rec(task(id), 3));
    expect(platform.files.tempLog.map((x) => x.op)).toEqual(['prepare']);
  });

  it('formats with their own audio', async () => {
    const { s, task, paste, argsOf } = await setup();
    const id = await paste('https://example.com/v/muxed');
    await vi.runAllTimersAsync();
    s().openPicker(id);
    s().applyPicker(rec(task(id), 2));
    const args = argsOf(id)!;
    expect(args[args.indexOf('-f') + 1]).toBe('800');
    await vi.runAllTimersAsync();
  });

  it.each([
    ['muxed-one', '这个链接没有可选的规格，已按预设「视频·车机兼容」下载'],
    ['livestream', '这个链接没有可选的规格，已按预设「视频·车机兼容」下载'],
    ['meta-fail', '没能读取可选规格，已按预设「视频·车机兼容」下载'],
  ])('%s: nothing to pick, so the preset downloads', async (mark, toast) => {
    const { s, task, paste, toasts } = await setup();
    const id = await paste(`https://example.com/v/${mark}`);
    await vi.runAllTimersAsync();
    expect(toasts).toContain(toast);
    expect(task(id)).toMatchObject({ status: 'done', choice: null });
    s().openPicker(id);
    expect(s().picker).toBeNull();
  });

  it('a music preset without an audio-only stream does not offer videos', async () => {
    const { task, paste, toasts } = await setup({ pickFirst: true, queuePresetId: 'music-best' });
    const id = await paste('https://example.com/v/muxed');
    await vi.runAllTimersAsync();
    expect(toasts[0]).toMatch(/^这个链接没有可选的规格/);
    expect(task(id).choice).toBeNull();
  });

  it('a direct link whose prefetch failed while it was being named does not wait forever', async () => {
    const { s, task, paste, toasts } = await setup();
    const id = await paste('https://cdn.example.com/meta-fail/master.m3u8');
    await vi.runAllTimersAsync();
    expect(task(id)).toMatchObject({ status: 'awaiting-name', meta: { state: 'failed' } });
    s().nameTask(id, 'clip');
    expect(task(id).status).toBe('running');
    expect(toasts).toEqual(['没能读取可选规格，已按预设「视频·车机兼容」下载']);
  });

  it('the same for one the user chose to download again', async () => {
    const { s, task, paste } = await setup({ pickFirst: false });
    const url = 'https://example.com/v/meta-fail';
    await paste(url);
    await vi.runAllTimersAsync();
    s().clearFinished();
    await s().updateSettings({ pickFirst: true });
    const id = await paste(url);
    await vi.runAllTimersAsync();
    expect(task(id)).toMatchObject({ status: 'awaiting-dup', meta: { state: 'failed' } });
    s().downloadAgain(id);
    expect(task(id).status).toBe('running');
  });

  it('asks about a past download once, not again when the prefetch answers', async () => {
    const { s, task, paste } = await setup({ pickFirst: false });
    const url = 'https://example.com/v/fakesite';
    await paste(url);
    await vi.runAllTimersAsync();
    s().clearFinished();
    await s().updateSettings({ pickFirst: true });
    const id = await paste(url);
    expect(task(id)).toMatchObject({ status: 'awaiting-dup', streams: null });
    s().downloadAgain(id);
    await vi.runAllTimersAsync();
    expect(task(id).status).toBe('awaiting-format');
    expect(task(id).streams).not.toBeNull();
  });
});

describe('changing a queued task', () => {
  const full = async () => {
    const x = await setup({ downloadLimit: 1 });
    await x.paste('https://example.com/v/slow');
    const id = await x.paste('https://example.com/v/ok');
    const last = await x.paste('https://example.com/v/other');
    await vi.advanceTimersByTimeAsync(300);
    return { ...x, id, last };
  };

  it('is held while the picker is open, keeps its place, and runs with the pick', async () => {
    const { s, task, id, last, argsOf, run } = await full();
    expect(task(id)).toMatchObject({ status: 'queued', meta: { sizeBytes: 400 * 1024 * 1024 } });
    s().openPicker(id);
    s().cancel(s().order[0]);
    await vi.advanceTimersByTimeAsync(100);
    expect([task(id).status, task(last).status]).toEqual(['queued', 'running']);
    s().applyPicker(rec(task(id), 2));
    expect(task(id)).toMatchObject({ status: 'queued', meta: { sizeBytes: 50.5 * 1024 * 1024 } });
    await vi.runAllTimersAsync();
    expect(task(id).status).toBe('done');
    expect(argsOf(id)).toContain('397+250');
    expect(run.mock.calls.filter(([x]) => x === id)).toHaveLength(1);
  });

  it('closing lets it go on with the preset', async () => {
    const { s, task, id } = await full();
    s().openPicker(id);
    s().cancel(s().order[0]);
    await vi.runAllTimersAsync();
    expect(task(id).status).toBe('queued');
    s().closePicker();
    expect(task(id)).toMatchObject({ status: 'running', choice: null });
  });

  it('opening another task releases the first', async () => {
    const { s, task, id, last } = await full();
    s().openPicker(id);
    s().openPicker(last);
    expect(s().picker).toEqual({ taskId: last });
    s().cancel(s().order[0]);
    await vi.advanceTimersByTimeAsync(100);
    expect([task(id).status, task(last).status]).toEqual(['running', 'queued']);
  });

  it('a running task says it is too late', async () => {
    const { s, toasts } = await full();
    s().openPicker(s().order[0]);
    expect(s().picker).toBeNull();
    expect(toasts).toEqual([tr(STARTED_TOAST)]);
  });

  it('cancelling closes the picker', async () => {
    const { s, id } = await full();
    s().openPicker(id);
    s().cancel(id);
    expect(s().picker).toBeNull();
  });
});

describe('after a pick', () => {
  it('a format that is gone fails with a reason, and retry keeps the pick', async () => {
    const { s, task, paste, run } = await setup();
    const id = await paste('https://example.com/v/stale');
    await vi.runAllTimersAsync();
    s().openPicker(id);
    s().applyPicker(rec(task(id), 0));
    await vi.runAllTimersAsync();
    expect(task(id)).toMatchObject({ status: 'failed', error: { code: 'format', message: says(/选的规格/) } });
    s().retryTask(id);
    await vi.runAllTimersAsync();
    const runs = run.mock.calls.filter(([x]) => x === id).map(([, args]) => args);
    expect(runs).toHaveLength(2);
    expect(runs[1]).toEqual(runs[0]);
  });

  it('chooseFormat refuses a task that is not waiting', async () => {
    const { s, paste } = await setup({ pickFirst: false });
    const id = await paste('https://example.com/v/ok');
    const c: FormatChoice = { video: '137', audio: '140', container: 'mp4', audioOut: 'keep', rec: -1, label: '' };
    expect(s().chooseFormat(id, c)).toBe(false);
    expect(s().chooseFormat('nope', c)).toBe(false);
  });
});
