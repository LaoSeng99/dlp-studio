import { describe, expect, it } from 'vitest';
import { fmtBytes, fmtBytesOf } from './fmt';

const MB = 1024 ** 2;

describe('fmtBytes', () => {
  it.each<[number, string]>([
    [0, '0 B'],
    [1023, '1023 B'],
    [1024, '1 KB'],
    [94_371_840, '90 MB'],
    [1023.6 * MB, '1024 MB'],
    [1024 ** 3, '1.0 GB'],
    [2.44 * 1024 ** 3, '2.4 GB'],
  ])('%d -> %s', (n, s) => {
    expect(fmtBytes(n)).toBe(s);
  });
});

describe('fmtBytesOf', () => {
  it('uses the total unit on both sides', () => {
    expect(fmtBytesOf(117 * MB, 196 * MB)).toBe('117 / 196 MB');
    expect(fmtBytesOf(300 * 1024, 196 * MB)).toBe('0 / 196 MB');
    expect(fmtBytesOf(0, 0)).toBe('0 / 0 B');
  });
});
