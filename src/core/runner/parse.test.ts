import { describe, expect, it } from 'vitest';
import { parseLine } from './parse';

// Lines captured from yt-dlp 2026.12.12 in docs/spikes/stage3-io.md, paths shortened.
describe('parseLine', () => {
  it('parses download progress with the format id', () => {
    const line =
      'DLP|0|{"status": "downloading", "downloaded_bytes": 1024, "total_bytes": 4096, "speed": 512.5, "eta": 6, "_percent": 25.0, "filename": "D:\\\\Videos\\\\a.f0.mp4"}';
    expect(parseLine(line)).toEqual({
      kind: 'progress',
      formatId: '0',
      status: 'downloading',
      downloadedBytes: 1024,
      totalBytes: 4096,
      totalApprox: false,
      speed: 512.5,
      eta: 6,
      percent: 25,
      filename: 'D:\\Videos\\a.f0.mp4',
    });
  });

  it('falls back to the estimate for fragmented downloads', () => {
    const line =
      'DLP|0|{"status": "downloading", "downloaded_bytes": 1024, "fragment_index": 0, "fragment_count": 6, "total_bytes_estimate": 284256.0, "speed": 0, "eta": null, "_percent": 0.36}';
    expect(parseLine(line)).toMatchObject({ totalBytes: 284256, totalApprox: true, eta: null });
  });

  it('keeps a format id containing a plus and maps NA to null', () => {
    expect(parseLine('DLP|137+140|{"status": "finished"}')).toMatchObject({ formatId: '137+140' });
    expect(parseLine('DLP|NA|{"status": "finished"}')).toMatchObject({ formatId: null });
  });

  it('maps null and missing progress fields to null', () => {
    const p = parseLine('DLP|1|{"status": "downloading", "speed": null}');
    expect(p).toMatchObject({ kind: 'progress', speed: null, totalBytes: null, totalApprox: false, eta: null, filename: null });
  });

  it('parses postprocess stage', () => {
    expect(parseLine('DLPPP|{"status": "started", "postprocessor": "Merger", "_default_template": "Merger started"}')).toEqual({
      kind: 'postprocess',
      status: 'started',
      postprocessor: 'Merger',
    });
  });

  it('parses final file path with non-ascii characters and a pipe', () => {
    expect(parseLine('DLPFILE|D:\\Videos\\大雄兔 | 1080p.mkv')).toEqual({ kind: 'file', path: 'D:\\Videos\\大雄兔 | 1080p.mkv' });
  });

  it('parses download metadata, leaving absent fields null', () => {
    expect(parseLine('DLPMETA|{"id": "index", "title": "index 2026-12-13 14:38", "is_live": true, "ext": "mp4"}')).toEqual({
      kind: 'meta',
      meta: {
        id: 'index',
        title: 'index 2026-12-13 14:38',
        durationSec: null,
        sizeBytes: null,
        sizeApprox: false,
        uploader: null,
        thumbnail: null,
        extractor: null,
        webpageUrl: null,
        isLive: true,
        formatId: null,
        vcodec: null,
        acodec: null,
      },
    });
    const m = parseLine('DLPMETA|{"id": "x", "duration": 12, "filesize_approx": 2048, "extractor_key": "Generic", "format_id": "0+1", "vcodec": "avc1.f4001e"}');
    expect(m).toMatchObject({ meta: { durationSec: 12, sizeBytes: 2048, sizeApprox: true, extractor: 'Generic', formatId: '0+1', isLive: false } });
  });

  it('parses the playlist lines (stage5-lists.md S2, S3, S11)', () => {
    expect(parseLine('[download] Downloading item 3 of 61')).toEqual({ kind: 'item', index: 3, count: 61 });
    expect(parseLine('[download] one: One has already been recorded in the archive')).toEqual({ kind: 'archived' });
    expect(parseLine('[download] dQw: has already been recorded in the archive')).toEqual({ kind: 'archived' });
    expect(parseLine('[download] Live 2026-12-25 13:14 does not pass filter (!is_live & live_status!=?is_upcoming), skipping ..')).toEqual({ kind: 'filtered' });
    expect(parseLine('[download] Downloading playlist: Feed basic')).toMatchObject({ kind: 'log' });
  });

  it('parses requested formats, empty for a single format', () => {
    const line = 'DLPFMTS|[{"format_id": "0", "vcodec": "avc1.f4001e", "acodec": "none"}, {"format_id": "1", "vcodec": "none", "acodec": "mp4a.40.2", "filesize": 900}]';
    expect(parseLine(line)).toEqual({
      kind: 'formats',
      formats: [
        { formatId: '0', vcodec: 'avc1.f4001e', acodec: 'none', sizeBytes: null, sizeApprox: false },
        { formatId: '1', vcodec: 'none', acodec: 'mp4a.40.2', sizeBytes: 900, sizeApprox: false },
      ],
    });
    expect(parseLine('DLPFMTS|[]')).toEqual({ kind: 'formats', formats: [] });
  });

  it.each([
    [
      '[download] Got error: HTTP Error 404: Not Found. Retrying fragment 3 (1/3)...',
      { reason: 'HTTP Error 404: Not Found', fragment: 3, attempt: 1, max: 3 },
    ],
    [
      '[download] Got error: HTTP Error 503: Service Unavailable. Retrying (2/5)...',
      { reason: 'HTTP Error 503: Service Unavailable', fragment: null, attempt: 2, max: 5 },
    ],
  ])('parses retry %s', (line, expected) => {
    expect(parseLine(line)).toEqual({ kind: 'retry', ...expected });
  });

  it('parses a skipped fragment', () => {
    expect(parseLine('[download] fragment not found; Skipping fragment 3 ...')).toEqual({ kind: 'fragment-skip', index: 3 });
  });

  it('parses the fragment count of an HLS or DASH stream', () => {
    expect(parseLine('[hlsnative] Total fragments: 6')).toEqual({ kind: 'fragment-total', count: 6 });
    expect(parseLine('[dashsegments] Total fragments: 120')).toEqual({ kind: 'fragment-total', count: 120 });
    expect(parseLine('[info] Total fragments: 6').kind).toBe('log');
  });

  it('parses a file that was already downloaded', () => {
    expect(parseLine('[download] D:\\Videos\\v.mp4 has already been downloaded')).toEqual({
      kind: 'already-downloaded',
      path: 'D:\\Videos\\v.mp4',
    });
  });

  it.each([
    ['frame=  348 fps= 40 q=-1.0 size=     256KiB time=00:00:18.00 bitrate= 116.5kbits/s speed=2.07x elapsed=0:00:08.70    ', 262144, 18],
    ['frame=  398 fps= 32 q=-1.0 Lsize=     424KiB time=00:00:19.99 bitrate= 173.8kbits/s speed=1.62x elapsed=0:00:12.34    ', 434176, 19.99],
    ['size=    1024kB time=01:02:03.50 bitrate= 128.0kbits/s speed=1x', 1048576, 3723.5],
    ['frame=    0 fps=0.0 q=0.0 size=N/A time=N/A bitrate=N/A speed=N/A', null, null],
  ])('parses ffmpeg live stats %#', (line, sizeBytes, timeSec) => {
    expect(parseLine(line)).toEqual({ kind: 'ffmpeg-progress', sizeBytes, timeSec });
  });

  it.each([
    ['empty line', ''],
    ['plain yt-dlp output', '[download] Destination: a.mp4'],
    ['sleep between retries', 'Sleeping 1.00 seconds ...'],
    ['bad progress json', 'DLP|0|{not json'],
    ['progress without format id field', 'DLP|{"status": "downloading"}'],
    ['progress prefix only', 'DLP|'],
    ['progress json without status', 'DLP|0|{"speed": 1}'],
    ['progress json array', 'DLP|0|[1,2]'],
    ['postprocess missing name', 'DLPPP|{"status": "started"}'],
    ['file prefix only', 'DLPFILE|'],
    ['meta not an object', 'DLPMETA|NA'],
    ['formats not an array', 'DLPFMTS|NA'],
    ['formats entry without id', 'DLPFMTS|[{"vcodec": "none"}]'],
    ['lowercase prefix', 'dlp|0|{"status": "downloading"}'],
    ['ffmpeg banner line', '[http @ 0000023527d6fe40] Opening \'http://127.0.0.1:8765/live/seg0008.ts\' for reading'],
  ])('falls back to log for %s', (_, line) => {
    expect(parseLine(line)).toEqual({ kind: 'log', text: line });
  });
});
