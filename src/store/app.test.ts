import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeSettings } from '../core/settings';
import { reduceChannel } from '../core/listSync';
import { type FakeOptions, createFakePlatform } from '../platform/fake';
import { createAppStore } from '.';
import { SAVE_LIVE_MS } from './slices/app';

const setup = (opts: FakeOptions = {}) => {
  const platform = createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light', ...opts });
  return { platform, store: createAppStore(platform) };
};

describe('bootstrap', () => {
  it('lands on the queue with defaults when every dependency is installed', async () => {
    const { store } = setup();
    await store.app.getState().bootstrap();
    const s = store.app.getState();
    expect(s).toMatchObject({ boot: 'ready', view: 'queue', bootError: null, resolvedSkin: 'warm' });
    expect(s.settings.videoDir).toBe('C:\\Users\\fake\\Videos');
    expect(s.paths?.bin).toMatch(/\\bin$/);
  });

  it('goes to setup when a dependency is missing', async () => {
    const { store } = setup({ scenario: 'fresh' });
    await store.app.getState().bootstrap();
    expect(store.app.getState().view).toBe('setup');
  });

  it('kills leftover processes before reading settings', async () => {
    const { platform, store } = setup();
    const order: string[] = [];
    const cancelAll = platform.runner.cancelAll;
    const getAll = platform.db.settings.getAll;
    platform.runner.cancelAll = () => (order.push('cancelAll'), cancelAll());
    platform.db.settings.getAll = () => (order.push('settings'), getAll());
    await store.app.getState().bootstrap();
    expect(order).toEqual(['cancelAll', 'settings']);
  });

  it('a failing cancelAll does not stop boot', async () => {
    const { platform, store } = setup();
    platform.runner.cancelAll = () => Promise.reject('no runner');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await store.app.getState().bootstrap();
    expect(store.app.getState().boot).toBe('ready');
    warn.mockRestore();
  });

  it('reports a failure and boots on retry', async () => {
    const { platform, store } = setup();
    const paths = platform.paths;
    platform.paths = () => Promise.reject('app_paths failed');
    await store.app.getState().bootstrap();
    expect(store.app.getState()).toMatchObject({ boot: 'error', bootError: 'app_paths failed' });
    platform.paths = paths;
    await store.app.getState().bootstrap();
    expect(store.app.getState()).toMatchObject({ boot: 'ready', bootError: null });
  });

  it('a second call while booting shares the first run', async () => {
    const { platform, store } = setup();
    const paths = vi.spyOn(platform, 'paths');
    const a = store.app.getState().bootstrap();
    const b = store.app.getState().bootstrap();
    expect(b).toBe(a);
    await a;
    expect(paths).toHaveBeenCalledTimes(1);
  });

  it('applies stored settings and sizes the pools from them', async () => {
    const { platform, store } = setup({ theme: 'dark' });
    for (const [k, v] of encodeSettings({ downloadLimit: 4, prefetchLimit: 1, skin: 'neutral' })) {
      await platform.db.settings.set(k, v);
    }
    const download = vi.spyOn(store.pools.download, 'setLimit');
    const prefetch = vi.spyOn(store.pools.prefetch, 'setLimit');
    await store.app.getState().bootstrap();
    expect(store.app.getState().settings).toMatchObject({ downloadLimit: 4, prefetchLimit: 1 });
    expect(store.app.getState().resolvedSkin).toBe('neutral');
    expect(download).toHaveBeenCalledWith(4);
    expect(prefetch).toHaveBeenCalledWith(1);
  });
});

describe('quitting with work unfinished', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  async function withTasks(text: string, ms = 0) {
    const { platform, store } = setup();
    const s = () => store.app.getState();
    await s().bootstrap();
    s().addFromText(text);
    await wait(ms);
    return { platform, store, s, one: () => s().tasks[s().order[0]] };
  }

  it('asks once and brings the window to the front; staying changes nothing', async () => {
    const { platform, s, one } = await withTasks('https://example.com/v/slow');
    platform.win.requestSystemClose();
    platform.win.requestSystemClose();
    await wait(0);
    expect(s().exiting).toBe('ask');
    expect(platform.win.calls).toEqual(['focus', 'focus']);
    s().cancelExit();
    expect(s().exiting).toBeNull();
    expect(one().status).toBe('running');
    await vi.runAllTimersAsync();
    expect(one().status).toBe('done');
    // Nothing is left now, so the next click closes at once.
    await s().requestClose();
    expect(platform.win.calls).toEqual(['focus', 'focus', 'destroy']);
  });

  it('confirming without a recording closes at once', async () => {
    const { platform, s } = await withTasks('https://example.com/v/slow');
    await s().requestClose();
    await s().confirmExit();
    expect(platform.win.calls).toEqual(['focus', 'destroy']);
  });

  it('a syncing list asks too, a check does not', async () => {
    const { platform, s, store } = await withTasks('');
    const run = (mode: 'check' | 'sync') => ({ c: reduceChannel(undefined, { type: 'wait', mode, redownload: false })! });
    store.app.setState({ channelIds: { l: ['c'] }, runs: run('sync') });
    await s().requestClose();
    expect(s().exiting).toBe('ask');
    s().cancelExit();
    store.app.setState({ runs: run('check') });
    await s().requestClose();
    expect(platform.win.calls).toEqual(['focus', 'destroy']);
  });

  it('saves a recording first, and no other task starts meanwhile', async () => {
    const { platform, s, one } = await withTasks('https://example.com/v/livestream-slow', 5000);
    await s().updateSettings({ downloadLimit: 1 });
    const id = s().order[0];
    const run = vi.spyOn(platform.runner, 'run');
    await s().requestClose();
    const closing = s().confirmExit();
    expect(s().exiting).toBe('saving');
    s().addFromText('https://example.com/v/slow');
    await wait(0);
    expect(platform.win.calls).not.toContain('destroy');
    await wait(SAVE_LIVE_MS - 1);
    await closing;
    expect(s().tasks[id].status).toBe('done');
    expect(platform.win.calls).toContain('destroy');
    expect(run.mock.calls.filter(([, , , tool]) => tool === undefined)).toEqual([]);
    expect((await platform.db.history.page({ status: 'all', source: 'all', q: '' }, null, 10)).length).toBe(1);
    expect(one()).toBeDefined();
  });

  it('gives up on a recording that does not end', async () => {
    const { platform, s } = await withTasks('https://example.com/v/livestream-slow', 5000);
    platform.runner.stop = async () => true;
    await s().requestClose();
    const closing = s().confirmExit();
    await wait(SAVE_LIVE_MS - 1);
    expect(platform.win.calls).not.toContain('destroy');
    await wait(1);
    await closing;
    expect(platform.win.calls).toContain('destroy');
  });

  it('a second confirm does not wait, and cancelling keeps the window and the pools', async () => {
    const a = await withTasks('https://example.com/v/livestream-slow', 5000);
    a.platform.runner.stop = async () => true;
    await a.s().requestClose();
    void a.s().confirmExit();
    a.s().cancelExit();
    await wait(SAVE_LIVE_MS + 1);
    expect(a.platform.win.calls).not.toContain('destroy');
    a.s().addFromText('https://example.com/v/slow');
    await wait(0);
    expect(a.s().tasks[a.s().order[1]].status).toBe('running');

    await a.s().requestClose();
    void a.s().confirmExit();
    await a.s().confirmExit();
    expect(a.platform.win.calls).toContain('destroy');
  });
});

describe('window actions', () => {
  it('reveal shows the window only once', async () => {
    const { platform, store } = setup();
    store.app.getState().reveal();
    store.app.getState().reveal();
    await Promise.resolve();
    expect(platform.win.calls).toEqual(['show']);
  });

  it('requestClose kills processes before closing', async () => {
    const { platform, store } = setup();
    const cancelAll = vi.spyOn(platform.runner, 'cancelAll');
    await store.app.getState().requestClose();
    expect(cancelAll).toHaveBeenCalled();
    expect(platform.win.calls).toEqual(['destroy']);
  });

  it('a system close runs the same shutdown, once however often it fires', async () => {
    const { platform, store } = setup();
    const prepare = vi.spyOn(store.app.getState(), 'prepareClose');
    platform.win.requestSystemClose();
    platform.win.requestSystemClose();
    await store.app.getState().requestClose();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(platform.win.calls).toEqual(['destroy']);
  });

  it('the window still closes when saving the queue fails', async () => {
    const { platform, store } = setup();
    store.app.setState({ prepareClose: () => Promise.reject(new Error('disk full')) });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cancelAll = vi.spyOn(platform.runner, 'cancelAll');
    await store.app.getState().requestClose();
    expect(cancelAll).toHaveBeenCalled();
    expect(platform.win.calls).toEqual(['destroy']);
  });
});
