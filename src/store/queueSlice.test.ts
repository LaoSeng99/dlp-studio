import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tr } from '../i18n';
import { says } from '../i18n/says';
import { flatten } from '../core/args/build';
import { tempKey } from '../core/urls';
import { createFakePlatform } from '../platform/fake';
import { createAppStore } from '.';
import { presetFor } from './slices/presets';
import { CANCELLED_TOAST, DUPLICATE_TOAST, NO_URL_TOAST, prefetchId, previewSegments } from './slices/queue';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

/** The history lookup that admits a pasted task is a few promise hops away. */
const settle = () => vi.advanceTimersByTimeAsync(0);

async function setup() {
  const platform = createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light' });
  const run = vi.spyOn(platform.runner, 'run');
  const cancel = vi.spyOn(platform.runner, 'cancel');
  const insert = vi.spyOn(platform.db.history, 'insert');
  const store = createAppStore(platform);
  await store.app.getState().bootstrap();
  const toasts: string[] = [];
  store.app.subscribe((s, p) => {
    if (s.toast && s.toast !== p.toast) toasts.push(s.toast.text);
  });
  const s = () => store.app.getState();
  const only = () => Object.values(s().tasks)[0];
  const ran = () => run.mock.calls.map(([id]) => id);
  return { platform, store, s, only, run, ran, cancel, insert, toasts };
}

describe('queue slice', () => {
  it('paste to done to history: one task, its prefetch, the same args it shows, then a history row', async () => {
    const { store, s, only, run, ran, insert } = await setup();
    s().addFromText('  https://example.com/v/ok  \r\nnot a link\r\n');
    await settle();
    expect(s().order).toEqual([only().id]);
    expect(only()).toMatchObject({ status: 'running', meta: { state: 'pending' }, presetId: 'video-compat' });
    expect(ran()).toEqual([prefetchId(only().id), only().id]);
    expect(s().counters).toEqual({ running: 1, prefetching: 1, live: 0 });

    const percents: (number | null)[] = [];
    store.progress.store.subscribe((p) => {
      const snap = p.byId[only().id];
      if (snap) percents.push(snap.percent);
    });
    await vi.runAllTimersAsync();
    expect(percents.length).toBeGreaterThan(0);
    expect(percents[percents.length - 1]).toBe(100);
    const t = only();
    expect(t).toMatchObject({
      status: 'done',
      files: ['C:\\Users\\fake\\Videos\\Sample Clip.mp4'],
      meta: { state: 'ok', title: 'Sample Clip', sizeBytes: 400 * 1024 * 1024 },
      plan: { nodes: ['start', 'video', 'audio', 'pp', 'done'] },
    });
    // Hard rule 1: what the card keeps is what was spawned.
    expect(run.mock.calls.find(([id]) => id === t.id)?.[1]).toEqual(flatten(t.segments!));
    expect(store.progress.store.getState().byId).toEqual({});
    expect(s().counters).toEqual({ running: 0, prefetching: 0, live: 0 });

    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0][0]).toMatchObject({
      kind: 'video',
      status: 'done',
      url: 'https://example.com/v/ok',
      host: 'example.com',
      title: 'Sample Clip',
      filePath: 'C:\\Users\\fake\\Videos\\Sample Clip.mp4',
      presetId: 'video-compat',
      argsJson: JSON.stringify(t.segments),
      error: null,
    });
    await expect(insert.mock.results[0].value).resolves.toBe(1);
  });

  it('a done task notifies once and opens or reveals its file; a running one does neither', async () => {
    const { platform, s, only } = await setup();
    s().addFromText('https://example.com/v/ok');
    await settle();
    s().openFile(only().id);
    expect(platform.shell.calls).toEqual([]);
    await vi.runAllTimersAsync();
    expect(platform.notify.sent).toEqual([{ title: '下载完成', body: 'Sample Clip' }]);
    s().openFile(only().id);
    s().revealFile(only().id);
    const file = 'C:\\Users\\fake\\Videos\\Sample Clip.mp4';
    expect(platform.shell.calls).toEqual([{ op: 'open', path: file }, { op: 'reveal', path: file }]);
  });

  it('notifyOnDone off: no notification', async () => {
    const { platform, s } = await setup();
    s().updateSettings({ notifyOnDone: false });
    s().addFromText('https://example.com/v/ok');
    await vi.runAllTimersAsync();
    expect(platform.notify.sent).toEqual([]);
  });

  it('a file that cannot be opened toasts the reason', async () => {
    const { platform, s, only, toasts } = await setup();
    s().addFromText('https://example.com/v/ok');
    await vi.runAllTimersAsync();
    vi.spyOn(platform.shell, 'openPath').mockRejectedValue('file not found');
    s().openFile(only().id);
    await settle();
    expect(toasts).toContain('没能打开文件：file not found');
  });

  it('meta-fail: the prefetch fails, the download still finishes with metadata from DLPMETA', async () => {
    const { s, only, insert } = await setup();
    s().addFromText('https://example.com/v/meta-fail');
    await settle();
    await vi.runAllTimersAsync();
    expect(only()).toMatchObject({ status: 'done', meta: { state: 'ok', title: 'Sample Clip' } });
    expect(insert.mock.calls[0][0]).toMatchObject({ status: 'done' });
  });

  it('a failed download writes a failed row with the humanized error', async () => {
    const { s, only, insert } = await setup();
    s().addFromText('https://example.com/v/removed');
    await settle();
    await vi.runAllTimersAsync();
    expect(only()).toMatchObject({ status: 'failed', error: { code: 'unavailable' }, meta: { state: 'failed' } });
    expect(insert.mock.calls[0][0]).toMatchObject({ status: 'failed', error: says('视频已不可用') });
  });

  it('prefetch off: no -J run and meta stays off until the download reports it', async () => {
    const { s, only, ran } = await setup();
    await s().updateSettings({ prefetch: false });
    s().addFromText('https://example.com/v/ok');
    await settle();
    expect(only().meta).toEqual({ state: 'off' });
    expect(ran()).toEqual([only().id]);
    await vi.runAllTimersAsync();
    expect(only().meta).toMatchObject({ state: 'ok', title: 'Sample Clip' });
  });

  it('cancel while both run: the card leaves at once, both processes are killed, the toast waits for both exits', async () => {
    const { s, cancel, insert, toasts } = await setup();
    s().addFromText('https://example.com/v/slow');
    await settle();
    const id = s().order[0];
    await vi.advanceTimersByTimeAsync(0);

    s().cancel(id);
    expect(s().order).toEqual([]);
    expect(s().tasks[id]?.status).toBe('running');
    expect(cancel.mock.calls.map(([x]) => x)).toEqual([prefetchId(id), id]);
    expect(toasts).toEqual([]);

    await vi.advanceTimersByTimeAsync(0);
    expect(s().tasks[id]).toBeUndefined();
    expect(toasts).toEqual([tr(CANCELLED_TOAST)]);
    expect(s().counters).toEqual({ running: 0, prefetching: 0, live: 0 });
    expect(insert).not.toHaveBeenCalled();
  });

  it('cancel a task still waiting for a slot: no process to kill, gone at once', async () => {
    const { s, ran, toasts } = await setup();
    await s().updateSettings({ downloadLimit: 1, prefetch: false });
    s().addFromText('https://example.com/v/slow\nhttps://example.com/v/slow2');
    await settle();
    const [, second] = s().order;
    s().cancel(second);
    expect(s().tasks[second]).toBeUndefined();
    expect(toasts).toEqual([tr(CANCELLED_TOAST)]);
    expect(ran()).not.toContain(second);
  });

  it('a task waiting for a slot already shows the args it will be spawned with', async () => {
    const { s, run } = await setup();
    await s().updateSettings({ downloadLimit: 1, prefetch: false });
    s().addFromText('https://example.com/v/slow\nhttps://example.com/v/ok');
    await settle();
    const [, second] = s().order;
    expect(s().tasks[second]).toMatchObject({ status: 'queued' });
    const planned = s().tasks[second].segments!;
    expect(planned.find((x) => x.tag === 'url')?.args).toEqual(['https://example.com/v/ok']);
    await s().updateSettings({ downloadLimit: 2 });
    await settle();
    expect(run.mock.calls.find(([id]) => id === second)?.[1]).toEqual(flatten(planned));
  });

  it('the queue preview builds the same args a paste of the box would, and <url> when the box has no link', async () => {
    const { s, only } = await setup();
    s().setDraft('https://example.com/v/ok');
    const preview = previewSegments(s(), presetFor(s(), 'video-compat'))!;
    s().submitDraft();
    await settle();
    expect(only().segments).toEqual(preview);

    s().setDraft('');
    const blank = previewSegments(s(), presetFor(s(), 'video-compat'))!;
    expect(blank.find((x) => x.tag === 'url')?.args).toEqual(['<url>']);
    const temp = (segs: typeof blank) => segs.flatMap((x) => x.args).find((a) => a.startsWith('temp:'));
    expect(temp(preview)).toBe(`temp:C:\\Users\\fake\\Videos\\.dlp-studio\\${tempKey('https://example.com/v/ok')}`);
    expect(temp(blank)).toBe('temp:C:\\Users\\fake\\Videos\\.dlp-studio\\<链接的 hash>');
    const noTemp = (segs: typeof blank) => segs.filter((x) => x.tag !== 'url').map((x) => ({ ...x, args: x.args.filter((a) => !a.startsWith('temp:')) }));
    expect(noTemp(blank)).toEqual(noTemp(preview));
  });

  it('intermediates live in a temp folder named after the link: prepared before the run, removed once done', async () => {
    const { platform, s, only } = await setup();
    s().addFromText('https://example.com/v/ok');
    await settle();
    const dir = `C:\\Users\\fake\\Videos\\.dlp-studio\\${tempKey('https://example.com/v/ok')}`;
    expect(platform.files.tempLog).toEqual([{ op: 'prepare', dir }]);
    await vi.runAllTimersAsync();
    expect(only().status).toBe('done');
    expect(platform.files.tempLog).toEqual([{ op: 'prepare', dir }, { op: 'remove', dir }]);
  });

  it('cancel removes the temp folder once the process has ended; a failed task keeps it for 重试', async () => {
    const { platform, s, only } = await setup();
    s().addFromText('https://example.com/v/slow');
    await settle();
    const id = only().id;
    s().cancel(id);
    expect(platform.files.tempLog.map((x) => x.op)).toEqual(['prepare']);
    await vi.runAllTimersAsync();
    expect(s().tasks[id]).toBeUndefined();
    expect(platform.files.tempLog.map((x) => x.op)).toEqual(['prepare', 'remove']);

    s().addFromText('https://example.com/v/removed');
    await vi.runAllTimersAsync();
    expect(Object.values(s().tasks)[0].status).toBe('failed');
    expect(platform.files.tempLog.map((x) => x.op)).toEqual(['prepare', 'remove', 'prepare']);
  });

  it('a direct link shows its hash name first, then the typed name', async () => {
    const { s, only } = await setup();
    s().addFromText('https://cdn.example/hls/master.m3u8?t=1');
    await settle();
    expect(only().status).toBe('awaiting-name');
    expect(flatten(only().segments!).some((a) => /-[0-9a-f]{8}\.%\(ext\)s$/.test(a))).toBe(true);
    s().nameTask(only().id, 'Glass Half');
    expect(flatten(only().segments!)).toContain('Glass Half.%(ext)s');
  });

  it('cancel ignores finished tasks', async () => {
    const { s, only } = await setup();
    s().addFromText('https://example.com/v/ok');
    await settle();
    await vi.runAllTimersAsync();
    s().cancel(only().id);
    expect(s().order).toEqual([only().id]);
  });

  it('a duplicate paste is skipped with a toast; once the first is done the link can be added again', async () => {
    const { s, toasts } = await setup();
    s().addFromText('https://example.com/v/ok');
    await settle();
    s().addFromText('https://EXAMPLE.com/v/ok#t=10\nhttps://example.com/v/other');
    await settle();
    expect(s().order).toHaveLength(2);
    expect(toasts).toEqual([tr(DUPLICATE_TOAST)]);

    await vi.runAllTimersAsync();
    s().addFromText('https://example.com/v/ok');
    await settle();
    expect(s().order).toHaveLength(3);
  });

  it('a cancelled task whose process has not exited still counts as a duplicate', async () => {
    const { s, toasts } = await setup();
    s().addFromText('https://example.com/v/slow');
    await settle();
    await vi.advanceTimersByTimeAsync(0);
    s().cancel(s().order[0]);
    s().addFromText('https://example.com/v/slow');
    expect(s().order).toEqual([]);
    expect(toasts).toEqual([tr(DUPLICATE_TOAST)]);
  });

  it('raising the download limit starts queued tasks at once', async () => {
    const { s } = await setup();
    await s().updateSettings({ downloadLimit: 1, prefetch: false });
    s().addFromText(['a', 'b', 'c'].map((x) => `https://example.com/v/slow-${x}`).join('\n'));
    await settle();
    expect(s().counters.running).toBe(1);
    expect(s().order.map((id) => s().tasks[id].status)).toEqual(['running', 'queued', 'queued']);

    await s().updateSettings({ downloadLimit: 3 });
    expect(s().counters.running).toBe(3);
  });

  it('a music preset writes to the music folder and plans one audio stream', async () => {
    const { s, only } = await setup();
    await s().updateSettings({ queuePresetId: 'music-compat' });
    s().addFromText('https://example.com/v/ok');
    await settle();
    expect(only()).toMatchObject({ kind: 'music', plan: { nodes: ['start', 'audio', 'pp', 'done'] } });
    await vi.runAllTimersAsync();
    expect(only().files).toEqual(['C:\\Users\\fake\\Music\\Sample Clip.mp3']);
  });

  it('an unknown queuePresetId falls back to the default preset', async () => {
    const { s, only } = await setup();
    await s().updateSettings({ queuePresetId: 'my-deleted' });
    s().addFromText('https://example.com/v/ok');
    await settle();
    expect(only().presetId).toBe('video-compat');
  });

  it('retryTask runs a failed task again with the same args and the same id', async () => {
    const { s, only, run } = await setup();
    s().addFromText('https://example.com/v/removed');
    await settle();
    await vi.runAllTimersAsync();
    const { id, segments } = only();
    s().retryTask(id);
    expect(only()).toMatchObject({ status: 'running', error: null, stderrTail: [] });
    const calls = run.mock.calls.filter(([x]) => x === id);
    expect(calls).toHaveLength(2);
    expect(calls[1][1]).toEqual(flatten(segments!));
    await vi.runAllTimersAsync();
    expect(only().status).toBe('failed');
  });

  it('retryTask ignores tasks that did not fail', async () => {
    const { s, only, run } = await setup();
    s().addFromText('https://example.com/v/ok');
    await settle();
    await vi.runAllTimersAsync();
    const before = run.mock.calls.length;
    s().retryTask(only().id);
    expect(run.mock.calls.length).toBe(before);
  });

  it('clearFinished drops done and failed tasks and leaves active ones', async () => {
    const { s } = await setup();
    s().addFromText('https://example.com/v/ok\nhttps://example.com/v/removed');
    await settle();
    await vi.runAllTimersAsync();
    s().addFromText('https://example.com/v/slow');
    await settle();
    const [slow] = s().order.slice(-1);
    s().clearFinished();
    expect(s().order).toEqual([slow]);
    expect(Object.keys(s().tasks)).toEqual([slow]);
  });

  it('submitDraft adds and clears; a draft without a link stays and toasts', async () => {
    const { s, toasts } = await setup();
    s().setDraft('hello');
    s().submitDraft();
    expect(s().draftUrl).toBe('hello');
    expect(toasts).toEqual([tr(NO_URL_TOAST)]);
    s().setDraft('https://example.com/v/ok');
    s().submitDraft();
    expect(s().draftUrl).toBe('');
    expect(s().order).toHaveLength(1);
  });

  it('a duplicate-only draft is kept, since nothing was added', async () => {
    const { s } = await setup();
    s().addFromText('https://example.com/v/ok');
    await settle();
    s().setDraft('https://example.com/v/ok');
    s().submitDraft();
    expect(s().draftUrl).toBe('https://example.com/v/ok');
  });

  describe('missing fragments', () => {
    const GAP = 'https://example.com/v/fragment-gap';
    const argsOf = (run: ReturnType<typeof vi.spyOn>, id: string) => (run.mock.calls as [string, string[]][]).filter(([x]) => x === id).map(([, a]) => a);

    it('aborts, resumes after 30 s, 2 min and 5 min, then skips; only the final outcome reaches history', async () => {
      const { s, only, run, insert } = await setup();
      await s().updateSettings({ prefetch: false, autoSkipFragments: false });
      s().addFromText(GAP);
      await settle();
      const id = only().id;

      await vi.advanceTimersByTimeAsync(10_000);
      expect(only()).toMatchObject({ status: 'waiting-retry', autoRetry: { round: 1, fragment: 4 } });
      expect(only().autoRetry!.at! - Date.now()).toBeLessThanOrEqual(30_000);
      expect(insert).not.toHaveBeenCalled();

      await vi.runAllTimersAsync();
      expect(only()).toMatchObject({ status: 'awaiting-gap', skipMode: true, skippedFragments: [4], autoRetry: { round: 3, at: null } });
      expect(insert).not.toHaveBeenCalled();
      s().acceptGaps(id);
      expect(only()).toMatchObject({ status: 'done', incomplete: says('缺 1 个片段（约 2 秒）') });
      const runs = argsOf(run, id);
      expect(runs).toHaveLength(5);
      expect(runs.slice(0, 4).every((a) => a.includes('--abort-on-unavailable-fragments'))).toBe(true);
      expect(runs[4]).not.toContain('--abort-on-unavailable-fragments');
      await settle();
      expect(insert).toHaveBeenCalledTimes(1);
      expect(insert.mock.calls[0][0]).toMatchObject({ status: 'done' });
    });

    it('retryNow resumes at once; skipMissing switches to skip mode at once', async () => {
      const { s, only, run } = await setup();
      await s().updateSettings({ prefetch: false, autoSkipFragments: false });
      s().addFromText(GAP);
      await settle();
      const id = only().id;
      await vi.advanceTimersByTimeAsync(10_000);
      s().retryNow(id);
      expect(only().status).toBe('running');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(only()).toMatchObject({ status: 'waiting-retry', autoRetry: { round: 2 } });
      s().skipMissing(id);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(only()).toMatchObject({ status: 'awaiting-gap', skipMode: true });
      expect(argsOf(run, id)).toHaveLength(3);
    });

    it('cancel while waiting clears the timer and removes the task', async () => {
      const { s, only, run, toasts } = await setup();
      await s().updateSettings({ prefetch: false, autoSkipFragments: false });
      s().addFromText(GAP);
      await settle();
      const id = only().id;
      await vi.advanceTimersByTimeAsync(10_000);
      s().cancel(id);
      expect(s().tasks[id]).toBeUndefined();
      expect(toasts).toEqual([tr(CANCELLED_TOAST)]);
      await vi.runAllTimersAsync();
      expect(argsOf(run, id)).toHaveLength(1);
    });

    it('auto-skip (the default) skips from the first run, keeps fragments and never waits', async () => {
      const { s, only, run } = await setup();
      await s().updateSettings({ prefetch: false });
      s().addFromText(GAP);
      await settle();
      const id = only().id;
      expect(only().skipMode).toBe(true);
      await vi.runAllTimersAsync();
      expect(only()).toMatchObject({ skipMode: true, skippedFragments: [4], autoRetry: null });
      const runs = argsOf(run, id);
      expect(runs).toHaveLength(1);
      expect(runs[0]).toEqual(expect.arrayContaining(['--keep-fragments', '--fragment-retries', '3']));
      expect(runs[0]).not.toContain('--abort-on-unavailable-fragments');
    });

    it('a denied link fails at once, no auto retry', async () => {
      const { s, only, insert } = await setup();
      s().addFromText('https://example.com/v/denied');
      await settle();
      await vi.runAllTimersAsync();
      expect(only()).toMatchObject({ status: 'failed', autoRetry: null, error: { code: 'denied' } });
      expect(insert).toHaveBeenCalledTimes(1);
    });
  });

  describe('after-check', () => {
    const hls = (marker: string) => `https://cdn.example/hls/${marker}/master.m3u8`;
    const tools = (t: { toolRuns: { tool: string }[] }) => t.toolRuns.map((r) => r.tool);
    const addDirect = async (s: () => ReturnType<Awaited<ReturnType<typeof setup>>['s']>, url: string) => {
      s().addFromText(url);
      await settle();
      s().nameAllDefault();
      await vi.runAllTimersAsync();
    };

    it('skip mode with gaps waits for the user after ffprobe, keeps fragments, writes no history', async () => {
      const { s, only, insert, platform } = await setup();
      await s().updateSettings({ prefetch: false });
      s().addFromText('https://example.com/v/fragment-gap');
      await settle();
      await vi.runAllTimersAsync();
      const t = only();
      expect(t).toMatchObject({ status: 'awaiting-gap', gap: { reason: says('缺 1 个片段（约 2 秒）'), broken: false }, gapRound: 0, fragmentTotals: [10] });
      expect(tools(t)).toEqual(['ffprobe']);
      expect(insert).not.toHaveBeenCalled();
      expect(platform.files.kept.has(t.files[0])).toBe(true);
    });

    it('accepting the gaps ends as done and incomplete, drops the fragments, writes history', async () => {
      const { s, only, insert, platform } = await setup();
      await s().updateSettings({ prefetch: false });
      s().addFromText('https://example.com/v/fragment-gap');
      await settle();
      await vi.runAllTimersAsync();
      s().acceptGaps(only().id);
      await vi.runAllTimersAsync();
      expect(only()).toMatchObject({ status: 'done', incomplete: says('缺 1 个片段（约 2 秒）'), gap: null });
      expect(platform.files.kept.size).toBe(0);
      expect(insert.mock.calls.map(([r]) => r.status)).toEqual(['done']);
    });

    it('refilling reruns the same args after discarding the file; still missing asks again, healed ends clean', async () => {
      const { s, only, run, platform } = await setup();
      await s().updateSettings({ prefetch: false });
      s().addFromText('https://example.com/v/fragment-gap');
      await settle();
      await vi.runAllTimersAsync();
      const id = only().id;
      const first = (run.mock.calls as unknown as [string, string[]][]).filter(([x]) => x === id)[0][1];
      await s().fillGaps(id);
      expect(platform.files.facts.has(only().files[0] ?? '')).toBe(false);
      await vi.runAllTimersAsync();
      expect(only()).toMatchObject({ status: 'awaiting-gap', gapRound: 1 });
      const again = (run.mock.calls as unknown as [string, string[]][]).filter(([x]) => x === id).map(([, a]) => a);
      expect(again).toHaveLength(2);
      expect(again[1]).toEqual(first);

      s().addFromText('https://example.com/v/fragment-gap-heal');

      await settle();
      await vi.runAllTimersAsync();
      const healId = s().order[1];
      expect(s().tasks[healId].status).toBe('awaiting-gap');
      await s().fillGaps(healId);
      await vi.runAllTimersAsync();
      expect(s().tasks[healId]).toMatchObject({ status: 'done', incomplete: null, skippedFragments: [], gapRound: 1 });
      expect([...platform.files.kept.keys()].some((k) => k === s().tasks[healId].files[0])).toBe(false);
    });

    it('fillGaps refuses without kept fragments and leaves the task waiting', async () => {
      const { s, only, toasts, platform } = await setup();
      await s().updateSettings({ prefetch: false });
      s().addFromText('https://example.com/v/fragment-gap');
      await settle();
      await vi.runAllTimersAsync();
      platform.files.kept.clear();
      await s().fillGaps(only().id);
      expect(only().status).toBe('awaiting-gap');
      expect(toasts.some((x) => x.startsWith('没法只补缺的片段'))).toBe(true);
    });

    it('a clean HLS download is probed and passes', async () => {
      const { s, only } = await setup();
      await addDirect(s, hls('ok'));
      expect(only()).toMatchObject({ status: 'done', incomplete: null });
      expect(tools(only())).toEqual(['ffprobe']);
    });

    it('a plain link is not probed', async () => {
      const { s, only } = await setup();
      s().addFromText('https://example.com/v/ok');
      await settle();
      await vi.runAllTimersAsync();
      expect(only()).toMatchObject({ status: 'done', toolRuns: [] });
    });

    it('disguised segments: MPEG-TS inside the mp4 is remuxed, replaced and probed again', async () => {
      const { s, only, platform } = await setup();
      await addDirect(s, hls('disguised'));
      const t = only();
      expect(t).toMatchObject({ status: 'done', incomplete: null });
      expect(tools(t)).toEqual(['ffprobe', 'ffmpeg', 'ffprobe']);
      const file = t.files[0];
      expect(t.toolRuns[1].args).toEqual(['-v', 'error', '-y', '-f', 'mpegts', '-i', file, '-c', 'copy', '-f', 'mp4', `${file}.dlp-repair.tmp`]);
      expect(platform.files.facts.get(file)).toEqual({ formatName: 'mov,mp4,m4a,3gp,3g2,mj2', durationSec: 212 });
      expect(platform.files.facts.has(`${file}.dlp-repair.tmp`)).toBe(false);
    });

    it('still MPEG-TS after the remux, or unopenable: failed as broken, written to history', async () => {
      const { s, insert } = await setup();
      await addDirect(s, hls('unfixable'));
      await addDirect(s, hls('broken'));
      const [a, b] = s().order.map((id) => s().tasks[id]);
      expect(a).toMatchObject({ status: 'failed', error: { code: 'broken', message: says('重新封装后仍然不对：容器还是 MPEG-TS') } });
      expect(b).toMatchObject({ status: 'failed', error: { code: 'broken', message: says('缺的是关键片段，文件打不开') } });
      expect(insert.mock.calls.map(([r]) => r.status)).toEqual(['failed', 'failed']);
    });

    it('redownload starts an incomplete file over with --force-overwrites; a later resume drops it', async () => {
      const { s, only, run } = await setup();
      await s().updateSettings({ prefetch: false, autoSkipFragments: false });
      s().addFromText('https://example.com/v/fragment-gap');
      await settle();
      await vi.runAllTimersAsync();
      const id = only().id;
      s().acceptGaps(id);
      const before = run.mock.calls.length;
      s().redownload(id);
      expect(only()).toMatchObject({ status: 'running', skipMode: false, autoRetry: null, incomplete: null });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(only().status).toBe('waiting-retry');
      s().retryNow(id);
      const later = (run.mock.calls as unknown as [string, string[]][]).slice(before).filter(([x]) => x === id).map(([, a]) => a);
      expect(later[0]).toContain('--force-overwrites');
      expect(later[1]).not.toContain('--force-overwrites');
    });

    it('cancel during the check stops the tool and ends as cancelled', async () => {
      const { s, only, cancel, toasts } = await setup();
      s().addFromText(hls('disguised'));
      await settle();
      s().nameAllDefault();
      const id = only().id;
      for (let i = 0; i < 3000 && only()?.stage?.kind !== 'verifying'; i++) await vi.advanceTimersByTimeAsync(10);
      expect(only().stage).toEqual({ kind: 'verifying' });
      s().cancel(id);
      expect(cancel).toHaveBeenCalledWith(`${id}:check`);
      await vi.runAllTimersAsync();
      expect(s().tasks[id]).toBeUndefined();
      expect(toasts).toContain(tr(CANCELLED_TOAST));
    });
  });

  describe('live', () => {
    const LIVE = 'https://example.com/livestream-slow';

    it('frees its download slot once known live, records, then stop-and-save finishes and checks the file', async () => {
      const { s, only, run, platform } = await setup();
      await s().updateSettings({ downloadLimit: 1, prefetch: false });
      s().addFromText(LIVE);
      await settle();
      const live = only().id;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(only()).toMatchObject({ status: 'running', meta: { isLive: true }, stage: { kind: 'download', stream: 'av' } });
      expect(s().counters).toEqual({ running: 0, prefetching: 0, live: 1 });

      s().addFromText('https://example.com/v/slow');

      await settle();
      expect(s().counters).toEqual({ running: 1, prefetching: 0, live: 1 });

      const stop = vi.spyOn(platform.runner, 'stop');
      await s().stopLive(live);
      expect(stop).toHaveBeenCalledWith(live);
      for (let i = 0; i < 100 && s().tasks[live].status === 'running'; i++) await vi.advanceTimersByTimeAsync(100);
      const t = s().tasks[live];
      expect(t).toMatchObject({ status: 'done', incomplete: null });
      expect(t.toolRuns.map((r) => r.tool)).toEqual(['ffprobe']);
      expect(run.mock.calls.filter(([x]) => x === live)).toHaveLength(1);
      expect(s().counters.live).toBe(0);
    });

    it('elapsed time and size come from the ffmpeg stats lines', async () => {
      const { s, only, store } = await setup();
      await s().updateSettings({ prefetch: false });
      s().addFromText(LIVE);
      await settle();
      await vi.advanceTimersByTimeAsync(4_500);
      store.progress.sink.flush();
      expect(store.progress.store.getState().byId[only().id]).toMatchObject({ elapsed: expect.any(Number), downloaded: expect.any(Number), percent: null });
    });

    it('stopLive does nothing for a task that is not a live recording', async () => {
      const { s, platform } = await setup();
      const stop = vi.spyOn(platform.runner, 'stop');
      s().addFromText('https://example.com/v/slow');
      await settle();
      await s().stopLive(s().order[0]);
      expect(stop).not.toHaveBeenCalled();
    });
  });

  describe('new link', () => {
    const OLD = 'https://cdn.example/hls/01/master.m3u8?t=denied';
    const NEW = 'https://cdn.example/hls/01/master.m3u8?t=fresh';
    const oArg = (a: string[]) => a[a.indexOf('-o') + 1];

    it('a 403 on a signed link resumes with the new link, the same -o and the headers', async () => {
      const { s, only, run } = await setup();
      s().addFromText(OLD);
      await settle();
      s().nameAllDefault();
      await vi.runAllTimersAsync();
      const id = only().id;
      expect(only()).toMatchObject({ status: 'failed', error: { code: 'denied' } });
      s().openRelink(id);
      expect(s().relinkId).toBe(id);

      expect(s().replaceUrl(id, NEW, ['Referer:https://player.example/'])).toBeNull();
      expect(s().relinkId).toBeNull();
      expect(only()).toMatchObject({ url: NEW, status: 'running' });
      await vi.runAllTimersAsync();
      expect(only().status).toBe('done');

      const runs = (run.mock.calls as unknown as [string, string[]][]).filter(([x]) => x === id).map(([, a]) => a);
      expect(oArg(runs[1])).toBe(oArg(runs[0]));
      expect(runs[1]).toContain('--add-headers');
      expect(runs[1][runs[1].indexOf('--add-headers') + 1]).toBe('Referer:https://player.example/');
      expect(runs[1][runs[1].length - 1]).toBe(NEW);
    });

    it('an empty link keeps the old one and only adds headers; bad links and duplicates are refused', async () => {
      const { s, only } = await setup();
      s().addFromText('https://example.com/v/denied\nhttps://example.com/v/slow');
      await settle();
      await vi.advanceTimersByTimeAsync(2_000);
      const id = s().order[0];
      expect(s().tasks[id].status).toBe('failed');
      expect(tr(s().replaceUrl(id, 'ftp://x', [])!)).toMatch(/http/);
      expect(s().replaceUrl(id, 'https://example.com/v/slow', [])).toBe(DUPLICATE_TOAST);
      expect(s().tasks[id].status).toBe('failed');
      expect(s().replaceUrl(id, '  ', ['Origin:https://p.example'])).toBeNull();
      expect(s().tasks[id].url).toBe('https://example.com/v/denied');
      expect(only).toBeDefined();
    });

    it('refuses a task that has not failed', async () => {
      const { s } = await setup();
      s().addFromText('https://example.com/v/slow');
      await settle();
      expect(s().replaceUrl(s().order[0], 'https://example.com/v/x', [])).not.toBeNull();
      s().openRelink(s().order[0]);
      expect(s().relinkId).toBeNull();
    });
  });

  describe('seen before (round6 D1)', () => {
    type Ctx = Awaited<ReturnType<typeof setup>>;
    const past = async ({ platform, insert }: Ctx, o: { url: string; urlKey: string | null; extractor?: string; videoId?: string }) => {
      await platform.db.history.insert({
        kind: 'video', status: 'done', url: o.url, urlKey: o.urlKey, host: 'example.com', title: '上次的', uploader: null, thumbnail: null,
        extractor: o.extractor ?? null, videoId: o.videoId ?? null, filePath: 'D:\\V\\上次的.mp4', sizeBytes: null, presetId: 'video-best',
        listId: null, argsJson: '[]', jobJson: null, error: null, startedAt: null, finishedAt: 50,
      });
      insert.mockClear();
    };

    it('a link done before waits without starting; the query does not matter; skipping drops it quietly', async () => {
      const ctx = await setup();
      const { s, only, ran, toasts, insert } = ctx;
      await past(ctx, { url: 'https://cdn.example/v/a.mp4?t=old', urlKey: 'cdn.example/v/a.mp4' });
      await s().updateSettings({ prefetch: false });
      s().addFromText('https://cdn.example/v/a.mp4?t=new');
      await settle();
      expect(only()).toMatchObject({ status: 'awaiting-dup', seen: { past: { title: '上次的', filePath: 'D:\\V\\上次的.mp4', finishedAt: 50 }, then: 'awaiting-name' } });
      expect(s().seenQueue).toEqual([only().id]);
      expect(s().naming).toEqual([]);
      expect(ran()).toEqual([]);
      s().skipSeen(only().id);
      await vi.runAllTimersAsync();
      expect(s().order).toEqual([]);
      expect(s().seenQueue).toEqual([]);
      expect(toasts).toEqual([]);
      expect(insert).not.toHaveBeenCalled();
    });

    it('downloading again forces overwrites and goes on to naming for a direct link, or starts a plain one', async () => {
      const ctx = await setup();
      const { s, run } = ctx;
      await past(ctx, { url: 'https://cdn.example/v/a.mp4', urlKey: 'cdn.example/v/a.mp4' });
      await past(ctx, { url: 'https://example.com/v/ok', urlKey: 'example.com/v/ok' });
      await s().updateSettings({ prefetch: false });
      s().addFromText('https://cdn.example/v/a.mp4\nhttps://example.com/v/ok');
      await settle();
      const [direct, plain] = s().order;
      expect(s().seenQueue).toEqual([direct, plain]);
      s().downloadAgain(direct);
      expect(s().tasks[direct].status).toBe('awaiting-name');
      expect(s().naming).toEqual([direct]);
      s().downloadAgain(plain);
      expect(s().tasks[plain].status).toBe('running');
      expect((run.mock.calls as unknown as [string, string[]][]).find(([x]) => x === plain)![1]).toContain('--force-overwrites');
      expect(s().seenQueue).toEqual([]);
    });

    it('skipAllSeen drops every waiting one', async () => {
      const ctx = await setup();
      const { s } = ctx;
      await past(ctx, { url: 'https://example.com/v/a', urlKey: 'example.com/v/a' });
      await past(ctx, { url: 'https://example.com/v/b', urlKey: 'example.com/v/b' });
      s().addFromText('https://example.com/v/a\nhttps://example.com/v/b\nhttps://example.com/v/ok');
      await settle();
      s().skipAllSeen();
      await vi.runAllTimersAsync();
      expect(s().order.map((id) => s().tasks[id].url)).toEqual(['https://example.com/v/ok']);
    });

    it('the prefetch id catches another link to the same video before it starts; Generic ids never match', async () => {
      const ctx = await setup();
      const { s, ran } = ctx;
      await past(ctx, { url: 'https://other.example/x', urlKey: 'other.example/x', extractor: 'FakeSite', videoId: 'fake-id' });
      await past(ctx, { url: 'https://other.example/y', urlKey: 'other.example/y', extractor: 'Generic', videoId: 'fake-id' });
      await s().updateSettings({ downloadLimit: 1 });
      s().addFromText('https://example.com/v/slow\nhttps://example.com/v/fakesite\nhttps://example.com/v/ok');
      await vi.advanceTimersByTimeAsync(3000);
      const [, site, plain] = s().order;
      expect(s().tasks[site]).toMatchObject({ status: 'awaiting-dup' });
      expect(s().tasks[plain].status).not.toBe('awaiting-dup');
      expect(ran()).not.toContain(site);
    });

    it('a failed lookup does not block the download', async () => {
      const { s, only, platform, toasts } = await setup();
      vi.spyOn(platform.db.history, 'findDone').mockRejectedValue('database is locked');
      s().addFromText('https://example.com/v/ok');
      await settle();
      expect(only().status).toBe('running');
      expect(toasts).toEqual(['没能查下载历史：database is locked']);
    });
  });

  describe('direct links', () => {
    const M1 = 'https://cdn.example/hls/01/master.m3u8?t=a';
    const M2 = 'https://cdn.example/hls/02/master.m3u8?t=b';
    const oArg = (args: string[]) => args[args.indexOf('-o') + 1];

    it('wait for a name without starting; the prefetch still runs', async () => {
      const { s, ran } = await setup();
      s().addFromText(`${M1}\nhttps://example.com/v/ok`);
      await settle();
      const [direct, normal] = s().order;
      expect(s().naming).toEqual([direct]);
      expect(s().tasks[direct].status).toBe('awaiting-name');
      expect(ran()).toEqual([prefetchId(direct), prefetchId(normal), normal]);
    });

    it('a typed name becomes -o, sanitized, and the start event records those args', async () => {
      const { s, run } = await setup();
      s().addFromText(M1);
      await settle();
      const [id] = s().order;
      s().nameTask(id, '  导演访谈: 上 ');
      expect(s().naming).toEqual([]);
      expect(s().tasks[id]).toMatchObject({ status: 'running', outputName: '导演访谈_ 上' });
      const spawned = run.mock.calls.find(([x]) => x === id)![1];
      expect(oArg(spawned)).toBe('导演访谈_ 上.%(ext)s');
      expect(flatten(s().tasks[id].segments!)).toEqual(spawned);
    });

    it('the default keeps title-hash8, so two master.m3u8 get different files', async () => {
      const { s, run } = await setup();
      s().addFromText(`${M1}\n${M2}`);
      await settle();
      s().nameAllDefault();
      const outs = s().order.map((id) => oArg(run.mock.calls.find(([x]) => x === id)![1]));
      expect(outs[0]).toMatch(/^%\(title\)\.200s-[0-9a-f]{8}\.%\(ext\)s$/);
      expect(outs[0]).not.toBe(outs[1]);
      expect(s().order.map((id) => s().tasks[id].outputName)).toEqual([null, null]);
    });

    it('a name that sanitizes to nothing falls back to the default', async () => {
      const { s } = await setup();
      s().addFromText(M1);
      await settle();
      const [id] = s().order;
      s().nameTask(id, ' ... ');
      expect(s().tasks[id].outputName).toBeNull();
    });

    it('cancel drops a waiting task from the naming line', async () => {
      const { s } = await setup();
      s().addFromText(`${M1}\n${M2}`);
      await settle();
      const [a, b] = s().order;
      s().cancel(a);
      expect(s().naming).toEqual([b]);
    });

    it('nameTask ignores a task that is not waiting for a name', async () => {
      const { s, run } = await setup();
      s().addFromText('https://example.com/v/ok');
      await settle();
      const before = run.mock.calls.length;
      s().nameTask(s().order[0], 'x');
      expect(run.mock.calls.length).toBe(before);
      expect(s().tasks[s().order[0]].outputName).toBeNull();
    });
  });

  describe('pick first', () => {
    it('holds the download, prefetches without -f, and keeps no size from that -J', async () => {
      const { s, only, run, ran } = await setup();
      await s().updateSettings({ pickFirst: true });
      s().addFromText('https://example.com/v/ok');
      await settle();
      const id = only().id;
      expect(only()).toMatchObject({ status: 'awaiting-format', meta: { state: 'pending' } });
      expect(ran()).toEqual([prefetchId(id)]);
      expect(run.mock.calls[0][1]).not.toContain('-f');
      expect(s().counters).toEqual({ running: 0, prefetching: 1, live: 0 });

      await vi.runAllTimersAsync();
      expect(only()).toMatchObject({ status: 'awaiting-format', requested: null, meta: { state: 'ok', title: 'Sample Clip' } });
      expect(only().meta.sizeBytes).toBeUndefined();
      expect(ran()).toEqual([prefetchId(id)]);
    });

    it('prefetch off does not skip the prefetch', async () => {
      const { s, only, ran } = await setup();
      await s().updateSettings({ pickFirst: true, prefetch: false });
      s().addFromText('https://example.com/v/ok');
      await settle();
      expect(ran()).toEqual([prefetchId(only().id)]);
    });

    it('a failed prefetch falls back to the preset with a toast and downloads', async () => {
      const { s, only, ran, toasts } = await setup();
      await s().updateSettings({ pickFirst: true });
      s().addFromText('https://example.com/v/meta-fail');
      await settle();
      await vi.runAllTimersAsync();
      expect(toasts).toEqual(['没能读取可选规格，已按预设「视频·车机兼容」下载']);
      expect(only()).toMatchObject({ status: 'done', choice: null, meta: { state: 'ok' } });
      expect(ran()).toEqual([prefetchId(only().id), only().id]);
    });

    it('cancel while waiting: removed from the pool, gone once the prefetch has exited', async () => {
      const { s, only, ran, toasts } = await setup();
      await s().updateSettings({ pickFirst: true });
      s().addFromText('https://example.com/v/slow');
      await settle();
      const id = only().id;
      await vi.advanceTimersByTimeAsync(0);
      s().cancel(id);
      expect(s().tasks[id]?.status).toBe('cancelled');
      expect(toasts).toEqual([]);
      await vi.advanceTimersByTimeAsync(0);
      expect(s().tasks[id]).toBeUndefined();
      expect(toasts).toEqual([tr(CANCELLED_TOAST)]);
      expect(ran()).toEqual([prefetchId(id)]);
    });
  });

  it('throws before boot', () => {
    const store = createAppStore(createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light' }));
    expect(() => store.app.getState().addFromText('https://example.com/v/ok')).toThrow(/booted/);
  });
});
