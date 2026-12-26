import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tr } from '../i18n';
import { flatten } from '../core/args/build';
import { recommend } from '../core/formats';
import { createFakePlatform, type FakePlatform } from '../platform/fake';
import { createAppStore } from '.';
import { RESTORED_TOAST } from './slices/queue';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

const settle = () => vi.advanceTimersByTimeAsync(0);
/** Past the write debounce, so what is on screen is on disk. */
const written = () => vi.advanceTimersByTimeAsync(400);

/** One platform, so both "starts" share the database, like a real restart. */
async function start(platform: FakePlatform) {
  const store = createAppStore(platform);
  const toasts: string[] = [];
  store.app.subscribe((s, p) => {
    if (s.toast && s.toast !== p.toast) toasts.push(s.toast.text);
  });
  await store.app.getState().bootstrap();
  await settle();
  return { store, s: () => store.app.getState(), toasts };
}

const newPlatform = () => createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light' });
const rows = (p: FakePlatform) => p.db.queue.list();

describe('queue across a restart', () => {
  it('running and queued tasks come back in order and resume with the same args; done ones do not', async () => {
    const platform = newPlatform();
    const a = await start(platform);
    await a.s().updateSettings({ downloadLimit: 1, prefetch: false });
    a.s().addFromText('https://example.com/v/ok');
    await vi.runAllTimersAsync();
    a.s().addFromText('https://example.com/v/slow-1\nhttps://example.com/v/slow-2');
    await settle();
    await written();
    const before = a.s().order.map((id) => a.s().tasks[id]);
    expect(before.map((t) => t.status)).toEqual(['done', 'running', 'queued']);
    expect((await rows(platform)).map((r) => r.id)).toEqual([before[1].id, before[2].id]);

    await a.s().confirmExit();
    expect(platform.files.tempLog.filter((x) => x.op === 'remove')).toHaveLength(1);
    expect((await rows(platform)).map((r) => r.id)).toEqual([before[1].id, before[2].id]);

    // Paused while closing: the queued one did not start when the running one was killed.
    expect(a.s().tasks[before[2].id].status).toBe('queued');

    const run = vi.spyOn(platform.runner, 'run');
    const b = await start(platform);
    const back = b.s().order.map((id) => b.s().tasks[id]);
    expect(back.map((t) => t.url)).toEqual(['https://example.com/v/slow-1', 'https://example.com/v/slow-2']);
    expect(b.toasts).toContain(tr(RESTORED_TOAST(2)));
    expect(back[0]).toMatchObject({ status: 'running', addedAt: before[1].addedAt });
    expect(back[1].status).toBe('queued');
    expect(run.mock.calls[0][0]).toBe(back[0].id);
    // Same args, so yt-dlp finds the same temp folder and resumes its .part.
    expect(run.mock.calls[0][1]).toEqual(flatten(before[1].segments!));

    b.s().addFromText('https://example.com/v/new');
    expect(new Set(b.s().order).size).toBe(3);

    await vi.runAllTimersAsync();
    expect(b.s().order.map((id) => b.s().tasks[id].status)).toEqual(['done', 'done', 'done']);
    expect(await rows(platform)).toEqual([]);
  });

  it('a direct link waiting for its name asks again; cancel drops its row and its temp folder', async () => {
    const platform = newPlatform();
    const a = await start(platform);
    a.s().addFromText('https://cdn.example.com/hls/master.m3u8');
    await settle();
    const id = a.s().order[0];
    expect(a.s().naming).toEqual([id]);
    await written();
    await a.s().confirmExit();

    const b = await start(platform);
    const [back] = b.s().order;
    expect(b.s().tasks[back]).toMatchObject({ status: 'awaiting-name', url: 'https://cdn.example.com/hls/master.m3u8' });
    expect(b.s().naming).toEqual([back]);
    b.s().cancel(back);
    await vi.runAllTimersAsync();
    expect(platform.files.tempLog[platform.files.tempLog.length - 1]?.op).toBe('remove');
    expect(await rows(platform)).toEqual([]);
  });

  it('a live recording is not kept: a rerun would start a new recording', async () => {
    const platform = newPlatform();
    const a = await start(platform);
    a.s().addFromText('https://example.com/v/livestream-slow');
    await vi.advanceTimersByTimeAsync(5000);
    expect(Object.values(a.s().tasks)[0].meta.isLive).toBe(true);
    await written();
    expect(await rows(platform)).toEqual([]);
  });

  it('closing kills processes without cancelling tasks or deleting temp folders', async () => {
    const platform = newPlatform();
    const a = await start(platform);
    a.s().addFromText('https://example.com/v/slow');
    await settle();
    await a.s().confirmExit();
    await vi.advanceTimersByTimeAsync(5000);
    expect(Object.values(a.s().tasks)[0].status).toBe('running');
    expect(platform.files.tempLog.map((x) => x.op)).toEqual(['prepare']);
    expect(platform.win.calls).toContain('destroy');
  });

  it('an unreadable row is skipped and removed', async () => {
    const platform = newPlatform();
    await platform.db.queue.upsert({ id: 't9', pos: 0, taskJson: '{', jobJson: '{}' });
    const a = await start(platform);
    expect(a.s().order).toEqual([]);
    await written();
    expect(await rows(platform)).toEqual([]);
    expect(a.toasts).not.toContain(tr(RESTORED_TOAST(1)));
  });

  it('waiting for a pick: the format list survives, so nothing is fetched again', async () => {
    const platform = newPlatform();
    const a = await start(platform);
    await a.s().updateSettings({ pickFirst: true });
    a.s().addFromText('https://example.com/v/ok');
    await vi.runAllTimersAsync();
    await a.s().confirmExit();

    const run = vi.spyOn(platform.runner, 'run');
    const b = await start(platform);
    await vi.runAllTimersAsync();
    const id = b.s().order[0];
    expect(run).not.toHaveBeenCalled();
    b.s().openPicker(id);
    b.s().applyPicker(recommend(b.s().tasks[id].streams!)[3]!);
    await vi.runAllTimersAsync();
    expect(b.s().tasks[id]).toMatchObject({ status: 'done', files: ['C:\\Users\\fake\\Music\\Sample Clip.opus'] });
  });

  it('closed before its formats came, while waiting for a name: they are fetched after the restart', async () => {
    const platform = newPlatform();
    const a = await start(platform);
    await a.s().updateSettings({ pickFirst: true });
    a.s().addFromText('https://cdn.example.com/slow/master.m3u8');
    await settle();
    expect(a.s().tasks[a.s().order[0]]).toMatchObject({ status: 'awaiting-name', streams: null });
    await a.s().confirmExit();

    const b = await start(platform);
    const id = b.s().order[0];
    b.s().nameTask(id, 'clip');
    expect(b.s().tasks[id]).toMatchObject({ status: 'awaiting-format', meta: { state: 'pending' } });
    await vi.runAllTimersAsync();
    expect(b.s().tasks[id].streams?.video.length).toBeGreaterThan(0);
  });

  it('a picked format is kept for the resumed run', async () => {
    const platform = newPlatform();
    const a = await start(platform);
    await a.s().updateSettings({ pickFirst: true });
    a.s().addFromText('https://example.com/v/slow');
    await vi.advanceTimersByTimeAsync(2000);
    const id = a.s().order[0];
    a.s().openPicker(id);
    a.s().applyPicker(recommend(a.s().tasks[id].streams!)[2]!);
    await written();
    const args = flatten(a.s().tasks[id].segments!);
    expect(args).toContain('397+250');
    await a.s().confirmExit();

    const run = vi.spyOn(platform.runner, 'run');
    await start(platform);
    expect(run.mock.calls[0][1]).toEqual(args);
  });
});
