import { describe, expect, it } from 'vitest';
import { says } from '../i18n/says';
import { planStages } from './stage';
import { createTask } from './task';
import { judge, needsVerify, parseProbe, probeArgs, repairArgs } from './verify';

const MP4 = 'mov,mp4,m4a,3gp,3g2,mj2';
const ok = (durationSec: number, formatName = MP4) => ({ formatName, durationSec });
const base = { file: 'D:\\V\\a.mp4', expectedSec: 60, skipped: 0, repaired: false };

describe('parseProbe', () => {
  it('reads ffprobe json; duration comes as a string', () => {
    expect(parseProbe('{"format": {"format_name": "mpegts", "duration": "90034.900000"}}')).toEqual({ formatName: 'mpegts', durationSec: 90034.9 });
  });

  it.each(['', 'not json', '{}', '{"format":{"format_name":"mp4"}}', '{"format":{"duration":"N/A","format_name":"mp4"}}'])('null for %j', (s) => {
    expect(parseProbe(s)).toBeNull();
  });
});

describe('judge', () => {
  it('cannot open: broken', () => {
    expect(judge(null, base)).toEqual({ kind: 'broken', message: says('缺的是关键片段，文件打不开') });
  });

  it('MPEG-TS inside an .mp4, or far too long: repair once, then broken', () => {
    expect(judge(ok(60, 'mpegts'), base)).toEqual({ kind: 'repair' });
    expect(judge(ok(90034.9), base)).toEqual({ kind: 'repair' });
    expect(judge(ok(60, 'mpegts'), { ...base, repaired: true })).toEqual({ kind: 'broken', message: says('重新封装后仍然不对：容器还是 MPEG-TS') });
    expect(judge(ok(90034.9), { ...base, repaired: true }).kind).toBe('broken');
  });

  it('a real .ts file is fine as MPEG-TS', () => {
    expect(judge(ok(60, 'mpegts'), { ...base, file: 'D:\\V\\a.ts' })).toEqual({ kind: 'ok' });
  });

  it('skipped fragments or 2+ seconds short: incomplete', () => {
    expect(judge(ok(58), { ...base, skipped: 1 })).toEqual({ kind: 'incomplete', reason: says('缺 1 个片段（约 2 秒）') });
    expect(judge(ok(60), { ...base, skipped: 2 })).toEqual({ kind: 'incomplete', reason: says('缺 2 个片段') });
    expect(judge(ok(55), base)).toEqual({ kind: 'incomplete', reason: says('比预期短 5 秒') });
    expect(judge(ok(58.5), base)).toEqual({ kind: 'ok' });
  });

  it('without an expected duration only the container and skips count', () => {
    expect(judge(ok(5), { ...base, expectedSec: undefined })).toEqual({ kind: 'ok' });
  });
});

describe('args', () => {
  it('probe and repair use plain args, repair writes beside the file with an explicit muxer', () => {
    expect(probeArgs('D:\\V\\a.mp4')).toEqual(['-v', 'error', '-show_entries', 'format=duration,format_name', '-of', 'json', 'D:\\V\\a.mp4']);
    expect(repairArgs('D:\\V\\a.mkv')).toEqual(['-v', 'error', '-y', '-f', 'mpegts', '-i', 'D:\\V\\a.mkv', '-c', 'copy', '-f', 'matroska', 'D:\\V\\a.mkv.dlp-repair.tmp']);
    expect(repairArgs('D:\\V\\a.opus')).toBeNull();
  });
});

describe('needsVerify', () => {
  const t = (url: string) => createTask({ id: 'x', url, presetId: 'video-best', kind: 'video', pickFirst: false, prefetch: false, plan: planStages([]), now: 0 });
  it('HLS, skipped fragments and live; a plain mp4 link does not', () => {
    expect(needsVerify(t('https://cdn.example/a/master.m3u8?t=1'))).toBe(true);
    expect(needsVerify({ ...t('https://example.com/v'), skippedFragments: [3] })).toBe(true);
    expect(needsVerify({ ...t('https://example.com/v'), meta: { state: 'ok', isLive: true } })).toBe(true);
    expect(needsVerify(t('https://cdn.example/a/clip.mp4'))).toBe(false);
  });
});
