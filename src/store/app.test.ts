import initSqlJs from 'sql.js';
import { describe, expect, it, vi } from 'vitest';
import { encodeSettings } from '../core/settings';
import { type FakeOptions, createFakePlatform } from '../platform/fake';
import { createAppStore } from '.';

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
