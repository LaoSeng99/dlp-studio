import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FLUSH_MS, type ProgressSnap, createProgress } from './progress';

const snap = (percent: number): ProgressSnap => ({ percent, downloaded: null, total: null, speed: null, eta: null });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('progress store', () => {
  it('merges a burst of pushes into one notification per window', () => {
    const { store, sink } = createProgress();
    const seen = vi.fn();
    store.subscribe(seen);
    for (let i = 1; i <= 10; i++) {
      sink.push('a', snap(i));
      vi.advanceTimersByTime(9);
    }
    expect(seen).not.toHaveBeenCalled();
    vi.advanceTimersByTime(FLUSH_MS);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(store.getState().byId.a.percent).toBe(10);
  });

  it('keeps no timer while idle', () => {
    const { sink } = createProgress();
    expect(vi.getTimerCount()).toBe(0);
    sink.push('a', snap(1));
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(FLUSH_MS);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('settle drops the id at once, buffered value included, and keeps the others', () => {
    const { store, sink } = createProgress();
    sink.push('a', snap(1));
    sink.push('b', snap(2));
    vi.advanceTimersByTime(FLUSH_MS);
    sink.push('a', snap(50));
    sink.push('b', snap(60));
    const seen = vi.fn();
    store.subscribe(seen);
    sink.settle('a');
    expect(seen).toHaveBeenCalledTimes(1);
    expect(store.getState().byId).toEqual({ b: snap(60) });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('settling an unknown id does not notify', () => {
    const { store, sink } = createProgress();
    const seen = vi.fn();
    store.subscribe(seen);
    sink.settle('nope');
    expect(seen).not.toHaveBeenCalled();
  });
});
