import type { RunEvent } from '../../shared/events';
import type { Segment } from '../args/types';

export const DOWNLOAD_LIMIT = 2;
export const PREFETCH_LIMIT = 3;
const MAX_LIMIT = 16;

export type Settled =
  | { kind: 'exit'; code: number | null; cancelled: boolean }
  | { kind: 'error'; message: string }
  | { kind: 'removed' };

export interface PoolTask {
  id: string;
  segments: Segment[];
  /** Gets the args actually spawned, which update() may have replaced since enqueue. */
  onStart?: (segments: Segment[]) => void;
  onEvent?: (ev: RunEvent) => void;
  onSettled?: (r: Settled) => void;
}

export type RunFn = (id: string, segments: Segment[], onEvent: (ev: RunEvent) => void) => Promise<void>;
export type CancelFn = (id: string) => Promise<boolean>;

interface Entry {
  task: PoolTask;
  held: boolean;
  /** A live recording: still running, but no longer counted against the limit. */
  detached: boolean;
  spawned: boolean;
  cancelRequested: boolean;
  settled: boolean;
}

function checkLimit(n: number): number {
  if (!Number.isInteger(n) || n < 1 || n > MAX_LIMIT) throw new Error(`invalid pool limit: ${n}`);
  return n;
}

function errMessage(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message;
  return String(err);
}

export class Pool {
  private readonly queue: Entry[] = [];
  private readonly active = new Map<string, Entry>();
  private limit: number;
  private paused = false;
  private readonly run: RunFn;
  private readonly cancelFn: CancelFn;
  private readonly onChange?: () => void;
  private last = { running: 0, queued: 0, detached: 0 };
  private detachedCount = 0;

  /** onChange fires when `running` or `queued` changes, after the pool has refilled its slots. */
  constructor(limit: number, deps: { run: RunFn; cancel: CancelFn; onChange?: () => void }) {
    this.limit = checkLimit(limit);
    this.run = deps.run;
    this.cancelFn = deps.cancel;
    this.onChange = deps.onChange;
  }

  get running(): number {
    return this.active.size;
  }

  get queued(): number {
    return this.queue.length;
  }

  /** Running processes that no longer take a slot. Included in `running`. */
  get detached(): number {
    return this.detachedCount;
  }

  /** `held` enters the queue already held; a hold() after enqueue is too late when a slot is free. */
  enqueue(task: PoolTask, opts: { held?: boolean } = {}): void {
    if (this.active.has(task.id) || this.queue.some((e) => e.task.id === task.id)) {
      throw new Error(`duplicate task id: ${task.id}`);
    }
    this.queue.push({ task, held: opts.held ?? false, detached: false, spawned: false, cancelRequested: false, settled: false });
    this.pump();
  }

  cancel(id: string): void {
    const i = this.queue.findIndex((e) => e.task.id === id);
    if (i >= 0) {
      const [e] = this.queue.splice(i, 1);
      this.settle(e, { kind: 'removed' });
      return;
    }
    const e = this.active.get(id);
    if (!e || e.cancelRequested) return;
    e.cancelRequested = true;
    if (e.spawned) this.kill(id);
  }

  /** Only a queued task can be held. Returns false if it already started or is unknown. */
  hold(id: string): boolean {
    const e = this.queue.find((x) => x.task.id === id);
    if (!e) return false;
    e.held = true;
    return true;
  }

  release(id: string): void {
    const e = this.queue.find((x) => x.task.id === id);
    if (!e) return;
    e.held = false;
    this.pump();
  }

  /** Replaces the args of a task that has not started. Returns false once it has started or is unknown. */
  update(id: string, segments: Segment[]): boolean {
    const e = this.queue.find((x) => x.task.id === id);
    if (!e) return false;
    e.task = { ...e.task, segments };
    return true;
  }

  /** Frees the slot of a running task that turned out to be a live recording (round3 H1). */
  detach(id: string): void {
    const e = this.active.get(id);
    if (!e || e.detached) return;
    e.detached = true;
    this.detachedCount++;
    this.pump();
  }

  setLimit(n: number): void {
    this.limit = checkLimit(n);
    this.pump();
  }

  pause(): void {
    this.paused = true;
  }
  resume(): void {
    this.paused = false;
    this.pump();
  }

  private pump(): void {
    while (!this.paused && this.active.size - this.detachedCount < this.limit) {
      const i = this.queue.findIndex((e) => !e.held);
      if (i < 0) break;
      const [e] = this.queue.splice(i, 1);
      this.start(e);
    }
    this.notify();
  }

  private notify(): void {
    const now = { running: this.active.size, queued: this.queue.length, detached: this.detachedCount };
    if (now.running === this.last.running && now.queued === this.last.queued && now.detached === this.last.detached) return;
    this.last = now;
    this.onChange?.();
  }

  private start(e: Entry): void {
    const { task } = e;
    this.active.set(task.id, e);
    task.onStart?.(task.segments);
    let p: Promise<void>;
    try {
      p = this.run(task.id, task.segments, (ev) => this.forward(e, ev));
    } catch (err) {
      p = Promise.reject(err);
    }
    p.then(
      () => {
        e.spawned = true;
        // cancel_job finds nothing until run_job has inserted the job, so replay a cancel that came earlier.
        if (e.cancelRequested && !e.settled) this.kill(task.id);
      },
      (err) => this.settle(e, { kind: 'error', message: errMessage(err) }),
    );
  }

  private forward(e: Entry, ev: RunEvent): void {
    if (e.settled) return;
    e.task.onEvent?.(ev);
    if (ev.type === 'exit') this.settle(e, { kind: 'exit', code: ev.code, cancelled: ev.cancelled });
  }

  private kill(id: string): void {
    this.cancelFn(id).catch(() => {});
  }

  private settle(e: Entry, r: Settled): void {
    if (e.settled) return;
    e.settled = true;
    if (this.active.get(e.task.id) === e) this.active.delete(e.task.id);
    if (e.detached) this.detachedCount--;
    e.task.onSettled?.(r);
    this.pump();
  }
}
