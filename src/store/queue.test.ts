import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import type { PoolTask } from '../core/runner/pool';
import { createFakePlatform } from '../platform/fake';
import type { RunEvent } from '../shared/events';
import { createAppStore } from '.';

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const platform = createFakePlatform({ sqlJs: () => initSqlJs(), theme: 'light' });
  const emits = new Map<string, (ev: RunEvent) => void>();
  platform.runner.run = async (id, _args, onEvent) => void emits.set(id, onEvent);
  const store = createAppStore(platform);
  const exit = (id: string) => emits.get(id)!({ type: 'exit', code: 0, cancelled: false });
  const task = (id: string): PoolTask => ({ id, segments: [{ tag: 'url', args: ['https://example.com/v'] }] });
  return { store, exit, task };
}

describe('counters', () => {
  it('follow the running count of each pool', () => {
    const { store, exit, task } = setup();
    const counters = () => store.app.getState().counters;
    expect(counters()).toEqual({ running: 0, prefetching: 0, live: 0 });

    store.pools.download.enqueue(task('a'));
    store.pools.prefetch.enqueue(task('a:prefetch'));
    expect(counters()).toEqual({ running: 1, prefetching: 1, live: 0 });

    exit('a:prefetch');
    expect(counters()).toEqual({ running: 1, prefetching: 0, live: 0 });
  });

  it('a queued task changes nothing, so the state keeps its reference', () => {
    const { store, task } = setup();
    store.pools.download.setLimit(1);
    store.pools.download.enqueue(task('a'));
    const before = store.app.getState();
    store.pools.download.enqueue(task('b'));
    expect(store.app.getState()).toBe(before);
  });
});

describe('waitIdle', () => {
  it('resolves at once when nothing runs', async () => {
    const { store } = setup();
    await expect(store.waitIdle()).resolves.toBeUndefined();
  });

  it('pause, then wait: resolves when the last process exits, with tasks still queued', async () => {
    const { store, exit, task } = setup();
    const { download, prefetch } = store.pools;
    download.setLimit(1);
    download.enqueue(task('a'));
    download.enqueue(task('b'));
    prefetch.enqueue(task('c:prefetch'));
    download.pause();
    prefetch.pause();

    let done = false;
    const p = store.waitIdle().then(() => (done = true));
    exit('a');
    await flush();
    expect(done).toBe(false);

    exit('c:prefetch');
    await p;
    expect(download.queued).toBe(1);
  });

  it('without pausing, a refilled slot keeps it waiting', async () => {
    const { store, exit, task } = setup();
    store.pools.download.setLimit(1);
    store.pools.download.enqueue(task('a'));
    store.pools.download.enqueue(task('b'));
    let done = false;
    store.waitIdle().then(() => (done = true));
    exit('a');
    await flush();
    expect(done).toBe(false);
    exit('b');
    await flush();
    expect(done).toBe(true);
  });
});
