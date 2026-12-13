import { describe, expect, it } from 'vitest';
import { createTask, reduceTask, type TaskStatus } from './task';
import { extractUrls, findDuplicate, hostOf, normalizeUrl } from './urls';

const PLAN = { nodes: ['start', 'av', 'done'] as const, ppLabel: '' };

function taskWith(url: string, status: TaskStatus) {
  const t = createTask({ id: url + status, url, presetId: 'video-compat', kind: 'video', pickFirst: false, prefetch: false, plan: { ...PLAN, nodes: [...PLAN.nodes] }, now: 0 });
  return { ...t, status };
}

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
