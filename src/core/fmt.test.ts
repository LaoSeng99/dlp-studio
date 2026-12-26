import { describe, expect, it } from 'vitest';
import { tr } from '../i18n';
import { fmtAgo, fmtBytes, fmtBytesOf, fmtClock, fmtSize, fmtSpeed } from './fmt';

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

describe('fmtSize', () => {
  it('one decimal below 10 of a unit, whole numbers above', () => {
    expect(fmtSize(9.4 * MB)).toBe('9.4 MB');
    expect(fmtSize(486 * MB)).toBe('486 MB');
    expect(fmtSize(1.82 * 1024 ** 3)).toBe('1.8 GB');
    expect(fmtSize(512)).toBe('512 B');
  });
});

describe('fmtSpeed', () => {
  it('MiB/s from 1 MiB up, KiB/s below', () => {
    expect(fmtSpeed(3.1 * MB)).toBe('3.1 MiB/s');
    expect(fmtSpeed(850 * 1024)).toBe('850 KiB/s');
    expect(fmtSpeed(0)).toBe('0 KiB/s');
  });
});

describe('fmtClock', () => {
  it.each<[number, string]>([
    [3, '0:03'],
    [888, '14:48'],
    [5079, '1:24:39'],
    [65.9, '1:05'],
    [-4, '0:00'],
  ])('%d -> %s', (n, s) => {
    expect(fmtClock(n)).toBe(s);
  });
});

describe('fmtBytesOf', () => {
  it('uses the total unit on both sides', () => {
    expect(fmtBytesOf(117 * MB, 196 * MB)).toBe('117 / 196 MB');
    expect(fmtBytesOf(300 * 1024, 196 * MB)).toBe('0 / 196 MB');
    expect(fmtBytesOf(0, 0)).toBe('0 / 0 B');
  });
});

describe('fmtAgo', () => {
  const now = new Date(2026, 11, 25, 10, 0).getTime();
  it.each([
    [new Date(2026, 11, 25, 9, 59, 30), '刚刚'],
    [new Date(2026, 11, 25, 10, 5), '刚刚'],
    [new Date(2026, 11, 25, 9, 1), '59 分钟前'],
    [new Date(2026, 11, 25, 0, 0), '10 小时前'],
    [new Date(2026, 11, 24, 21, 30), '昨天 21:30'],
    [new Date(2026, 11, 22, 23, 0), '3 天前'],
    [new Date(2026, 11, 18, 12, 0), '12月18日'],
    [new Date(2025, 11, 31, 12, 0), '2025年12月31日'],
  ])('%s -> %s', (at, text) => {
    expect(tr(fmtAgo(at.getTime(), now, 'zh-Hans'))).toBe(text);
  });
});
