import initSqlJs from 'sql.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFakePlatform } from '../platform/fake';
import { createAppStore } from '.';

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

async function setup() {
  const platform = createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light' });
  const store = createAppStore(platform);
  await store.app.getState().bootstrap();
  const run = vi.spyOn(platform.runner, 'run');
  const s = () => store.app.getState();
  const load = async () => {
    const p = Promise.all([s().loadExtractors(), s().loadExtractors()]);
    await vi.runAllTimersAsync();
    await p;
  };
  return { s, run, load, store };
}

it('asks yt-dlp once per version, isolated and outside the pools', async () => {
  const { s, run, load, store } = await setup();
  await load();
  await load();
  expect(run).toHaveBeenCalledTimes(1);
  expect(run.mock.calls[0][1]).toContain('--ignore-config');
  expect(s().extractors!.list.length).toBeGreaterThan(100);
  expect(s().extractors!.list.some((e) => e.broken)).toBe(true);

  const { deps } = s();
  const y = deps['yt-dlp'];
  store.app.setState({ deps: { ...deps, 'yt-dlp': { ...y, status: { ...y.status!, version: { ...y.status!.version!, tag: 'newer' } } } } });
  await load();
  expect(run).toHaveBeenCalledTimes(2);
  expect(s().extractors!.version).toBe('newer');
});

it('a failure shows why and the next try can succeed', async () => {
  const { s, run, load } = await setup();
  run.mockImplementationOnce(async (_id, _args, on) => {
    on({ type: 'line', stream: 'stderr', text: 'ERROR: broken install' });
    on({ type: 'exit', code: 1, cancelled: false });
  });
  await load();
  expect(s().extractors).toBeNull();
  expect(s().extractorsError).toBe('ERROR: broken install');
  await load();
  expect(s().extractorsError).toBeNull();
  expect(s().extractors).not.toBeNull();
});
