import { describe, expect, it } from 'vitest';
import type { FormatChoice } from '../formats';
import { buildArgs, flatten, IO_ARGS, isolationArgs, tempDirOf } from './build';
import { BUILTIN_PRESETS, defaultOptions } from './presets';
import type { Job, Paths, Preset, PresetOptions, SceneId } from './types';

const paths: Paths = {
  bin: 'C:\\Users\\u\\AppData\\Local\\dlp-studio\\bin',
  cache: 'C:\\Users\\u\\AppData\\Local\\dlp-studio\\cache',
  outputDir: 'D:\\Videos',
  archivesDir: 'C:\\Users\\u\\AppData\\Local\\dlp-studio\\archives\\',
};
const URL = 'https://example.com/watch?v=bbb';
const single: Job = { kind: 'single', url: URL };
const list: Job = { kind: 'list', url: 'https://example.com/@blender', listId: 'l1', redownload: false };

const preset = (base: SceneId = 'video-best', opts: Partial<PresetOptions> = {}): Preset => ({
  id: 'p',
  name: 'p',
  builtin: false,
  base,
  opts: { ...defaultOptions(), ...opts },
});
const seg = (job: Job, p: Preset, tag: string) => buildArgs(job, p, paths).find((s) => s.tag === tag)?.args;
const opts = (o: Partial<PresetOptions>) => seg(single, preset('video-best', o), 'opts');

const ISO = [
  '--ignore-config',
  '--no-plugin-dirs',
  '--ffmpeg-location', 'C:\\Users\\u\\AppData\\Local\\dlp-studio\\bin\\ffmpeg',
  '--no-js-runtimes',
  '--js-runtimes', 'deno:C:\\Users\\u\\AppData\\Local\\dlp-studio\\bin\\deno\\deno.exe',
  '--cache-dir', paths.cache,
  '--encoding', 'utf-8',
];

describe('isolation', () => {
  it.each<Job>([single, list, { kind: 'prefetch', url: URL }, { kind: 'list-check', url: URL }, { kind: 'playlist-info', url: URL }])('comes first for $kind', (job) => {
    const segs = buildArgs(job, preset(), paths);
    expect(segs[0]).toEqual({ tag: 'iso', args: ISO });
  });

  it('tolerates a trailing separator on bin', () => {
    expect(isolationArgs({ ...paths, bin: paths.bin + '\\' }).slice(0, 6)).toEqual(ISO.slice(0, 6));
  });
});

describe('prefetch', () => {
  const PREFETCH = ['-J', '--no-playlist', '--flat-playlist', '--playlist-items', '1:2'];

  it("carries only the preset's -f, so -J sizes and requested_formats match the download", () => {
    expect(flatten(buildArgs({ kind: 'prefetch', url: URL }, preset('music-best', { embedSubs: true }), paths)))
      .toEqual([...ISO, '-f', 'bestaudio/best', ...PREFETCH, URL]);
  });

  it('a preset without -f, or anyFormat, leaves format choice to yt-dlp', () => {
    expect(flatten(buildArgs({ kind: 'prefetch', url: URL }, preset('video-recode'), paths)))
      .toEqual([...ISO, ...PREFETCH, URL]);
    expect(flatten(buildArgs({ kind: 'prefetch', url: URL, anyFormat: true }, preset('video-compat'), paths)))
      .toEqual([...ISO, ...PREFETCH, URL]);
  });
});

describe('single download', () => {
  it('has the full layout for a default preset', () => {
    expect(flatten(buildArgs(single, preset(), paths))).toEqual([
      ...ISO,
      ...IO_ARGS,
      '-f', 'bestvideo+bestaudio/best', '--merge-output-format', 'mkv',
      '-P', 'D:\\Videos', '-o', '%(title).200s.%(ext)s', '--no-playlist', '--abort-on-unavailable-fragments', '--fragment-retries', '3',
      URL,
    ]);
  });

  it.each<[SceneId, string[]]>([
    ['music-compat', ['-f', 'bestaudio[acodec^=mp3]/bestaudio/best', '-x', '--audio-format', 'mp3', '--audio-quality', '0']],
    ['music-best', ['-f', 'bestaudio/best', '-x']],
    ['video-compat', ['-f', 'bestvideo[vcodec^=avc1][height<=1080]+(bestaudio[acodec^=mp4a][audio_channels<=?2]/bestaudio[acodec^=mp4a])/best[ext=mp4]', '--merge-output-format', 'mp4']],
    ['video-best', ['-f', 'bestvideo+bestaudio/best', '--merge-output-format', 'mkv']],
    ['video-recode', ['--recode-video', 'mp4']],
  ])('builtin %s scene args', (id, expected) => {
    const p = BUILTIN_PRESETS.find((x) => x.id === id)!;
    expect(p.builtin).toBe(true);
    expect(seg(single, p, 'scene')).toEqual(expected);
    expect(seg(single, p, 'opts')).toEqual([]);
  });

  it.each<[SceneId, Partial<FormatChoice>, string[]]>([
    ['music-compat', { video: null }, ['-f', '251', '-x']],
    ['video-compat', { container: 'mkv' }, ['-f', '303+251', '--merge-output-format', 'mkv']],
    ['video-recode', { container: 'webm' }, ['-f', '303+251', '--merge-output-format', 'webm']],
    ['video-best', { video: '1500', audio: null }, ['-f', '1500']],
  ])('a choice replaces the whole scene of %s and keeps opts', (base, o, scene) => {
    const choice: FormatChoice = { video: '303', audio: '251', container: 'mp4', audioOut: 'keep', rec: -1, label: 'x', ...o };
    const p = preset(base, { embedMetadata: true });
    expect(seg({ ...single, choice }, p, 'scene')).toEqual(scene);
    expect(seg({ ...single, choice }, p, 'opts')).toEqual(['--embed-metadata']);
  });

  it('uses the preset template, trimmed when asked', () => {
    const p = preset('video-best', { outputTemplate: '%(uploader)s/%(title)s.%(ext)s', trimTitle: true });
    expect(seg(single, p, 'mode')).toEqual(['-P', 'D:\\Videos', '-o', '%(uploader)s/%(title).200s.%(ext)s', '--no-playlist', '--abort-on-unavailable-fragments', '--fragment-retries', '3']);
  });
});

describe('direct links and fragments', () => {
  const mode = (job: Partial<Extract<Job, { kind: 'single' }>>, p = preset()) => seg({ ...single, ...job } as Job, p, 'mode');
  const o = (m: string[] | undefined) => m?.[m.indexOf('-o') + 1];

  it('hash goes before the extension, also inside a custom template', () => {
    expect(o(mode({ output: { hash: '3fa9c1d2' } }))).toBe('%(title).200s-3fa9c1d2.%(ext)s');
    expect(o(mode({ output: { hash: '3fa9c1d2' } }, preset('video-best', { outputTemplate: '%(uploader)s/%(title)s.%(ext)s', trimTitle: true }))))
      .toBe('%(uploader)s/%(title).200s-3fa9c1d2.%(ext)s');
    expect(o(mode({ output: { hash: '3fa9c1d2' } }, preset('video-best', { outputTemplate: '%(id)s' })))).toBe('%(id)s-3fa9c1d2');
  });

  it('a typed name replaces the template, with % escaped for yt-dlp', () => {
    expect(o(mode({ output: { name: '50% 预告' } }, preset('video-best', { outputTemplate: '%(uploader)s/%(title)s.%(ext)s' }))))
      .toBe('50%% 预告.%(ext)s');
  });

  it.each([{ name: '' }, { name: 'a\\b' }, { name: '../x' }, { hash: 'xyz' }])('rejects output %o', (output) => {
    expect(() => mode({ output })).toThrow(/invalid output/);
  });

  it('skipMissing swaps --abort-on-unavailable-fragments for --keep-fragments; list sync aborts', () => {
    expect(mode({ skipMissing: true })).not.toContain('--abort-on-unavailable-fragments');
    expect(mode({ skipMissing: true })).toContain('--keep-fragments');
    expect(mode({})).not.toContain('--keep-fragments');
    expect(flatten(buildArgs(list, preset(), paths))).not.toContain('--keep-fragments');
    expect(flatten(buildArgs(list, preset(), paths))).toContain('--abort-on-unavailable-fragments');
  });

  it('fragment retries: 3 for a single download in either mode, 10 when syncing a list', () => {
    const retries = (args: string[] | undefined) => args?.[args.indexOf('--fragment-retries') + 1];
    expect(retries(mode({}))).toBe('3');
    expect(retries(mode({ skipMissing: true }))).toBe('3');
    expect(retries(mode({ skipMissing: true, live: true }))).toBe('3');
    expect(retries(seg(list, preset(), 'mode'))).toBe('10');
    expect(IO_ARGS).not.toContain('--fragment-retries');
  });

  it('headers go into opts, one --add-headers each; forceOverwrites into mode', () => {
    expect(seg({ ...single, headers: ['Referer:https://p.example/', 'Origin:https://p.example'] }, preset(), 'opts'))
      .toEqual(['--add-headers', 'Referer:https://p.example/', '--add-headers', 'Origin:https://p.example']);
    expect(mode({ forceOverwrites: true })).toContain('--force-overwrites');
    expect(mode({})).not.toContain('--force-overwrites');
  });

  it('temp puts intermediates under <output>\\.dlp-studio\\<key>, right after the home -P; a bad key throws', () => {
    const mode = seg({ ...single, temp: '0a1b2c3d' }, preset(), 'mode')!;
    expect(mode.slice(0, 4)).toEqual(['-P', 'D:\\Videos', '-P', 'temp:D:\\Videos\\.dlp-studio\\0a1b2c3d']);
    expect(seg(single, preset(), 'mode')!.some((a) => a.startsWith('temp:'))).toBe(false);
    expect(() => buildArgs({ ...single, temp: '..\\x' }, preset(), paths)).toThrow(/temp key/);
    expect(tempDirOf('D:\\Videos\\', 'ffffffff')).toBe('D:\\Videos\\.dlp-studio\\ffffffff');
  });

  it('singleConn drops -N', () => {
    const p = preset('video-best', { concurrentFragments: 8 });
    expect(seg(single, p, 'opts')).toEqual(['-N', '8']);
    expect(seg({ ...single, singleConn: true }, p, 'opts')).toEqual([]);
  });

  it('--hls-use-mpegts only for a live single download', () => {
    const p = preset('video-best', { hlsUseMpegts: true });
    expect(seg(single, p, 'opts')).toEqual([]);
    expect(seg({ ...single, live: true }, p, 'opts')).toEqual(['--hls-use-mpegts']);
    expect(seg(list, p, 'opts')).toEqual([]);
  });
});

describe('list sync', () => {
  it('uses the fixed template, -i and the list archive', () => {
    expect(seg(list, preset('video-best', { outputTemplate: '%(id)s.%(ext)s' }), 'mode')).toEqual([
      '-P', 'D:\\Videos',
      '-o', '%(uploader)s/%(title).200s [%(id)s].%(ext)s',
      '-i',
      '--abort-on-unavailable-fragments',
      '--fragment-retries', '10',
      '--match-filters', '!is_live & live_status!=?is_upcoming',
      '--download-archive', 'C:\\Users\\u\\AppData\\Local\\dlp-studio\\archives\\l1.txt',
    ]);
  });

  it('redownload drops the archive and never forces overwrites', () => {
    const args = flatten(buildArgs({ ...list, redownload: true }, preset(), paths));
    expect(args).not.toContain('--download-archive');
    expect(args).not.toContain('--force-overwrites');
    expect(args).toContain('-i');
  });

  it('never adds --no-playlist', () => {
    expect(flatten(buildArgs(list, preset(), paths))).not.toContain('--no-playlist');
  });

  it('trims the title in the fixed template', () => {
    expect(seg(list, preset('video-best', { trimTitle: true }), 'mode')).toContain('%(uploader)s/%(title).200s [%(id)s].%(ext)s');
  });

  it('puts intermediates in the channel temp folder', () => {
    expect(seg({ ...list, temp: '0a1b2c3d' } as Job, preset(), 'mode')!.slice(0, 4)).toEqual(['-P', 'D:\\Videos', '-P', 'temp:D:\\Videos\\.dlp-studio\\0a1b2c3d']);
  });

  it('playlist-info lists nothing, whatever the preset', () => {
    expect(flatten(buildArgs({ kind: 'playlist-info', url: URL }, preset('video-best', { embedSubs: true }), paths))).toEqual([...ISO, '-J', '--flat-playlist', '--playlist-items', '0', URL]);
  });

  it('list-check only lists, whatever the preset', () => {
    expect(flatten(buildArgs({ kind: 'list-check', url: URL }, preset('video-best', { embedSubs: true }), paths))).toEqual([...ISO, '-J', '--flat-playlist', URL]);
  });
});

describe('options', () => {
  it('defaults add nothing', () => {
    expect(opts({})).toEqual([]);
  });

  it.each<[Partial<PresetOptions>, string[]]>([
    [{ embedMetadata: true }, ['--embed-metadata']],
    [{ embedThumbnail: true }, ['--embed-thumbnail', '--remux-video', 'mp4>mp4/mkv>mkv/m4a>m4a/mov>mov/mkv']],
    [{ embedChapters: true }, ['--embed-chapters']],
    [{ embedSubs: true, subLangs: '' }, ['--embed-subs', '-i']],
    [
      { embedSubs: true, subLangs: 'en,zh-Hans', autoSubs: true },
      ['--embed-subs', '--sub-langs', 'en,zh-Hans', '--write-subs', '--write-auto-subs', '--compat-options', 'no-keep-subs', '-i'],
    ],
    [{ sponsorblockRemove: 'default' }, ['--sponsorblock-remove', 'default', '--force-keyframes-at-cuts']],
    [{ splitChapters: true }, ['--split-chapters', '-o', 'chapter:%(title).100s - %(section_number)03d %(section_title).80s [%(id)s].%(ext)s']],
    [
      { splitChapters: true, outputTemplate: '%(uploader)s/%(title)s.%(ext)s' },
      ['--split-chapters', '-o', 'chapter:%(uploader)s/%(title).100s - %(section_number)03d %(section_title).80s [%(id)s].%(ext)s'],
    ],
    [{ concurrentFragments: 4 }, ['-N', '4']],
    [{ limitRate: '2.5M' }, ['--limit-rate', '2.5M']],
    [{ impersonate: 'chrome:windows' }, ['--impersonate', 'chrome:windows']],
  ])('%o', (o, expected) => {
    expect(opts(o)).toEqual(expected);
  });

  it('audio takes a cover but no subtitles, and neither does a WebM pick take a cover', () => {
    const all: Partial<PresetOptions> = { embedThumbnail: true, embedSubs: true, subLangs: 'en' };
    expect(seg(single, preset('music-compat', all), 'opts')).toEqual(['--embed-thumbnail']);
    expect(seg(single, preset('video-recode', all), 'opts')).toEqual(['--embed-thumbnail', '--embed-subs', '--sub-langs', 'en', '-i']);
    const webm: FormatChoice = { video: 'v', audio: 'a', container: 'webm', audioOut: 'keep', rec: -1, label: '' };
    expect(seg({ ...single, choice: webm }, preset('video-best', all), 'opts')).toEqual(['--embed-subs', '--sub-langs', 'en', '-i']);
  });

  it('a list passes -i once', () => {
    const args = flatten(buildArgs({ kind: 'list', url: URL, listId: 'l-1', redownload: false }, preset('video-best', { embedSubs: true }), paths));
    expect(args.filter((a) => a === '-i')).toHaveLength(1);
  });

  it('subLangs and autoSubs do nothing without embedSubs', () => {
    expect(opts({ subLangs: 'en', autoSubs: true })).toEqual([]);
  });
});

describe('validation', () => {
  it.each(['example.com/v', '-o evil', 'file:///C:/x', ''])('rejects url %j', (url) => {
    expect(() => buildArgs({ kind: 'single', url }, preset(), paths)).toThrow(/invalid url/);
  });

  it.each(['fast', '2MB', '-1', '1.M'])('rejects limitRate %j', (limitRate) => {
    expect(() => opts({ limitRate })).toThrow(/limitRate/);
  });

  it.each([0, 17, 2.5, NaN])('rejects concurrentFragments %j', (concurrentFragments) => {
    expect(() => opts({ concurrentFragments })).toThrow(/concurrentFragments/);
  });
});

describe('flatten', () => {
  it('concatenates segments in order', () => {
    const segs = buildArgs(list, preset('music-compat', { embedMetadata: true }), paths);
    expect(flatten(segs)).toEqual(segs.flatMap((s) => s.args));
    expect(segs.map((s) => s.tag)).toEqual(['iso', 'io', 'scene', 'opts', 'mode', 'url']);
  });
});
