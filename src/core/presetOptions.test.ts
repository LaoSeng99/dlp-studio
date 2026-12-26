import { describe, expect, it } from 'vitest';
import { tr } from '../i18n';
import { defaultOptions } from './args/presets';
import { copyName, parseOptions, presetNameProblem, presetOfRow, readLimitRate, readSubLangs } from './presetOptions';

const parse = (o: unknown) => parseOptions(JSON.stringify(o));

describe('parseOptions', () => {
  it.each(['', 'null', '[]', '{', '3', '"x"'])('%j gives the defaults', (s) => expect(parseOptions(s)).toEqual(defaultOptions()));

  it('keeps good values, drops unknown keys', () => {
    const good = { embedMetadata: true, concurrentFragments: 16, limitRate: '2.5M', sponsorblockRemove: 'sponsor', impersonate: 'firefox', subLangs: 'all,-live_chat' };
    expect(parse({ ...good, gone: 1 })).toEqual({ ...defaultOptions(), ...good });
  });

  it.each([
    { embedMetadata: 1 }, { concurrentFragments: 0 }, { concurrentFragments: 17 }, { concurrentFragments: 2.5 }, { concurrentFragments: '4' },
    { limitRate: '5MB' }, { limitRate: null }, { subLangs: 'en zh' }, { sponsorblockRemove: 'x' }, { impersonate: '--exec' }, { outputTemplate: '..\\%(title)s' },
  ])('%j falls back', (o) => expect(parse(o)).toEqual(defaultOptions()));

  it('a round trip changes nothing', () => {
    const o = { ...defaultOptions(), embedSubs: true, trimTitle: true };
    expect(parse(o)).toEqual(o);
  });
});

it('an unknown base falls back', () => {
  expect(presetOfRow({ id: 'p', name: 'n', base: 'toString', optsJson: '{}' }).base).toBe('video-compat');
  expect(presetOfRow({ id: 'p', name: 'n', base: 'music-best', optsJson: '{}' })).toMatchObject({ builtin: false, base: 'music-best' });
});

it.each([['5M', '5M'], [' 5mb ', '5M'], ['800k', '800K'], ['2.5 MiB/s', null], ['2.5MiB/s', '2.5M'], ['', ''], ['0', ''], ['fast', null], ['-1M', null]])('readLimitRate %j', (raw, v) => {
  expect(readLimitRate(raw)).toEqual(v === null ? { problem: expect.objectContaining({ key: expect.any(String) }) } : { value: v });
});

it.each([['en, zh-Hans', 'en,zh-Hans'], ['en，ja', 'en,ja'], ['', defaultOptions().subLangs], ['en.*,-live_chat', 'en.*,-live_chat'], ['(en|ja)', null]])('readSubLangs %j', (raw, v) => {
  expect(readSubLangs(raw)).toEqual(v === null ? { problem: expect.objectContaining({ key: expect.any(String) }) } : { value: v });
});

it('names', () => {
  expect(tr(presetNameProblem(' ', [])!)).toBe('填一个名字');
  expect(tr(presetNameProblem(' a ', ['a'])!)).toBe('已经有叫「a」的预设了');
  expect(copyName('视频·最高画质', [], '我的 · ', ['我的 · ', 'My '])).toBe('我的 · 视频·最高画质');
  expect(copyName('我的 · 视频', ['我的 · 视频'], '我的 · ', ['我的 · ', 'My '])).toBe('我的 · 视频 2');
  expect(copyName('我的 · 视频 2', ['我的 · 视频', '我的 · 视频 2'], '我的 · ', ['我的 · ', 'My '])).toBe('我的 · 视频 3');
});