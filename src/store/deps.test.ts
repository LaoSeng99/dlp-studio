import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { says } from '../i18n/says';
import { CHECK_EVERY_MS, tileProgress } from '../core/deps';
import type { PoolTask } from '../core/runner/pool';
import { needsSetup } from '../core/view';
import { createFakePlatform } from '../platform/fake';
import type { DepEvent, Release, RunEvent } from '../shared/events';
import { createAppStore } from '.';
import { DEPS } from './slices/deps';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

const setup = (scenario: string | null) => {
  const platform = createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light', scenario });
  return { platform, store: createAppStore(platform) };
};

describe('deps slice', () => {
  it('setup-error: boot lands on setup, installs all three in parallel, deno fails, retry finishes setup', async () => {
    const { platform, store } = setup('setup-error');
    const install = vi.spyOn(platform.deps, 'install');
    await store.app.getState().bootstrap();
    const s = () => store.app.getState();

    expect(s().view).toBe('setup');
    expect(install.mock.calls.map(([d]) => d)).toEqual(DEPS);
    expect(DEPS.map((d) => s().deps[d].tile.kind)).toEqual(['resolving', 'resolving', 'resolving']);

    await vi.advanceTimersByTimeAsync(50 + 30 * 10);
    expect(DEPS.map((d) => s().deps[d].tile.kind)).toEqual(['downloading', 'downloading', 'downloading']);

    await vi.runAllTimersAsync();
    expect(s().deps['yt-dlp'].tile).toEqual({ kind: 'done', tag: '2026.12.01' });
    expect(s().deps.ffmpeg.status?.installed).toBe(true);
    const deno = s().deps.deno;
    expect(deno.tile).toMatchObject({ kind: 'error', message: says(/网络超时/) });
    expect(tileProgress(deno.tile)).toBeCloseTo(0.22);
    expect(deno.status?.installed).toBe(false);

    const retry = s().retry('deno');
    expect(s().deps.deno.tile.kind).toBe('resolving');
    await vi.runAllTimersAsync();
    await retry;
    expect(s().deps.deno.tile).toEqual({ kind: 'done', tag: 'v2.6.0' });
    expect(needsSetup(DEPS.map((d) => s().deps[d].status!))).toBe(false);
    expect(await platform.deps.status()).toEqual(DEPS.map((d) => s().deps[d].status));
  });

  it('boot with everything installed shows done tiles and installs nothing', async () => {
    const { platform, store } = setup(null);
    const install = vi.spyOn(platform.deps, 'install');
    await store.app.getState().bootstrap();
    await store.app.getState().installMissing();
    expect(install).not.toHaveBeenCalled();
    expect(store.app.getState().deps.deno.tile).toEqual({ kind: 'done', tag: 'v2.6.0' });
  });

  it('retry during an install joins it instead of starting another', async () => {
    const { platform, store } = setup('fresh');
    const install = vi.spyOn(platform.deps, 'install');
    await store.app.getState().bootstrap();
    const again = store.app.getState().retry('ffmpeg');
    const missing = store.app.getState().installMissing();
    expect(install).toHaveBeenCalledTimes(3);
    await vi.runAllTimersAsync();
    await Promise.all([again, missing]);
    expect(store.app.getState().deps.ffmpeg.tile.kind).toBe('done');
  });

  it('a late event from a failed attempt does not move the retry', async () => {
    const { platform, store } = setup(null);
    const emit: Array<(e: DepEvent) => void> = [];
    const pending: Array<{ resolve(r: Release): void; reject(e: unknown): void }> = [];
    platform.deps.install = (_dep, onEvent) => {
      emit.push(onEvent);
      return new Promise((resolve, reject) => pending.push({ resolve, reject }));
    };
    const s = () => store.app.getState();

    const first = s().retry('deno');
    pending[0].reject('offline');
    await first;
    expect(s().deps.deno.tile.kind).toBe('error');

    void s().retry('deno');
    emit[0]({ type: 'progress', downloaded: 9, total: 10 });
    expect(s().deps.deno.tile).toEqual({ kind: 'resolving' });
    emit[1]({ type: 'progress', downloaded: 1, total: 10 });
    expect(s().deps.deno.tile).toMatchObject({ kind: 'downloading', downloaded: 1 });
  });

  it('retry resolves to undefined, not the internal success flag', async () => {
    const { store } = setup(null);
    const p = store.app.getState().retry('deno');
    await vi.runAllTimersAsync();
    await expect(p).resolves.toBeUndefined();
  });

  it('an install that throws synchronously still ends in an error tile and can be retried', async () => {
    const { platform, store } = setup(null);
    platform.deps.install = () => {
      throw new Error('invoke missing');
    };
    await store.app.getState().retry('yt-dlp');
    expect(store.app.getState().deps['yt-dlp'].tile).toMatchObject({ kind: 'error', message: 'invoke missing' });
    const install = vi.fn(() => Promise.reject('again'));
    platform.deps.install = install;
    await store.app.getState().retry('yt-dlp');
    expect(install).toHaveBeenCalledTimes(1);
  });
});

describe('update check', () => {
  const NOW = 1_765_600_000_000;
  beforeEach(() => vi.spyOn(Date, 'now').mockReturnValue(NOW));
  afterEach(() => vi.restoreAllMocks());

  it('boot finds an update quietly, lights the state and clears the stamp so the next boot checks again', async () => {
    const { platform, store } = setup('update');
    await platform.db.settings.set('lastDepsCheck', JSON.stringify(NOW - CHECK_EVERY_MS));
    await store.app.getState().bootstrap();
    await vi.waitFor(() => expect(store.app.getState().updateState).toBe('available'));
    const s = store.app.getState();
    expect(s.deps['yt-dlp'].latest?.tag).toBe('2026.12.01');
    expect(s.toast).toBeNull();
    await vi.waitFor(async () => expect((await platform.db.settings.getAll()).lastDepsCheck).toBe('null'));
  });

  it('boot with nothing new stamps the time', async () => {
    const { platform, store } = setup(null);
    await store.app.getState().bootstrap();
    await vi.waitFor(() => expect(store.app.getState().updateState).toBe('latest'));
    expect(store.app.getState().settings.lastDepsCheck).toBe(NOW);
    await vi.waitFor(async () => expect((await platform.db.settings.getAll()).lastDepsCheck).toBe(String(NOW)));
  });

  it('boot within a day of the last check does not ask', async () => {
    const { platform, store } = setup('update');
    await platform.db.settings.set('lastDepsCheck', JSON.stringify(NOW - 1000));
    const latest = vi.spyOn(platform.deps, 'latest');
    await store.app.getState().bootstrap();
    expect(latest).not.toHaveBeenCalled();
    expect(store.app.getState().updateState).toBe('unknown');
  });

  it('a manual check that fails says so and keeps the previous state', async () => {
    const { platform, store } = setup(null);
    await platform.db.settings.set('lastDepsCheck', JSON.stringify(NOW));
    await store.app.getState().bootstrap();
    platform.deps.latest = () => Promise.reject('GitHub API rate limit hit (403 Forbidden), try again later');
    await store.app.getState().checkUpdates();
    expect(store.app.getState()).toMatchObject({ updateState: 'unknown', toast: { text: expect.stringContaining('限制了次数') } });
  });

  it('a manual check with nothing new tells the user', async () => {
    const { platform, store } = setup(null);
    await platform.db.settings.set('lastDepsCheck', JSON.stringify(NOW));
    await store.app.getState().bootstrap();
    await store.app.getState().checkUpdates();
    expect(store.app.getState().toast?.text).toContain('已是最新版本');
  });
});

describe('new version of the app', () => {
  const NOW = 1_765_600_000_000;
  beforeEach(() => vi.spyOn(Date, 'now').mockReturnValue(NOW));
  afterEach(() => vi.restoreAllMocks());

  it('boot finds it, and asks again next time so the dot survives a restart', async () => {
    const { platform, store } = setup('app-update');
    await platform.db.settings.set('lastAppCheck', JSON.stringify(NOW - CHECK_EVERY_MS));
    await store.app.getState().bootstrap();
    await vi.waitFor(() => expect(store.app.getState().appUpdate).toBe('v0.2.0'));
    expect(store.app.getState()).toMatchObject({ appVersion: '0.1.0', checkingApp: false, toast: null, settings: { lastAppCheck: null } });
    store.app.getState().openReleases();
    expect(platform.app.opened).toBe(1);
  });

  it('boot within a day of the last check does not ask', async () => {
    const { platform, store } = setup(null);
    await platform.db.settings.set('lastAppCheck', JSON.stringify(NOW - 1000));
    const latest = vi.spyOn(platform.app, 'latest');
    await store.app.getState().bootstrap();
    expect(latest).not.toHaveBeenCalled();
  });

  it('asked by hand, it answers: up to date, no release yet, no network', async () => {
    const { platform, store } = setup(null);
    await platform.db.settings.set('lastAppCheck', JSON.stringify(NOW - 1000));
    await store.app.getState().bootstrap();
    const ask = async (release: typeof platform.app.release) => {
      platform.app.release = release;
      await store.app.getState().checkApp();
      return store.app.getState().toast?.text;
    };
    expect(await ask('v0.1.0')).toBe('dlp-studio 已是最新版本（0.1.0）');
    expect(store.app.getState().settings.lastAppCheck).toBe(NOW);
    expect(await ask(null)).toBe('dlp-studio 已是最新版本（0.1.0）');
    expect(await ask(() => Promise.reject('cannot reach GitHub: dns'))).toContain('连不上 GitHub');
    expect(store.app.getState()).toMatchObject({ appUpdate: null, checkingApp: false });
  });
});

describe('update', () => {
  const task = (id: string): PoolTask => ({ id, segments: [{ tag: 'url', args: ['https://example.com/v'] }] });

  async function busy(scenario: string) {
    const { platform, store } = setup(scenario);
    await platform.db.settings.set('lastDepsCheck', JSON.stringify(Date.now()));
    const emits = new Map<string, (ev: RunEvent) => void>();
    const started: string[] = [];
    platform.runner.run = async (id, _args, onEvent) => {
      started.push(id);
      emits.set(id, onEvent);
    };
    await store.app.getState().bootstrap();
    const exit = (id: string) => emits.get(id)!({ type: 'exit', code: 0, cancelled: false });
    const toasts: string[] = [];
    store.app.subscribe((st, prev) => st.toast && st.toast !== prev.toast && toasts.push(st.toast.text));
    return { platform, store, started, exit, toasts };
  }

  it('waits for running processes with both pools paused, installs, then resumes', async () => {
    const { platform, store, started, exit, toasts } = await busy('update');
    const install = vi.spyOn(platform.deps, 'install');
    const { download, prefetch } = store.pools;
    download.setLimit(1);
    download.enqueue(task('a'));
    prefetch.enqueue(task('p:prefetch'));
    const s = () => store.app.getState();

    const done = s().update('yt-dlp');
    await vi.waitFor(() => expect(s().updateState).toBe('blocked'));
    download.enqueue(task('b'));
    exit('a');
    await Promise.resolve();
    expect(started).toEqual(['a', 'p:prefetch']);
    expect(install).not.toHaveBeenCalled();

    exit('p:prefetch');
    await vi.waitFor(() => expect(s().updateState).toBe('updating'));
    expect(install).toHaveBeenCalledWith('yt-dlp', expect.any(Function));
    await vi.runAllTimersAsync();
    await done;

    expect(s().updateState).toBe('latest');
    expect(s().deps['yt-dlp'].status?.version?.tag).toBe('2026.12.01');
    expect(toasts).toEqual(['yt-dlp 已更新到 2026.12.01']);
    expect(started).toEqual(['a', 'p:prefetch', 'b']);
  });

  it('with nothing running it goes straight to updating', async () => {
    const { store } = await busy('update');
    const seen: string[] = [];
    store.app.subscribe((st) => seen[seen.length - 1] !== st.updateState && seen.push(st.updateState));
    const done = store.app.getState().update('yt-dlp');
    await vi.runAllTimersAsync();
    await done;
    expect(seen).not.toContain('blocked');
    expect(seen).toContain('updating');
  });

  it('a failed install keeps the update available, says why and resumes the pools', async () => {
    const { platform, store, started } = await busy('update');
    platform.deps.install = () => Promise.reject('digest mismatch');
    const done = store.app.getState().update('yt-dlp');
    store.pools.download.enqueue(task('c'));
    await done;
    expect(store.app.getState()).toMatchObject({ updateState: 'available', toast: { text: expect.stringContaining('digest mismatch') } });
    expect(started).toContain('c');
  });

  it('a second update call shares the first', async () => {
    const { platform, store } = await busy('update');
    const install = vi.spyOn(platform.deps, 'install');
    const a = store.app.getState().update('yt-dlp');
    const b = store.app.getState().update('yt-dlp');
    expect(b).toBe(a);
    await vi.runAllTimersAsync();
    await a;
    expect(install).toHaveBeenCalledTimes(1);
  });
});
