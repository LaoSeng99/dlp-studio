import { describe, expect, it } from 'vitest';
import { tr } from '../i18n';
import { badgeCount, cardSubtitle, nodeLabel, pillsOf, presetFromPill, queuePosition, queueSections } from './queue';
import { planStages } from './stage';
import { createTask, type Task, type TaskStatus } from './task';

const PLAN = planStages(['-f', 'bv+ba']);
const make = (id: string, status: TaskStatus, o: Partial<Task> = {}): Task => ({
  ...createTask({ id, url: `https://example.com/${id}`, presetId: 'video-best', kind: 'video', pickFirst: false, prefetch: true, plan: PLAN, now: 0 }),
  status,
  ...o,
});
const byId = (...ts: Task[]) => Object.fromEntries(ts.map((t) => [t.id, t]));

describe('queueSections', () => {
  it('running first, then waiting for a pick, then queued; finished in paste order; cancelled nowhere', () => {
    const tasks = byId(make('a', 'queued'), make('b', 'done'), make('c', 'running'), make('d', 'awaiting-format'), make('e', 'failed'), make('f', 'cancelled'), make('g', 'running'));
    expect(queueSections(tasks, ['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toEqual({ active: ['c', 'g', 'd', 'a'], finished: ['b', 'e'] });
  });

  it('skips ids missing from tasks', () => {
    expect(queueSections({}, ['x'])).toEqual({ active: [], finished: [] });
  });
});

describe('badgeCount', () => {
  it('counts tasks on their way, not ones waiting for an answer, finished, or off screen', () => {
    const tasks = byId(make('a', 'running'), make('b', 'queued'), make('c', 'waiting-retry'), make('d', 'awaiting-dup'), make('e', 'awaiting-gap'), make('f', 'done'), make('g', 'cancelled'), make('h', 'queued'));
    expect(badgeCount(tasks, ['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe(3);
  });
});

describe('queuePosition', () => {
  const tasks = byId(make('a', 'running'), make('b', 'queued'), make('c', 'awaiting-format'), make('d', 'queued'));
  const order = ['a', 'b', 'c', 'd'];

  it('counts only queued tasks', () => {
    expect(queuePosition(tasks, order, 'b')).toBe(1);
    expect(queuePosition(tasks, order, 'd')).toBe(2);
  });

  it('null when not queued', () => {
    expect(queuePosition(tasks, order, 'a')).toBeNull();
    expect(queuePosition(tasks, order, 'c')).toBeNull();
  });
});

describe('pills', () => {
  it('only the 2×2 presets light pills', () => {
    expect(pillsOf('music-best')).toEqual({ kind: 'music', qual: 'best' });
    expect(pillsOf('video-recode')).toBeNull();
    expect(pillsOf('my-1')).toBeNull();
  });

  it('a click keeps the other half; from recode the other half is video and compat', () => {
    expect(presetFromPill('video-best', 'video-best', { kind: 'music' })).toBe('music-best');
    expect(presetFromPill('music-compat', 'music-compat', { qual: 'best' })).toBe('music-best');
    expect(presetFromPill('video-recode', 'video-recode', { qual: 'best' })).toBe('video-best');
    expect(presetFromPill('my-1', 'music-best', { kind: 'video' })).toBe('video-compat');
  });
});

describe('cardSubtitle', () => {
  it('waits while the prefetch has no title yet', () => {
    expect(cardSubtitle(make('a', 'queued')).map(tr).join(' · ')).toBe('正在获取标题和时长…');
  });

  it('host, duration and size, approximate sizes marked', () => {
    const t = make('a', 'queued', { meta: { state: 'ok', title: 'x', durationSec: 654, sizeBytes: 301 * 1024 ** 2, sizeApprox: true } });
    expect(cardSubtitle(t).map(tr).join(' · ')).toBe('example.com · 10:54 · 约 301 MB');
  });

  it('leaves out what is unknown', () => {
    expect(cardSubtitle(make('a', 'running', { meta: { state: 'failed' } })).map(tr).join(' · ')).toBe('example.com');
  });
});

describe('nodeLabel', () => {
  it('pp takes the plan label', () => {
    expect(PLAN.nodes.map((n) => tr(nodeLabel(n, PLAN)))).toEqual(['解析', '视频', '音频', '合并', '完成']);
  });
});
