import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tileProgress } from '../core/deps';
import { needsSetup } from '../core/view';
import { createFakePlatform } from '../platform/fake';
import type { DepEvent, Release } from '../shared/events';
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
    expect(deno.tile).toMatchObject({ kind: 'error', message: expect.stringContaining('timed out') });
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
