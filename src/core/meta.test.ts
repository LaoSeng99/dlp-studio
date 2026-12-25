import { describe, expect, it } from 'vitest';
import { fromJson } from './meta';

const video = {
  id: 'clip1',
  title: 'Test Pattern',
  duration: 12,
  extractor_key: 'Generic',
  thumbnail: 'https://example.com/t.jpg',
  format_id: '0+1',
  requested_formats: [
    { format_id: '0', vcodec: 'avc1.64001f', acodec: 'none', filesize: 1000 },
    { format_id: '1', vcodec: 'none', acodec: 'mp4a.40.2', filesize_approx: 200 },
  ],
  formats: [{ format_id: '0' }, { format_id: '1' }],
};

describe('fromJson', () => {
  it('reads meta and requested formats, summing sizes when the top level has none', () => {
    const r = fromJson(JSON.stringify(video));
    expect(r?.meta).toEqual({
      title: 'Test Pattern', durationSec: 12, extractor: 'Generic', thumbnail: 'https://example.com/t.jpg',
      videoId: 'clip1', isLive: false, sizeBytes: 1200, sizeApprox: true,
    });
    expect(r?.requested?.map((f) => f.formatId)).toEqual(['0', '1']);
  });

  it('returns the streams the picker offers', () => {
    const formats = [{ format_id: '1', vcodec: 'none', acodec: 'opus', tbr: 100 }, { format_id: '0', vcodec: 'vp9', acodec: 'none' }];
    const r = fromJson(JSON.stringify({ ...video, formats }));
    expect(r?.streams.video.map((s) => s.id)).toEqual(['0']);
    expect(r?.streams.audio[0].sizeBytes).toBe(150_000);
  });

  it('a top-level size wins over the sum', () => {
    expect(fromJson(JSON.stringify({ ...video, filesize: 5 }))?.meta).toMatchObject({ sizeBytes: 5, sizeApprox: false });
  });

  it('an unknown part size leaves the size out', () => {
    const v = { ...video, requested_formats: [{ format_id: '0' }, { format_id: '1', filesize: 9 }] };
    expect(fromJson(JSON.stringify(v))?.meta.sizeBytes).toBeUndefined();
  });

  it('one single-file format gives requested []', () => {
    const { requested_formats: _drop, ...single } = video;
    expect(fromJson(JSON.stringify({ ...single, format_id: '18' }))?.requested).toEqual([]);
  });

  it('finds the JSON line among other stdout lines', () => {
    expect(fromJson(`[generic] Extracting URL: x\r\n${JSON.stringify(video)}\r\n`)?.meta.title).toBe('Test Pattern');
  });

  it.each([
    ['empty', ''],
    ['not JSON', 'ERROR: nope'],
    ['an array', '[1,2]'],
    ['a playlist', JSON.stringify({ _type: 'playlist', id: 'PL', title: 'List', entries: [] })],
    ['no title or id', JSON.stringify({ duration: 3 })],
  ])('%s is null', (_n, text) => {
    expect(fromJson(text)).toBeNull();
  });
});
