import { describe, expect, it } from 'vitest';
import { parseLine } from './parse';

describe('parseLine', () => {
  it('parses download progress', () => {
    const line =
      'DLP|{"status": "downloading", "downloaded_bytes": 1024, "total_bytes": 4096, "speed": 512.5, "eta": 6, "_percent": 25.0, "filename": "D:\\\\Videos\\\\a.f395.mp4"}';
    expect(parseLine(line)).toEqual({
      kind: 'progress',
      status: 'downloading',
      downloadedBytes: 1024,
      totalBytes: 4096,
      speed: 512.5,
      eta: 6,
      percent: 25,
      filename: 'D:\\Videos\\a.f395.mp4',
    });
  });

  it('maps null and missing progress fields to null', () => {
    const p = parseLine('DLP|{"status": "downloading", "speed": null}');
    expect(p).toMatchObject({ kind: 'progress', speed: null, totalBytes: null, eta: null, filename: null });
  });

  it('parses postprocess stage', () => {
    expect(parseLine('DLPPP|{"status": "started", "postprocessor": "Merger"}')).toEqual({
      kind: 'postprocess',
      status: 'started',
      postprocessor: 'Merger',
    });
  });

  it('parses final file path with non-ascii characters', () => {
    expect(parseLine('DLPFILE|D:\\Videos\\大雄兔 | 1080p.mkv')).toEqual({
      kind: 'file',
      path: 'D:\\Videos\\大雄兔 | 1080p.mkv',
    });
  });

  it.each([
    ['empty line', ''],
    ['plain yt-dlp output', '[download] Destination: a.mp4'],
    ['bad progress json', 'DLP|{not json'],
    ['progress prefix only', 'DLP|'],
    ['progress json without status', 'DLP|{"speed": 1}'],
    ['progress json array', 'DLP|[1,2]'],
    ['postprocess missing name', 'DLPPP|{"status": "started"}'],
    ['file prefix only', 'DLPFILE|'],
    ['lowercase prefix', 'dlp|{"status": "downloading"}'],
  ])('falls back to log for %s', (_, line) => {
    expect(parseLine(line)).toEqual({ kind: 'log', text: line });
  });
});
