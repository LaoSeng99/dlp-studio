import { describe, expect, it, vi } from 'vitest';
import type { Segment } from '../args/types';
import { Pool, type PoolTask, type Settled } from './pool';
import type { RunEvent } from '../../shared/events';

const SEGS: Segment[] = [{ tag: 'url', args: ['https://example.com/v'] }];
const flush = () => new Promise((r) => setTimeout(r, 0));

interface Call {
  emit: (ev: RunEvent) => void;
  resolve: () => void;
  reject: (err: unknown) => void;
}

function fake() {
  const calls = new Map<string, Call>();
  const run = vi.fn(
    (id: string, _s: Segment[], emit: (ev: RunEvent) => void) =>
      new Promise<void>((resolve, reject) => {
        calls.set(id, { emit, resolve, reject });
      }),
  );
  const cancel = vi.fn(async (_id: string) => true);
  const started = () => run.mock.calls.map((c) => c[0]);
  const exit = (id: string, code = 0, cancelled = false) =>
    calls.get(id)!.emit({ type: 'exit', code, cancelled });
  return { run, cancel, calls, started, exit };
}

function task(id: string, settled?: Settled[]): PoolTask {
  return { id, segments: SEGS, onSettled: (r) => settled?.push(r) };
}

describe('Pool', () => {
  it('starts up to the limit and fills the slot when one exits', () => {
    const f = fake();
    const pool = new Pool(2, f);
    ['a', 'b', 'c'].forEach((id) => pool.enqueue(task(id)));
    expect(f.started()).toEqual(['a', 'b']);
    expect(pool.running).toBe(2);
    expect(pool.queued).toBe(1);

    f.exit('a');
    expect(f.started()).toEqual(['a', 'b', 'c']);
    expect(pool.queued).toBe(0);
  });

  it('two pools do not share slots; prefetch ids need their own suffix', () => {
    const f = fake();
    const downloads = new Pool(1, f);
    const prefetch = new Pool(1, f);
    downloads.enqueue(task('a'));
    prefetch.enqueue(task('a:prefetch'));
    expect(f.started()).toEqual(['a', 'a:prefetch']);
  });

  it('forwards events and settles once with the exit result', () => {
    const f = fake();
    const events: RunEvent[] = [];
    const settled: Settled[] = [];
    const pool = new Pool(1, f);
    pool.enqueue({ ...task('a', settled), onEvent: (ev) => events.push(ev) });
    f.calls.get('a')!.emit({ type: 'line', stream: 'stdout', text: 'hi' });
    f.exit('a', 1);
    f.exit('a', 1);
    expect(events).toEqual([
      { type: 'line', stream: 'stdout', text: 'hi' },
      { type: 'exit', code: 1, cancelled: false },
    ]);
    expect(settled).toEqual([{ kind: 'exit', code: 1, cancelled: false }]);
  });

  it('skips a held task and starts it after release', () => {
    const f = fake();
    const pool = new Pool(1, f);
    pool.enqueue(task('a'));
    pool.enqueue(task('b'));
    pool.enqueue(task('c'));
    expect(pool.hold('b')).toBe(true);
    f.exit('a');
    expect(f.started()).toEqual(['a', 'c']);

    pool.release('b');
    expect(f.started()).toEqual(['a', 'c']);
    f.exit('c');
    expect(f.started()).toEqual(['a', 'c', 'b']);
  });

  it('a released task keeps its place ahead of later ones', () => {
    const f = fake();
    const pool = new Pool(1, f);
    pool.enqueue(task('a'));
    pool.enqueue(task('b'));
    pool.hold('b');
    pool.enqueue(task('c'));
    pool.release('b');
    f.exit('a');
    expect(f.started()).toEqual(['a', 'b']);
  });

  it('enqueue held: never starts even with a free slot, until released', () => {
    const f = fake();
    const pool = new Pool(2, f);
    pool.enqueue(task('a'), { held: true });
    pool.enqueue(task('b'));
    expect(f.started()).toEqual(['b']);
    expect(pool.queued).toBe(1);
    pool.release('a');
    expect(f.started()).toEqual(['b', 'a']);
  });

  it('update swaps the args of a waiting task; a started one keeps its own', () => {
    const f = fake();
    const pool = new Pool(1, f);
    const other: Segment[] = [{ tag: 'url', args: ['https://example.com/other'] }];
    pool.enqueue(task('a'));
    pool.enqueue(task('b'), { held: true });
    expect(pool.update('a', other)).toBe(false);
    expect(pool.update('b', other)).toBe(true);
    expect(pool.update('missing', other)).toBe(false);
    pool.release('b');
    f.exit('a');
    expect(f.run.mock.calls.map((c) => c[1])).toEqual([SEGS, other]);
  });

  it('detach frees the slot but still counts the process as running', () => {
    const f = fake();
    const changes = vi.fn();
    const pool = new Pool(1, { ...f, onChange: changes });
    pool.enqueue(task('live'));
    pool.enqueue(task('b'));
    expect(f.started()).toEqual(['live']);
    changes.mockClear();
    pool.detach('live');
    expect(f.started()).toEqual(['live', 'b']);
    expect([pool.running, pool.detached]).toEqual([2, 1]);
    expect(changes).toHaveBeenCalled();
    pool.detach('live');
    expect(pool.detached).toBe(1);

    f.exit('live');
    expect([pool.running, pool.detached]).toEqual([1, 0]);
    pool.enqueue(task('c'));
    expect(f.started()).toEqual(['live', 'b']);
  });

  it('cannot hold a task that already started', () => {
    const f = fake();
    const pool = new Pool(1, f);
    pool.enqueue(task('a'));
    expect(pool.hold('a')).toBe(false);
    expect(pool.hold('missing')).toBe(false);
  });

  it('cancelling a queued task removes it without spawning', () => {
    const f = fake();
    const settled: Settled[] = [];
    const pool = new Pool(1, f);
    pool.enqueue(task('a'));
    pool.enqueue(task('b', settled));
    pool.cancel('b');
    expect(settled).toEqual([{ kind: 'removed' }]);
    f.exit('a');
    expect(f.started()).toEqual(['a']);
    expect(f.cancel).not.toHaveBeenCalled();
  });

  it('cancelling a running task calls cancelJob once', async () => {
    const f = fake();
    const pool = new Pool(1, f);
    pool.enqueue(task('a'));
    f.calls.get('a')!.resolve();
    await flush();
    pool.cancel('a');
    pool.cancel('a');
    expect(f.cancel).toHaveBeenCalledTimes(1);
    expect(f.cancel).toHaveBeenCalledWith('a');
  });

  it('replays a cancel that arrived before run_job returned', async () => {
    const f = fake();
    const pool = new Pool(1, f);
    pool.enqueue(task('a'));
    pool.cancel('a');
    expect(f.cancel).not.toHaveBeenCalled();
    f.calls.get('a')!.resolve();
    await flush();
    expect(f.cancel).toHaveBeenCalledWith('a');
  });

  it('a rejected start settles as error and frees the slot', async () => {
    const f = fake();
    const settled: Settled[] = [];
    const pool = new Pool(1, f);
    pool.enqueue(task('a', settled));
    pool.enqueue(task('b'));
    f.calls.get('a')!.reject('dependencies are being updated');
    await flush();
    expect(settled).toEqual([{ kind: 'error', message: 'dependencies are being updated' }]);
    expect(f.started()).toEqual(['a', 'b']);
  });

  it('a synchronous throw from run is treated like a rejection', async () => {
    const settled: Settled[] = [];
    const run = vi.fn(() => {
      throw new Error('boom');
    });
    const pool = new Pool(1, { run, cancel: vi.fn(async () => true) });
    pool.enqueue(task('a', settled));
    await flush();
    expect(settled).toEqual([{ kind: 'error', message: 'boom' }]);
    expect(pool.running).toBe(0);
  });

  it('exit before run_job resolves settles once and does not cancel', async () => {
    const f = fake();
    const settled: Settled[] = [];
    const pool = new Pool(1, f);
    pool.enqueue(task('a', settled));
    pool.enqueue(task('b'));
    pool.cancel('a');
    f.exit('a', 0, true);
    f.calls.get('a')!.resolve();
    await flush();
    expect(settled).toEqual([{ kind: 'exit', code: 0, cancelled: true }]);
    expect(f.cancel).not.toHaveBeenCalled();
    expect(f.started()).toEqual(['a', 'b']);
    expect(pool.running).toBe(1);
  });

  it('a task can be re-enqueued with the same id from onSettled', () => {
    const f = fake();
    const pool = new Pool(1, f);
    pool.enqueue({ ...task('a'), onSettled: () => pool.enqueue(task('a')) });
    f.exit('a', 1);
    expect(f.started()).toEqual(['a', 'a']);
  });

  it('raising the limit fills slots now; lowering it keeps running tasks', () => {
    const f = fake();
    const pool = new Pool(1, f);
    ['a', 'b', 'c', 'd'].forEach((id) => pool.enqueue(task(id)));
    pool.setLimit(3);
    expect(f.started()).toEqual(['a', 'b', 'c']);

    pool.setLimit(1);
    expect(f.cancel).not.toHaveBeenCalled();
    f.exit('a');
    f.exit('b');
    expect(f.started()).toEqual(['a', 'b', 'c']);
    f.exit('c');
    expect(f.started()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('pause stops new starts and resume fills slots', () => {
    const f = fake();
    const pool = new Pool(1, f);
    pool.enqueue(task('a'));
    pool.pause();
    pool.enqueue(task('b'));
    f.exit('a');
    expect(f.started()).toEqual(['a']);
    expect(pool.running).toBe(0);
    expect(pool.queued).toBe(1);

    pool.resume();
    expect(f.started()).toEqual(['a', 'b']);
  });

  it('rejects duplicate ids and invalid limits', () => {
    const f = fake();
    const pool = new Pool(1, f);
    pool.enqueue(task('a'));
    pool.enqueue(task('b'));
    expect(() => pool.enqueue(task('a'))).toThrow(/duplicate/);
    expect(() => pool.enqueue(task('b'))).toThrow(/duplicate/);
    for (const n of [0, 17, 1.5, NaN]) {
      expect(() => new Pool(n, f)).toThrow(/invalid pool limit/);
      expect(() => pool.setLimit(n)).toThrow(/invalid pool limit/);
    }
  });
});

describe('Pool onChange', () => {
  function watched(limit: number) {
    const f = fake();
    const seen: string[] = [];
    const pool: Pool = new Pool(limit, { ...f, onChange: () => seen.push(`${pool.running}/${pool.queued}`) });
    return { f, pool, seen };
  }

  it('reports running/queued after each change', () => {
    const { f, pool, seen } = watched(1);
    pool.enqueue(task('a'));
    pool.enqueue(task('b'));
    f.exit('a');
    f.exit('b');
    expect(seen).toEqual(['1/0', '1/1', '1/0', '0/0']);
  });

  it('a slot refilled in the same settle never reports a transient zero', () => {
    const { f, pool, seen } = watched(1);
    pool.enqueue(task('a'));
    pool.enqueue(task('b'));
    seen.length = 0;
    f.exit('a');
    expect(seen).toEqual(['1/0']);
  });

  it('stays quiet when the counts do not move', () => {
    const { pool, seen } = watched(1);
    pool.enqueue(task('a'));
    pool.enqueue(task('b'));
    seen.length = 0;
    pool.hold('b');
    pool.cancel('a');
    pool.setLimit(1);
    pool.pause();
    pool.resume();
    expect(seen).toEqual([]);
  });

  it('removing a queued task and a failed spawn both report', async () => {
    const { f, pool, seen } = watched(1);
    pool.enqueue(task('a'));
    pool.enqueue(task('b'));
    pool.cancel('b');
    f.calls.get('a')!.reject('not found');
    await flush();
    expect(seen).toEqual(['1/0', '1/1', '1/0', '0/0']);
  });

  it('paused with tasks waiting reports zero running', () => {
    const { f, pool, seen } = watched(1);
    pool.enqueue(task('a'));
    pool.pause();
    pool.enqueue(task('b'));
    f.exit('a');
    expect(seen[seen.length - 1]).toBe('0/1');
  });
});
