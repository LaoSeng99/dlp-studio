import { describe, expect, it } from 'vitest';
import { tr } from '../i18n';
import { says } from '../i18n/says';
import { SCENES } from './args/presets';
import type { SceneId } from './args/types';
import { parseLine, type RequestedFormat } from './runner/parse';
import { inferStage, planStages, postprocessLabel, timelineState, type StagePlan } from './stage';

const fmt = (formatId: string, vcodec: string | null, acodec: string | null): RequestedFormat => ({
  formatId, vcodec, acodec, sizeBytes: null, sizeApprox: false,
});
const progress = (id: string, filename = 'D:\\out\\Clip.f0.mp4', percent: number | null = 10) =>
  parseLine(`DLP|${id}|${JSON.stringify({ status: 'downloading', downloaded_bytes: 1, _percent: percent, filename })}`);

describe('planStages', () => {
  it.each<[SceneId, string[], string]>([
    ['music-compat', ['start', 'audio', 'pp', 'done'], '转换'],
    ['music-best', ['start', 'audio', 'pp', 'done'], '转换'],
    ['video-compat', ['start', 'video', 'audio', 'pp', 'done'], '合并'],
    ['video-best', ['start', 'video', 'audio', 'pp', 'done'], '合并'],
    ['video-recode', ['start', 'video', 'audio', 'pp', 'done'], '转码'],
  ])('%s guesses from its scene args', (id, nodes, label) => {
    expect(planStages(SCENES[id].args)).toEqual({ nodes, ppLabel: says(label) });
  });

  it('a single-file format has one av node and no pp unless an option adds one', () => {
    expect(planStages(['-f', 'best']).nodes).toEqual(['start', 'av', 'done']);
    expect(planStages(['-f', 'best', '--embed-metadata'])).toEqual({ nodes: ['start', 'av', 'pp', 'done'], ppLabel: says('处理') });
  });

  it('only the first -f alternative decides the guess', () => {
    expect(planStages(['-f', 'best/bv+ba']).nodes).toEqual(['start', 'av', 'done']);
  });

  it('DLPFMTS [] means the fallback single file was picked', () => {
    expect(planStages(SCENES['video-compat'].args, []).nodes).toEqual(['start', 'av', 'done']);
  });

  it('requested formats decide the streams; codecs missing on HLS fall back to position', () => {
    const dash = [fmt('0', 'avc1.64001f', 'none'), fmt('1', 'none', 'mp4a.40.2')];
    expect(planStages(['-f', 'bv+ba'], dash).nodes).toEqual(['start', 'video', 'audio', 'pp', 'done']);
    const hls = [fmt('hls-720', null, null), fmt('hls-audio', null, null)];
    expect(planStages(['-f', 'bv+ba'], hls).nodes).toEqual(['start', 'video', 'audio', 'pp', 'done']);
  });

  it('-x always plans one audio node', () => {
    expect(planStages(SCENES['music-best'].args, [fmt('251', 'none', 'opus')]).nodes).toEqual(['start', 'audio', 'pp', 'done']);
  });
});

describe('inferStage', () => {
  const dash = [fmt('0', 'avc1.64001f', 'none'), fmt('1', 'none', 'mp4a.40.2')];
  const split = planStages(['-f', 'bv+ba'], dash);

  it('tells video from audio by format id against DLPFMTS (stage3-io.md #2)', () => {
    expect(inferStage(progress('0'), { plan: split, requested: dash })).toEqual({ kind: 'download', stream: 'video' });
    expect(inferStage(progress('1'), { plan: split, requested: dash })).toEqual({ kind: 'download', stream: 'audio' });
  });

  it('HLS with no codecs goes by position', () => {
    const hls = [fmt('hls-1', null, null), fmt('hls-a', null, null)];
    const plan = planStages(['-f', 'bv+ba'], hls);
    expect(inferStage(progress('hls-a'), { plan, requested: hls })).toEqual({ kind: 'download', stream: 'audio' });
  });

  it('an unknown format id or a side file says nothing', () => {
    expect(inferStage(progress('NA'), { plan: split, requested: dash })).toBeNull();
    expect(inferStage(progress('0', 'D:\\out\\Clip.en.vtt'), { plan: split, requested: dash })).toBeNull();
    expect(inferStage(progress('0', 'D:\\out\\Clip.webp'), { plan: split, requested: dash })).toBeNull();
  });

  it('a single stream takes any progress line, percent null included', () => {
    const plan = planStages(['-f', 'best'], []);
    expect(inferStage(progress('NA', 'D:\\out\\a.mp4', null), { plan, requested: [] })).toEqual({ kind: 'download', stream: 'av' });
    const music = planStages(SCENES['music-compat'].args, []);
    expect(inferStage(progress('140'), { plan: music, requested: null })).toEqual({ kind: 'download', stream: 'audio' });
  });

  it('two planned streams with no DLPFMTS yet cannot tell which one', () => {
    expect(inferStage(progress('0'), { plan: split, requested: null })).toBeNull();
  });

  it('postprocess started moves to pp; finished and other lines say nothing', () => {
    const ctx = { plan: split, requested: dash };
    expect(inferStage(parseLine('DLPPP|{"status":"started","postprocessor":"Merger"}'), ctx)).toEqual({ kind: 'postprocess', name: 'Merger' });
    expect(inferStage(parseLine('DLPPP|{"status":"finished","postprocessor":"Merger"}'), ctx)).toBeNull();
    expect(inferStage(parseLine('[download] Destination: x'), ctx)).toBeNull();
  });
});

describe('postprocessLabel', () => {
  it.each([
    ['Merger', '合并'],
    ['ExtractAudio', '转换'],
    ['Metadata', '写元数据'],
    ['FFmpegMetadata', '写元数据'],
    ['EmbedThumbnail', '嵌入封面'],
    ['MoveFiles', '收尾'],
    ['FixupM3u8', '修复'],
    ['SomethingNew', 'SomethingNew'],
  ])('%s -> %s', (name, label) => {
    expect(tr(postprocessLabel(name))).toBe(`${label}中…`);
  });
});

describe('timelineState', () => {
  const plan: StagePlan = { nodes: ['start', 'video', 'audio', 'pp', 'done'], ppLabel: '合并' };

  it('nothing lit while queued; everything past when done', () => {
    expect(timelineState(plan, null, 'queued')).toEqual({ cur: -1, past: 0, error: false });
    expect(timelineState(plan, { kind: 'postprocess', name: 'Merger' }, 'done')).toEqual({ cur: -1, past: 5, error: false });
  });

  it('running lights the current node', () => {
    expect(timelineState(plan, { kind: 'download', stream: 'audio' }, 'running')).toEqual({ cur: 2, past: 2, error: false });
  });

  it('failed keeps the node where it stopped, in error', () => {
    expect(timelineState(plan, { kind: 'download', stream: 'video' }, 'failed')).toEqual({ cur: 1, past: 1, error: true });
    expect(timelineState(plan, null, 'failed')).toEqual({ cur: 0, past: 0, error: true });
  });
});
