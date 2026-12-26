import { describe, expect, it } from 'vitest';
import { says } from '../i18n/says';
import type { DownloadMeta } from './runner/parse';
import type { StagePlan } from './stage';
import { autoRetryDelays, createTask, metaFromDownload, reduceTask, retryPlan, STDERR_TAIL, type Task, type TaskEvent } from './task';

const PLAN: StagePlan = { nodes: ['start', 'video', 'audio', 'pp', 'done'], ppLabel: '合并' };
const SEGS = [{ tag: 'url' as const, args: ['https://example.com/v'] }];

const make = (o: Partial<Parameters<typeof createTask>[0]> = {}) =>
  createTask({ id: 't1', url: 'https://Example.com/v', presetId: 'video-compat', kind: 'video', pickFirst: false, prefetch: false, plan: PLAN, now: 100, ...o });

const run = (t: Task, evs: TaskEvent[]) => evs.reduce(reduceTask, t);
const started = (o?: Partial<Parameters<typeof createTask>[0]>) => reduceTask(make(o), { type: 'start', segments: SEGS, at: 200 });
const exit = (code: number | null, cancelled = false): TaskEvent => ({ type: 'settled', settled: { kind: 'exit', code, cancelled }, at: 900 });

const finished = (o?: Partial<Parameters<typeof createTask>[0]>) => run(started(o), [{ type: 'file', path: 'D:\\out\\v.mp4' }, exit(0)]);

describe('createTask', () => {
  it('starts queued with meta off when neither prefetch nor pick-first is on', () => {
    const t = make();
    expect(t).toMatchObject({ status: 'queued', host: 'example.com', meta: { state: 'off' }, stage: null, addedAt: 100 });
  });

  it('pick-first waits for a format and needs meta', () => {
    expect(make({ pickFirst: true })).toMatchObject({ status: 'awaiting-format', meta: { state: 'pending' } });
    expect(make({ prefetch: true }).meta.state).toBe('pending');
  });
});

describe('planned', () => {
  const OTHER = [{ tag: 'url' as const, args: ['https://example.com/w'] }];

  it('records the args of a task not yet spawned, in every waiting state', () => {
    expect(reduceTask(make(), { type: 'planned', segments: SEGS }).segments).toBe(SEGS);
    expect(reduceTask(make({ pickFirst: true }), { type: 'planned', segments: SEGS }).segments).toBe(SEGS);
    expect(reduceTask(make({ direct: true }), { type: 'planned', segments: SEGS }).segments).toBe(SEGS);
  });

  it('never rewrites what was spawned', () => {
    const t = started();
    expect(reduceTask(t, { type: 'planned', segments: OTHER })).toBe(t);
    const done = run(t, [{ type: 'file', path: 'D:\\out\\v.mp4' }, exit(0)]);
    expect(reduceTask(done, { type: 'planned', segments: OTHER })).toBe(done);
  });
});

describe('start', () => {
  it('moves queued to running at the starting stage', () => {
    expect(started()).toMatchObject({ status: 'running', stage: { kind: 'starting' }, segments: SEGS, startedAt: 200 });
  });

  it('is ignored while awaiting a format', () => {
    const t = make({ pickFirst: true });
    expect(reduceTask(t, { type: 'start', segments: SEGS, at: 1 })).toBe(t);
  });
});

describe('awaiting-gap', () => {
  const gap = (broken: boolean): TaskEvent => ({ type: 'verified', result: { ok: 'gap', reason: '缺 2 个片段', broken }, at: 500 });

  it('waits after the check; accepting makes it done and incomplete, or failed when it does not open', () => {
    const waiting = reduceTask(started({ skipMode: true }), gap(false));
    expect(waiting).toMatchObject({ status: 'awaiting-gap', gap: { reason: '缺 2 个片段', broken: false } });
    expect(reduceTask(waiting, { type: 'gap-accepted', at: 600 })).toMatchObject({ status: 'done', incomplete: '缺 2 个片段', gap: null, finishedAt: 600 });
    const broken = reduceTask(started({ skipMode: true }), gap(true));
    expect(reduceTask(broken, { type: 'gap-accepted', at: 600 })).toMatchObject({ status: 'failed', error: { code: 'broken', message: '缺 2 个片段' } });
  });

  it('a refill requeue counts the round and keeps skip mode; a fresh one resets both from the event', () => {
    const waiting = reduceTask(started({ skipMode: true }), gap(false));
    const refill = reduceTask(waiting, { type: 'requeue' });
    expect(refill).toMatchObject({ status: 'queued', gap: null, gapRound: 1, skipMode: true, fragmentTotals: [] });
    const done = reduceTask(refill, { type: 'gap-accepted', at: 1 });
    expect(done).toBe(refill);
  });
});

describe('settled', () => {
  it('exit 0 is done', () => {
    expect(finished()).toMatchObject({ status: 'done', error: null, finishedAt: 900 });
  });

  it('exit 0 without a file is failed', () => {
    expect(reduceTask(started(), exit(0))).toMatchObject({ status: 'failed', error: { code: 'empty' }, finishedAt: 900 });
  });

  it('exit 0 with cancelled is cancelled', () => {
    expect(reduceTask(started(), exit(0, true)).status).toBe('cancelled');
  });

  it('removed from the pool queue is cancelled', () => {
    expect(reduceTask(make(), { type: 'settled', settled: { kind: 'removed' }, at: 5 }).status).toBe('cancelled');
  });

  it('non-zero exit is failed with a humanized error from stderr', () => {
    const t = run(started(), [
      { type: 'stderr', line: 'ERROR: ' },
      { type: 'stderr', line: 'Giving up after 1 retries' },
      { type: 'stderr', line: 'ERROR: fragment 3 not found, unable to continue' },
      exit(1),
    ]);
    expect(t.status).toBe('failed');
    expect(t.error?.code).toBe('fragment');
  });

  it('null exit code is failed', () => {
    expect(reduceTask(started(), exit(null)).status).toBe('failed');
  });

  it('a spawn error is failed', () => {
    const t = reduceTask(started(), { type: 'settled', settled: { kind: 'error', message: 'not found' }, at: 3 });
    expect(t).toMatchObject({ status: 'failed', error: { code: 'spawn', message: says('无法启动：not found') } });
  });

  it('a second settled after a finish is ignored', () => {
    const cancelled = reduceTask(started(), exit(1, true));
    expect(reduceTask(cancelled, exit(0))).toBe(cancelled);
    const done = finished();
    expect(reduceTask(done, exit(1))).toBe(done);
  });

  it('file already on disk: no download, DLPFILE still arrives, exit 0 is done (stage3-io.md #3, #4)', () => {
    const t = run(started(), [
      { type: 'stage', stage: { kind: 'postprocess', name: 'MoveFiles' } },
      { type: 'file', path: 'D:\\out\\v.mp4' },
      exit(0),
    ]);
    expect(t).toMatchObject({ status: 'done', files: ['D:\\out\\v.mp4'] });
  });

  it('clears a pending retry', () => {
    const t = run(started(), [{ type: 'retry', fragment: 3, attempt: 1, max: 10 }, exit(1)]);
    expect(t.retry).toBeNull();
  });
});

describe('meta', () => {
  const dl: DownloadMeta = {
    id: 'abc', title: 'From download', durationSec: 12, sizeBytes: 500, sizeApprox: true, uploader: null,
    thumbnail: null, extractor: 'Generic', webpageUrl: null, isLive: false, formatId: '0', vcodec: null, acodec: null,
  };

  it('maps a DLPMETA line, dropping nulls', () => {
    expect(metaFromDownload(dl)).toEqual({
      title: 'From download', durationSec: 12, sizeBytes: 500, sizeApprox: true, extractor: 'Generic', videoId: 'abc', isLive: false,
    });
  });

  it('first value wins per field; later sources only fill gaps', () => {
    const t = run(make({ prefetch: true }), [
      { type: 'meta', meta: { title: 'From prefetch', sizeBytes: 900, sizeApprox: false }, source: 'prefetch' },
      { type: 'meta', meta: metaFromDownload(dl), source: 'download' },
    ]);
    expect(t.meta).toEqual({
      state: 'ok', title: 'From prefetch', sizeBytes: 900, sizeApprox: false, durationSec: 12, extractor: 'Generic', videoId: 'abc', isLive: false,
    });
  });

  it('download meta turns off to ok', () => {
    expect(reduceTask(started(), { type: 'meta', meta: { title: 'x' }, source: 'download' }).meta.state).toBe('ok');
  });

  it('still lands after the task finished', () => {
    const done = finished({ prefetch: true });
    expect(reduceTask(done, { type: 'meta', meta: { title: 'late' }, source: 'prefetch' }).meta.title).toBe('late');
  });

  it('nothing new returns the same reference', () => {
    const t = reduceTask(make(), { type: 'meta', meta: { title: 'x' }, source: 'download' });
    expect(reduceTask(t, { type: 'meta', meta: { title: 'y' }, source: 'download' })).toBe(t);
  });

  it('meta-failed only moves pending; a download that already filled meta stays ok', () => {
    expect(reduceTask(make({ prefetch: true }), { type: 'meta-failed' }).meta.state).toBe('failed');
    const off = make();
    expect(reduceTask(off, { type: 'meta-failed' })).toBe(off);
    const ok = run(make({ prefetch: true }), [{ type: 'meta', meta: { title: 'x' }, source: 'download' }, { type: 'meta-failed' }]);
    expect(ok.meta.state).toBe('ok');
  });

  it('after a failed prefetch the download meta still fills in', () => {
    const t = run(started({ prefetch: true }), [{ type: 'meta-failed' }, { type: 'meta', meta: { title: 'x' }, source: 'download' }]);
    expect(t.meta).toEqual({ state: 'ok', title: 'x' });
  });
});

describe('choose', () => {
  const choice = { video: '137', audio: '140', container: 'mp4' as const, audioOut: 'keep' as const, rec: 0, label: '1080p' };
  const plan: StagePlan = { nodes: ['start', 'av', 'done'], ppLabel: '' };
  const ev: Extract<TaskEvent, { type: 'choose' }> = { type: 'choose', choice, plan, kind: 'music', requested: [], sizeBytes: 7 };

  it('turns awaiting-format into queued with the new plan', () => {
    expect(reduceTask(make({ pickFirst: true }), ev)).toMatchObject({ status: 'queued', choice, plan });
  });

  it("replaces the size and streams of the preset's pick, also with an unknown size", () => {
    const t = run(make(), [{ type: 'meta', meta: { title: 'x', sizeBytes: 99 }, source: 'prefetch' }]);
    expect(reduceTask(t, ev)).toMatchObject({ kind: 'music', requested: [], meta: { title: 'x', sizeBytes: 7, sizeApprox: true } });
    expect(reduceTask(t, { ...ev, sizeBytes: null }).meta.sizeBytes).toBeUndefined();
  });

  it('a pick that is gone at download time says so', () => {
    const t = run(reduceTask(make(), ev), [
      { type: 'start', segments: SEGS, at: 1 },
      { type: 'stderr', line: 'ERROR: [x] y: Requested format is not available. Use --list-formats' },
      { type: 'settled', settled: { kind: 'exit', code: 1, cancelled: false }, at: 2 },
    ]);
    expect(t.error).toMatchObject({ code: 'format', message: says(/选的规格已经没有了/) });
  });

  it('is ignored once running', () => {
    const t = started();
    expect(reduceTask(t, ev)).toBe(t);
  });
});

describe('use-preset', () => {
  it('turns awaiting-format into queued and keeps choice null', () => {
    expect(reduceTask(make({ pickFirst: true }), { type: 'use-preset' })).toMatchObject({ status: 'queued', choice: null });
  });

  it('does nothing in any other status', () => {
    const q = make();
    expect(reduceTask(q, { type: 'use-preset' })).toBe(q);
    const r = started();
    expect(reduceTask(r, { type: 'use-preset' })).toBe(r);
  });
});

describe('formats', () => {
  const requested = [{ formatId: '18', vcodec: 'avc1', acodec: 'mp4a', sizeBytes: null, sizeApprox: false }];
  const plan: StagePlan = { nodes: ['start', 'av', 'done'], ppLabel: '处理' };

  it('replaces requested and plan until the task finishes; requeue forgets them', () => {
    const t = reduceTask(started(), { type: 'formats', requested, plan });
    expect(t).toMatchObject({ requested, plan });
    const failed = reduceTask(t, exit(1));
    expect(reduceTask(failed, { type: 'formats', requested: [], plan: PLAN })).toBe(failed);
    expect(reduceTask(failed, { type: 'requeue' }).requested).toBeNull();
  });
});

describe('stage', () => {
  const dl = (stream: 'video' | 'audio' | 'av'): TaskEvent => ({ type: 'stage', stage: { kind: 'download', stream } });
  const pp = (name: string): TaskEvent => ({ type: 'stage', stage: { kind: 'postprocess', name } });

  it('only moves forward along the plan', () => {
    const t = run(started(), [dl('video'), dl('audio')]);
    expect(t.stage).toEqual({ kind: 'download', stream: 'audio' });
    expect(reduceTask(t, dl('video'))).toBe(t);
    expect(reduceTask(t, { type: 'stage', stage: { kind: 'starting' } })).toBe(t);
  });

  it('a second postprocessor swaps the name at the same node', () => {
    const t = run(started(), [pp('Merger'), pp('MoveFiles')]);
    expect(t.stage).toEqual({ kind: 'postprocess', name: 'MoveFiles' });
    expect(reduceTask(t, pp('MoveFiles'))).toBe(t);
  });

  it('ignores a node the plan does not have, and anything outside running', () => {
    const t = started();
    expect(reduceTask(t, dl('av'))).toBe(t);
    const q = make();
    expect(reduceTask(q, dl('video'))).toBe(q);
  });
});

describe('retry, skip, file, stderr', () => {
  it('a progress line clears the retry; without one it is a no-op', () => {
    const t = reduceTask(started(), { type: 'retry', fragment: 3, attempt: 2, max: 10 });
    expect(t.retry).toEqual({ fragment: 3, attempt: 2, max: 10 });
    const cleared = reduceTask(t, { type: 'progress' });
    expect(cleared.retry).toBeNull();
    expect(reduceTask(cleared, { type: 'progress' })).toBe(cleared);
  });

  it('records each skipped fragment and file once', () => {
    const t = run(started(), [
      { type: 'fragment-skip', index: 3 },
      { type: 'fragment-skip', index: 3 },
      { type: 'file', path: 'a.mp4' },
      { type: 'file', path: 'a.mp4' },
    ]);
    expect(t.skippedFragments).toEqual([3]);
    expect(t.files).toEqual(['a.mp4']);
  });

  it(`keeps only the last ${STDERR_TAIL} stderr lines`, () => {
    const lines = Array.from({ length: STDERR_TAIL + 5 }, (_, i): TaskEvent => ({ type: 'stderr', line: `l${i}` }));
    const t = run(started(), lines);
    expect(t.stderrTail).toHaveLength(STDERR_TAIL);
    expect(t.stderrTail[0]).toBe('l5');
  });
});

describe('requeue', () => {
  it('resets the run but keeps meta and the plan', () => {
    const failed = run(started(), [
      { type: 'meta', meta: { title: 'x' }, source: 'download' },
      { type: 'fragment-skip', index: 1 },
      { type: 'stderr', line: 'ERROR: boom' },
      exit(1),
    ]);
    const t = reduceTask(failed, { type: 'requeue' });
    expect(t).toMatchObject({ status: 'queued', stage: null, error: null, files: [], stderrTail: [], skippedFragments: [], plan: PLAN });
    expect(t.meta.title).toBe('x');
    expect(t.finishedAt).toBeUndefined();
  });

  it('is ignored for done and running tasks', () => {
    const done = finished();
    expect(reduceTask(done, { type: 'requeue' })).toBe(done);
    const r = started();
    expect(reduceTask(r, { type: 'requeue' })).toBe(r);
  });
});

describe('auto retry', () => {
  const ABORT = ['ERROR: ', 'Giving up after 10 retries', 'ERROR: fragment 3 not found, unable to continue'];
  const fragFail = (t: Task = started()) => run(t, [...ABORT.map((line): TaskEvent => ({ type: 'stderr', line })), exit(1)]);

  it('a fragment abort resumes three times with growing delays, then skips', () => {
    let t = fragFail();
    for (let round = 1; round <= 3; round++) {
      expect(retryPlan(t)).toEqual({ kind: 'resume', round, delayMs: autoRetryDelays.ms[round - 1], fragment: 3 });
      t = reduceTask(t, { type: 'auto-retry', round, at: 5000, fragment: 3 });
      expect(t).toMatchObject({ status: 'waiting-retry', autoRetry: { round, at: 5000 } });
      t = run(t, [{ type: 'requeue' }, { type: 'start', segments: SEGS, at: 1 }]);
      expect(t.autoRetry).toEqual({ round, at: null, fragment: 3 });
      t = fragFail(t);
    }
    expect(retryPlan(t)).toEqual({ kind: 'skip' });
    t = run(t, [{ type: 'requeue', skipMode: true }, { type: 'start', segments: SEGS, at: 1 }]);
    expect(t.skipMode).toBe(true);
    expect(retryPlan(fragFail(t))).toBeNull();
  });

  it('a .part-Frag error retries once on a single connection', () => {
    const t = run(started(), [{ type: 'stderr', line: 'ERROR: unable to open for writing: [Errno 2] x.part-Frag12' }, exit(1)]);
    expect(retryPlan(t)).toEqual({ kind: 'single-conn' });
    const again = run(t, [{ type: 'requeue', singleConn: true }, { type: 'start', segments: SEGS, at: 1 }, ...[{ type: 'stderr', line: 'ERROR: x.part-Frag12' } as TaskEvent], exit(1)]);
    expect(retryPlan(again)).toBeNull();
  });

  it('denied, other errors and anything not failed get no plan', () => {
    expect(retryPlan(run(started(), [{ type: 'stderr', line: 'ERROR: HTTP Error 403: Forbidden' }, exit(1)]))).toBeNull();
    expect(retryPlan(started())).toBeNull();
    expect(retryPlan(finished())).toBeNull();
  });

  it('auto-retry applies only to a failed task; cancel while waiting ends as cancelled', () => {
    const q = make();
    expect(reduceTask(q, { type: 'auto-retry', round: 1, at: 1, fragment: null })).toBe(q);
    const waiting = reduceTask(fragFail(), { type: 'auto-retry', round: 1, at: 1, fragment: 3 });
    expect(reduceTask(waiting, { type: 'settled', settled: { kind: 'removed' }, at: 2 }).status).toBe('cancelled');
  });
});