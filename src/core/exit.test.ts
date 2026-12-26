import { describe, expect, it } from 'vitest';
import { tr } from '../i18n';
import { exitState, isLiveRun, isRecording, unfinishedWork } from './exit';
import { reduceChannel } from './listSync';
import { createTask, type Task } from './task';

const task = (id: string, p: Partial<Task>): Task => ({
  ...createTask({ id, url: `https://example.com/${id}`, presetId: 'video-best', kind: 'video', pickFirst: false, prefetch: false, plan: { nodes: ['start', 'av', 'done'], ppLabel: '' }, now: 0 }),
  ...p,
});
const live = (id: string, p: Partial<Task> = {}) =>
  task(id, { status: 'running', stage: { kind: 'download', stream: 'av' }, meta: { state: 'ok', isLive: true }, ...p });
const byId = (...ts: Task[]) => Object.fromEntries(ts.map((t) => [t.id, t]));

describe('unfinishedWork', () => {
  it('lists recordings first and leaves out finished tasks', () => {
    const tasks = byId(task('a', { status: 'running' }), task('b', { status: 'done' }), live('c'), task('d', { status: 'failed' }), task('e', { status: 'awaiting-gap' }));
    expect(unfinishedWork(tasks, ['a', 'b', 'c', 'd', 'e'], {}, {})).toEqual({ taskIds: ['c', 'a', 'e'], listIds: [] });
  });

  it('counts a list being synced, not one being checked', () => {
    const sync = reduceChannel(undefined, { type: 'wait', mode: 'sync', redownload: false })!;
    const check = reduceChannel(undefined, { type: 'wait', mode: 'check', redownload: false })!;
    const done = reduceChannel(sync, { type: 'done' })!;
    const work = unfinishedWork({}, [], { l1: ['c1', 'c2'], l2: ['c3'], l3: ['c4'], l4: [] }, { c1: done, c2: sync, c3: check, c4: done });
    expect(work.listIds).toEqual(['l1']);
  });
});

describe('recording', () => {
  it('ends when the file is being finished, but the run is still live', () => {
    const wrapping = live('a', { stage: { kind: 'postprocess', name: 'Merger' } });
    expect(isRecording(live('b'))).toBe(true);
    expect(isRecording(wrapping)).toBe(false);
    expect(isLiveRun(wrapping)).toBe(true);
    expect(isLiveRun(undefined)).toBe(false);
  });
});

describe('exitState', () => {
  it.each<[Task, { percent: number | null; elapsed?: number } | undefined, string]>([
    [task('a', { status: 'running', stage: { kind: 'download', stream: 'av' } }), { percent: 82.7 }, '下载中 82%'],
    [task('a', { status: 'running', stage: { kind: 'download', stream: 'av' } }), undefined, '下载中…'],
    [task('a', { status: 'running', stage: { kind: 'starting' } }), undefined, '正在启动…'],
    [task('a', { status: 'running', stage: { kind: 'postprocess', name: 'Merger' } }), undefined, '合并中…'],
    [task('a', { status: 'running', stage: { kind: 'verifying' } }), undefined, '检查中…'],
    [live('a'), { percent: null, elapsed: 75 }, '录制中 1:15'],
    [task('a', { status: 'queued' }), undefined, '排队中'],
    [task('a', { status: 'waiting-retry' }), undefined, '等待重试'],
    [task('a', { status: 'awaiting-format' }), undefined, '等你选规格'],
    [task('a', { status: 'awaiting-name' }), undefined, '等你命名'],
    [task('a', { status: 'awaiting-dup' }), undefined, '等你决定'],
  ])('%#', (t, p, text) => {
    expect(tr(exitState(t, p))).toBe(text);
  });
});
