import { describe, expect, it } from 'vitest';
import { maskQuery } from './display';

describe('maskQuery', () => {
  it('hides every query value but keeps the keys', () => {
    expect(maskQuery('https://cdn.example/hls/master.m3u8?t=GFYT&s=179&e=14400')).toBe('https://cdn.example/hls/master.m3u8?t=…&s=…&e=…');
  });

  it('keeps the fragment and URLs without a query', () => {
    expect(maskQuery('https://example.com/watch?v=abc#t=10')).toBe('https://example.com/watch?v=…#t=10');
    expect(maskQuery('https://example.com/v/1')).toBe('https://example.com/v/1');
  });
});
