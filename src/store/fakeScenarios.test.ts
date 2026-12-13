import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildArgs, flatten } from '../core/args/build';
import { BUILTIN_PRESETS, SCENES } from '../core/args/presets';
import type { Job, SceneId } from '../core/args/types';
import { fromJson } from '../core/meta';
import { parseLine } from '../core/runner/parse';
import { inferStage, planStages } from '../core/stage';
import { createTask, metaFromDownload, reduceTask, type Stage, type TaskEvent } from '../core/task';
import { createFakePlatform } from '../platform/fake';
import type { RunEvent } from '../shared/events';

const PATHS = { bin: 'C:\\fake\\bin', cache: 'C:\\fake\\cache', outputDir: 'D:\\Videos', archivesDir: 'C:\\fake\\archives' };
const preset = (base: SceneId) => BUILTIN_PRESETS.find((p) => p.base === base)!;

async function runToExit(args: string[]) {
  const { runner } = createFakePlatform();
  const events: RunEvent[] = [];
  await runner.run('t1', args, (ev) => events.push(ev));
  await vi.runAllTimersAsync();
  return events;
}

/** Roughly what the queue slice will do with each run event (components.md §3.4). */
async function drive(base: SceneId, url: string, extra: string[] = []) {
  const segs = buildArgs({ kind: 'single', url }, preset(base), PATHS);
  const planArgs = segs.filter((s) => s.tag === 'scene' || s.tag === 'opts').flatMap((s) => s.args);
  const args = [...flatten(segs).slice(0, -1), ...extra, url];
  let t = createTask({ id: 't1', url, presetId: base, kind: 'video', pickFirst: false, prefetch: false, plan: planStages(planArgs), now: 0 });
  const stages: Stage[] = [];
  const apply = (ev: TaskEvent) => {
    const next = reduceTask(t, ev);
    if (ev.type === 'stage' && next !== t && next.stage) stages.push(next.stage);
    t = next;
  };
  apply({ type: 'start', segments: segs, at: 1 });
  for (const ev of await runToExit(args)) {
    if (ev.type === 'exit') {
      apply({ type: 'settled', settled: { kind: 'exit', code: ev.code, cancelled: ev.cancelled }, at: 2 });
      continue;
    }
    if (ev.type !== 'line') continue;
    const line = parseLine(ev.text);
    if (ev.stream === 'stderr') apply({ type: 'stderr', line: ev.text });
    if (line.kind === 'meta') apply({ type: 'meta', meta: metaFromDownload(line.meta), source: 'download' });
    if (line.kind === 'formats') apply({ type: 'formats', requested: line.formats, plan: planStages(planArgs, line.formats) });
    if (line.kind === 'progress') apply({ type: 'progress' });
    if (line.kind === 'retry') apply({ type: 'retry', fragment: line.fragment, attempt: line.attempt, max: line.max });
    if (line.kind === 'fragment-skip') apply({ type: 'fragment-skip', index: line.index });
    if (line.kind === 'file') apply({ type: 'file', path: line.path });
    const stage = inferStage(line, { plan: t.plan, requested: t.requested });
    if (stage) apply({ type: 'stage', stage });
  }
  return { t, stages };
}

const streams = (stages: Stage[]) => stages.map((s) => (s.kind === 'download' ? s.stream : s.kind === 'postprocess' ? s.name : s.kind));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('fake download scripts through parse, stage and task', () => {
  it('video-compat: video, audio, then merge and move', async () => {
    const { t, stages } = await drive('video-compat', 'https://example.com/v/ok');
    expect(streams(stages)).toEqual(['video', 'audio', 'Merger', 'MoveFiles']);
    expect(t).toMatchObject({ status: 'done', files: ['D:\\Videos\\Sample Clip.mp4'], plan: { nodes: ['start', 'video', 'audio', 'pp', 'done'] } });
    expect(t.requested?.map((f) => f.formatId)).toEqual(['137', '140']);
    expect(t.meta).toMatchObject({ state: 'ok', title: 'Sample Clip', durationSec: 212, isLive: false });
  });

  it('music-compat: one audio stream, then extract', async () => {
    const { t, stages } = await drive('music-compat', 'https://example.com/v/ok');
    expect(streams(stages)).toEqual(['audio', 'ExtractAudio', 'MoveFiles']);
    expect(t.plan.nodes).toEqual(['start', 'audio', 'pp', 'done']);
    expect(t.files).toEqual(['D:\\Videos\\Sample Clip.m4a']);
  });

  it('retry: the retry shows, then the next progress line clears it', async () => {
    const { t } = await drive('video-best', 'https://example.com/v/retry');
    expect(t.status).toBe('done');
    expect(t.retry).toBeNull();
  });

  it('fragment-gap with abort: failed as a fragment error', async () => {
    const { t } = await drive('video-best', 'https://example.com/v/fragment-gap', ['--abort-on-unavailable-fragments']);
    expect(t).toMatchObject({ status: 'failed', error: { code: 'fragment' }, stage: { kind: 'download', stream: 'video' } });
  });

  it('fragment-gap without abort: done, with the skipped fragment recorded', async () => {
    const { t } = await drive('video-best', 'https://example.com/v/fragment-gap');
    expect(t).toMatchObject({ status: 'done', skippedFragments: [4] });
  });

  it('exists: no download, still done with the file (stage3-io.md #3, #4)', async () => {
    const { t, stages } = await drive('video-compat', 'https://example.com/v/exists');
    expect(t).toMatchObject({ status: 'done', files: ['D:\\Videos\\Sample Clip.mp4'] });
    expect(streams(stages)).toEqual(['MoveFiles']);
  });

  it.each([
    ['members-only', 'login'],
    ['removed', 'unavailable'],
    ['denied', 'denied'],
    ['offline', 'network'],
  ])('%s fails with error code %s', async (marker, code) => {
    const { t } = await drive('video-best', `https://example.com/v/${marker}`);
    expect(t).toMatchObject({ status: 'failed', error: { code } });
  });

  it('livestream: meta says live, the single stream never sees a DLP| line until the end', async () => {
    const { t } = await drive('video-best', 'https://example.com/livestream');
    expect(t).toMatchObject({ status: 'done', meta: { isLive: true, title: 'Test Pattern Live' } });
    expect(t.plan.nodes).toEqual(['start', 'av', 'done']);
  });
});

describe('fake -J through fromJson', () => {
  const prefetch = async (base: SceneId, url = 'https://example.com/v/ok', job: Partial<Job> = {}) => {
    const events = await runToExit(flatten(buildArgs({ kind: 'prefetch', url, ...job } as Job, preset(base), PATHS)));
    const stdout = events.flatMap((e) => (e.type === 'line' && e.stream === 'stdout' ? [e.text] : [])).join('\n');
    const exit = events.find((e) => e.type === 'exit');
    return { info: fromJson(stdout), exit };
  };

  it("the preset's -f decides requested formats and the size", async () => {
    const { info } = await prefetch('video-compat');
    expect(info?.requested?.map((f) => f.formatId)).toEqual(['137', '140']);
    expect(info?.meta).toMatchObject({ title: 'Sample Clip', durationSec: 212, sizeBytes: 400 * 1024 * 1024, sizeApprox: true });
    expect(info?.meta.thumbnail).toMatch(/^data:image\/svg\+xml,/);
  });

  it('a single audio format gives requested [] and its exact size', async () => {
    const { info } = await prefetch('music-compat');
    expect(info?.requested).toEqual([]);
    expect(info?.meta).toMatchObject({ sizeBytes: 10 * 1024 * 1024, sizeApprox: false });
  });

  it('the plan from -J matches the plan from DLPFMTS', async () => {
    const { info } = await prefetch('video-best');
    const { t } = await drive('video-best', 'https://example.com/v/ok');
    expect(planStages(SCENES['video-best'].args, info!.requested!)).toEqual(t.plan);
  });

  it('meta-fail: prefetch fails but the download still succeeds', async () => {
    const { info, exit } = await prefetch('video-best', 'https://example.com/v/meta-fail');
    expect(info).toBeNull();
    expect(exit).toMatchObject({ code: 1 });
    const { t } = await drive('video-best', 'https://example.com/v/meta-fail');
    expect(t.status).toBe('done');
  });

  it('a livestream -J is marked live and has no duration', async () => {
    const { info } = await prefetch('video-best', 'https://example.com/livestream');
    expect(info?.meta).toMatchObject({ isLive: true });
    expect(info?.meta.durationSec).toBeUndefined();
  });
});
