import { describe, expect, it } from 'vitest';
import { createTask, reduceTask, type TaskStatus } from './task';
import { extractUrls, findDuplicate, hostOf, isDirectUrl, isListPage, normalizeUrl, playlistIdOf, sanitizeName, urlHash8, urlKey } from './urls';

const PLAN = { nodes: ['start', 'av', 'done'] as const, ppLabel: '' };

function taskWith(url: string, status: TaskStatus) {
  const t = createTask({ id: url + status, url, presetId: 'video-compat', kind: 'video', pickFirst: false, prefetch: false, plan: { ...PLAN, nodes: [...PLAN.nodes] }, now: 0 });
  return { ...t, status };
}

describe('playlistIdOf', () => {
  it.each([
    ['https://example.com/watch?v=a&list=PLopen', 'PLopen'],
    ['https://example.com/watch?list=UUx&v=a&index=3', 'UUx'],
    ['https://example.com/watch?v=a&list=RDa', null],
    ['https://example.com/watch?v=a&list=WL', null],
    ['https://example.com/watch?v=a&list=LL', null],
    ['https://example.com/watch?v=a&list=', null],
    ['https://example.com/watch?v=a', null],
    ['https://example.com/playlist?list=PLopen', null],
    ['https://example.com/watch?list=PLopen', null],
    ['https://example.com/playlist?v=a&list=PLopen', 'PLopen'],
    ['nope', null],
  ])('%s', (url, id) => {
    expect(playlistIdOf(url)).toBe(id);
  });
});

describe('isListPage', () => {
  it.each([
    ['https://example.com/playlist?list=PLopen', true],
    ['https://example.com/playlist/?list=PLopen&si=x', true],
    ['https://example.com/watch?list=PLopen', true],
    ['https://example.com/watch?v=&list=PLopen', true],
    ['https://example.com/watch?v=a&list=PLopen', false],
    ['https://example.com/playlist?v=a&list=PLopen', false],
    ['https://example.com/playlist?list=WL', false],
    ['https://example.com/playlist', false],
    ['https://example.com/search?list=PLopen', false],
    ['https://www.youtube.com/@open-movies', true],
    ['https://www.youtube.com/@open-movies/videos?view=0', true],
    ['https://m.youtube.com/channel/UCx/', true],
    ['https://www.youtube.com/c/OpenMovies/shorts', true],
    ['https://www.youtube.com/user/openmovies', true],
    ['https://www.youtube.com/@open-movies/live', false],
    ['https://www.youtube.com/channel/UCx/live', false],
    ['https://www.youtube.com/', false],
    ['https://www.youtube.com/watch?v=a', false],
    ['https://example.com/@someone', true],
    ['https://example.com/@someone/video/123', false],
    ['https://example.com/@someone/a-post', false],
    ['https://example.com/user/clip', false],
    ['https://notyoutube.com/c/clip', false],
    ['nope', false],
  ])('%s', (url, page) => {
    expect(isListPage(url)).toBe(page);
  });
});

describe('normalizeUrl', () => {
  it('lowercases the host, keeps path case, drops the fragment', () => {
    expect(normalizeUrl('  HTTPS://Example.COM/Watch?v=AbC#t=10 ')).toBe('https://example.com/Watch?v=AbC');
  });

  it('keeps list= and other query params', () => {
    expect(normalizeUrl('https://example.com/watch?v=a&list=PL1')).toBe('https://example.com/watch?v=a&list=PL1');
  });

  it.each(['ftp://example.com/a', 'file:///C:/a.mp4', 'example.com/watch', 'https://', 'not a url', ''])('rejects %j', (u) => {
    expect(normalizeUrl(u)).toBeNull();
  });
});

describe('hostOf', () => {
  it('returns the lowercased hostname, empty for garbage', () => {
    expect(hostOf('https://Media.Example.org:8443/x')).toBe('media.example.org');
    expect(hostOf('nope')).toBe('');
  });
});

describe('extractUrls', () => {
  it('splits CRLF, LF and bare CR lines and trims them', () => {
    const text = '  https://example.com/a  \r\nhttps://example.com/b\rhttps://example.com/c\n';
    expect(extractUrls(text)).toEqual({
      urls: ['https://example.com/a', 'https://example.com/b', 'https://example.com/c'],
      ignored: 0,
    });
  });

  it('drops repeats inside one paste by normalized key, keeping the first spelling', () => {
    const text = 'https://Example.com/a#x\nhttps://example.com/a\nhttps://example.com/a?list=1';
    expect(extractUrls(text).urls).toEqual(['https://Example.com/a#x', 'https://example.com/a?list=1']);
  });

  it('counts non-empty lines without an http(s) URL as ignored', () => {
    expect(extractUrls('hello\n\n   \nftp://example.com/x\nhttps://example.com/v')).toEqual({
      urls: ['https://example.com/v'],
      ignored: 2,
    });
  });

  it('takes every URL on a line separated by spaces', () => {
    expect(extractUrls('see https://example.com/a and https://example.com/b').urls).toEqual([
      'https://example.com/a',
      'https://example.com/b',
    ]);
  });
});

describe('findDuplicate', () => {
  const url = 'https://example.com/watch?v=1';

  it.each<[TaskStatus, boolean]>([
    ['queued', true],
    ['awaiting-format', true],
    ['running', true],
    ['failed', true],
    ['done', false],
    ['cancelled', false],
  ])('a %s task counts: %s', (status, dup) => {
    const t = taskWith(url, status);
    expect(findDuplicate(url, [t])).toBe(dup ? t : null);
  });

  it('matches through normalization', () => {
    const t = taskWith('https://EXAMPLE.com/watch?v=1#t=3', 'queued');
    expect(findDuplicate(url, [t])).toBe(t);
    expect(findDuplicate('https://example.com/watch?v=2', [t])).toBeNull();
  });

  it('a running task that is being cancelled still counts until it settles', () => {
    const t = reduceTask(taskWith(url, 'queued'), { type: 'start', segments: [], at: 1 });
    expect(findDuplicate(url, [t])).toBe(t);
    const gone = reduceTask(t, { type: 'settled', settled: { kind: 'exit', code: 1, cancelled: true }, at: 2 });
    expect(findDuplicate(url, [gone])).toBeNull();
  });
});

describe('isDirectUrl', () => {
  it.each([
    ['https://cdn.example/hls/01/master.m3u8?t=abc&e=1', true],
    ['https://cdn.example/v/clip.MP4', true],
    ['https://cdn.example/a/track.flac#x', true],
    ['https://example.com/watch?v=abc', false],
    ['https://example.com/play?file=x.m3u8', false],
    ['https://example.com/', false],
    ['not a url', false],
  ])('%s -> %s', (u, expected) => {
    expect(isDirectUrl(u)).toBe(expected);
  });
});

describe('urlKey', () => {
  it('keeps host, a non-default port and path; drops fragment and the default port', () => {
    expect(urlKey('http://127.0.0.1:8080/a/master.m3u8')).toBe('127.0.0.1:8080/a/master.m3u8');
    expect(urlKey('https://example.com:443/v#x')).toBe('example.com/v');
    expect(urlKey('not a link')).toBeNull();
  });

  it('a direct link drops the query, so a re-signed link matches', () => {
    expect(urlKey('https://CDN.example/v/a.mp4?t=1#x')).toBe('cdn.example/v/a.mp4');
    expect(urlKey('https://cdn.example/a/master.m3u8?t=2')).toBe(urlKey('https://cdn.example/a/master.m3u8?t=1'));
  });

  it('a page keeps the query, so two videos on one watch path differ', () => {
    expect(urlKey('https://www.example.com/watch?v=abc#t=5')).toBe('www.example.com/watch?v=abc');
    expect(urlKey('https://www.example.com/watch?v=abc')).not.toBe(urlKey('https://www.example.com/watch?v=xyz'));
  });
});

describe('urlHash8', () => {
  it('8 hex digits, the same across re-signed queries and fragments', () => {
    const a = urlHash8('https://cdn.example/hls/01/master.m3u8?t=OLD&e=1');
    expect(a).toMatch(/^[0-9a-f]{8}$/);
    expect(urlHash8('https://CDN.example/hls/01/master.m3u8?t=NEW#x')).toBe(a);
  });

  it('differs when the path differs, so two master.m3u8 never share a file', () => {
    expect(urlHash8('https://cdn.example/hls/01/master.m3u8')).not.toBe(urlHash8('https://cdn.example/hls/02/master.m3u8'));
  });
});

describe('sanitizeName', () => {
  it.each([
    ['  我的 视频  ', '我的 视频'],
    ['a/b\\c:d*e?f"g<h>i|j', 'a_b_c_d_e_f_g_h_i_j'],
    ['ends with dots...', 'ends with dots'],
    ['tab\there', 'tab here'],
    ['CON', '_CON'],
    ['nul.txt', '_nul.txt'],
    ['50% off', '50% off'],
    ['   ', ''],
  ])('%j -> %j', (raw, expected) => {
    expect(sanitizeName(raw)).toBe(expected);
  });

  it('caps the length at 200', () => {
    expect(sanitizeName('x'.repeat(300))).toHaveLength(200);
  });
});