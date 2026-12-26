import { describe, expect, it } from 'vitest';
import { defaultSettings, encodeSettings, parseSettings, resolveLang, resolveSkin } from './settings';

const BASE = defaultSettings({ videoDir: 'C:\\Users\\u\\Videos', musicDir: 'C:\\Users\\u\\Music' });

describe('settings', () => {
  it('defaults follow the design doc and the mock', () => {
    expect(BASE).toMatchObject({ downloadLimit: 2, prefetchLimit: 3, notifyOnDone: true, prefetch: true, pickFirst: false, autoSkipFragments: true, queuePresetId: 'video-compat' });
  });

  it('an empty table gives the defaults', () => {
    expect(parseSettings({}, BASE)).toEqual(BASE);
  });

  it('round-trips every field through encode and parse', () => {
    const changed = {
      ...BASE,
      downloadLimit: 5,
      prefetchLimit: 1,
      videoDir: 'D:\\视频',
      skin: 'warm' as const,
      language: 'en' as const,
      queuePresetId: 'video-recode',
      lastDepsCheck: 1765550000000,
    };
    const raw = Object.fromEntries(encodeSettings(changed));
    expect(parseSettings(raw, BASE)).toEqual(changed);
  });

  it.each([
    ['broken JSON', 'downloadLimit', '{'],
    ['plain unquoted string', 'skin', 'dark'],
    ['out of range', 'downloadLimit', '6'],
    ['zero', 'prefetchLimit', '0'],
    ['fraction', 'downloadLimit', '2.5'],
    ['wrong type', 'notifyOnDone', '"yes"'],
    ['unknown enum value', 'skin', '"pink"'],
    ['unknown language', 'language', '"fr"'],
    ['blank folder', 'videoDir', '"  "'],
    ['blank preset id', 'queuePresetId', '""'],
    ['negative timestamp', 'lastDepsCheck', '-1'],
  ])('falls back to the default on %s', (_, key, value) => {
    expect(parseSettings({ [key]: value }, BASE)).toEqual(BASE);
  });

  it('keeps valid keys when another is invalid and drops unknown keys', () => {
    const s = parseSettings({ downloadLimit: '4', skin: '"pink"', legacy: '"x"' }, BASE);
    expect(s).toEqual({ ...BASE, downloadLimit: 4 });
    expect(s).not.toHaveProperty('legacy');
  });

  it('lastDepsCheck can go back to null', () => {
    const raw = Object.fromEntries(encodeSettings({ lastDepsCheck: null }));
    expect(parseSettings(raw, { ...BASE, lastDepsCheck: 5 }).lastDepsCheck).toBeNull();
  });

  it('encodes only the patched keys', () => {
    expect(encodeSettings({ skin: 'dark', downloadLimit: 3 })).toEqual([
      ['downloadLimit', '3'],
      ['skin', '"dark"'],
    ]);
  });

  it('refuses to encode an invalid value', () => {
    expect(() => encodeSettings({ downloadLimit: 0 })).toThrow('downloadLimit');
    expect(() => encodeSettings({ videoDir: '' })).toThrow('videoDir');
  });
});

describe('resolveLang', () => {
  it.each([
    ['system', 'zh-CN', 'zh-Hans'],
    ['system', 'zh-TW', 'zh-Hans'],
    ['system', 'zh', 'zh-Hans'],
    ['system', 'en-US', 'en'],
    ['system', 'ms-MY', 'en'],
    ['system', '', 'en'],
    ['zh-Hans', 'en-US', 'zh-Hans'],
    ['en', 'zh-CN', 'en'],
  ] as const)('%s on a %s system gives %s', (language, system, out) => {
    expect(resolveLang(language, system)).toBe(out);
  });
});

describe('resolveSkin', () => {
  it.each([
    ['system', 'light', 'warm'],
    ['system', 'dark', 'dark'],
    ['neutral', 'dark', 'neutral'],
    ['warm', 'dark', 'warm'],
    ['dark', 'light', 'dark'],
  ] as const)('%s on a %s system gives %s', (skin, system, out) => {
    expect(resolveSkin(skin, system)).toBe(out);
  });
});
