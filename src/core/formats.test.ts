import { describe, expect, it } from 'vitest';
import { tr } from '../i18n';
import { says } from '../i18n/says';
import {
  choiceToSceneArgs, coerceContainer, comboWarning, containerAllowed, defaultRec, estimateSize, extOfChoice, findAudio, findVideo,
  type FormatChoice, initialChoice, isPickable, kindOfChoice, presetForChoice, recommend, requestedOf, sameChoice, streamsFromFormats,
} from './formats';

const pick = (p: Partial<FormatChoice>): FormatChoice => ({ video: '1', audio: '2', container: 'mkv', audioOut: 'keep', rec: -1, label: '', ...p });

describe('presetForChoice', () => {
  it.each<[Partial<FormatChoice>, string]>([
    [{ container: 'mp4' }, 'video-compat'],
    [{ container: 'mkv' }, 'video-best'],
    [{ container: 'webm' }, 'video-best'],
    [{ video: null, audioOut: 'mp3' }, 'music-compat'],
    [{ video: null, audioOut: 'keep' }, 'music-best'],
    [{ video: null, audioOut: 'flac' }, 'music-best'],
  ])('%o', (p, id) => {
    expect(presetForChoice(pick(p))).toBe(id);
  });

  it('sameChoice ignores how the pick was made', () => {
    expect(sameChoice(pick({ rec: 1, label: 'a' }), pick({ rec: -1, label: 'b' }))).toBe(true);
    expect(sameChoice(pick({}), pick({ container: 'mp4' }))).toBe(false);
  });
});

const v = (id: string, w: number, h: number, vcodec: string | null, o: object = {}) =>
  ({ format_id: id, vcodec, acodec: 'none', width: w, height: h, fps: 30, dynamic_range: 'SDR', abr: 0, ...o });
const a = (id: string, acodec: string | null, abr: number | null, o: object = {}) =>
  ({ format_id: id, vcodec: 'none', acodec, width: null, height: null, abr, tbr: abr, language: 'en', filesize: abr ? Math.round(abr * 1000) : undefined, ...o });

/** The shape of a real list (docs/spikes/stage4-formats.md), worst to best, shortened. */
const REAL = [
  { format_id: 'sb0', vcodec: 'none', acodec: 'none', width: 320, height: 180 },
  a('233', null, null),
  a('250-drc', 'opus', 66, { format_note: 'low, DRC' }),
  a('139', 'mp4a.40.5', 48.8),
  a('250', 'opus', 65.4),
  a('140', 'mp4a.40.2', 129.5),
  a('251', 'opus', 128.7),
  { format_id: '773', vcodec: null, acodec: null, width: null, height: null, filesize: 999 },
  v('394', 256, 144, 'av01.0.00M.08', { filesize: 10 }),
  { format_id: '18', vcodec: 'avc1.42001E', acodec: 'mp4a.40.2', width: 640, height: 360, filesize_approx: 77 },
  v('231', 854, 480, 'avc1.4D401F', { tbr: 1323 }),
  v('135', 854, 480, 'avc1.4D401F', { filesize: 320 }),
  v('244', 854, 480, 'vp9', { filesize: 410 }),
  v('397', 854, 480, 'av01.0.04M.08', { filesize: 260 }),
  v('136', 1280, 720, 'avc1.4D401F', { filesize: 950 }),
  v('298', 1280, 720, 'avc1.4D4020', { fps: 60, filesize: 1600 }),
  v('299', 1920, 1080, 'avc1.64002A', { fps: 60, filesize: 2800 }),
  v('303', 1920, 1080, 'vp9', { fps: 60, filesize: 2600 }),
  v('399', 1920, 1080, 'av01.0.09M.08', { fps: 60, filesize: 1300 }),
  v('315', 3840, 2160, 'vp9', { fps: 60, filesize: 14000 }),
  v('401', 3840, 2160, 'av01.0.13M.08', { fps: 60, filesize: 7000 }),
];
const S = streamsFromFormats(REAL, 100);
const HLS = streamsFromFormats([
  { format_id: '400', vcodec: null, acodec: null, width: 640, height: 360, tbr: 400 },
  { format_id: '1500', vcodec: null, acodec: null, width: 1280, height: 720, tbr: 1500 },
], 8);

const choice = (o: Partial<FormatChoice>): FormatChoice => ({ video: '401', audio: '251', container: 'mkv', audioOut: 'keep', rec: -1, label: 'x', ...o });
const pair = (c: FormatChoice) => [findVideo(S, c.video), findAudio(S, c.audio)] as const;

describe('streamsFromFormats', () => {
  it('lists best first, keeps the sized duplicate, drops storyboards, muxed and unknown pairs', () => {
    expect(S.video.map((x) => x.id)).toEqual(['401', '315', '399', '303', '299', '298', '136', '397', '244', '135', '394']);
    expect(S.video.map((x) => `${x.res} ${x.name}`).slice(0, 3)).toEqual(['2160p60 AV1', '2160p60 VP9', '1080p60 AV1']);
    expect(S.video.find((x) => x.id === '135')?.sizeBytes).toBe(320);
  });

  it('drops DRC and codec-less audio', () => {
    expect(S.audio.map((x) => `${x.id} ${x.name} ${x.kbps}`)).toEqual(['251 Opus 129', '140 AAC 130', '250 Opus 65', '139 AAC 49']);
  });

  it('tags streams the way the mock does', () => {
    const tags = (id: string) => (findVideo(S, id) ?? findAudio(S, id))?.tags;
    expect([tags('401'), tags('315'), tags('399'), tags('303'), tags('299')]).toEqual([['hq', 'slow'], ['hq'], ['small'], [], ['compat']]);
    expect([tags('251'), tags('140'), tags('250')]).toEqual([['hq'], ['compat'], ['small']]);
  });

  it.each([
    [1920, 818, '1080p'], [854, 364, '480p'], [426, 182, '240p'], [1080, 1920, '1080p'], [640, 480, '480p'], [2048, 872, '1152p'],
  ])('%ix%i is %s', (w, h, res) => {
    expect(streamsFromFormats([v('1', w, h, 'vp9')]).video[0].res).toBe(res);
  });

  it('HDR is its own row; 50 fps shows, 30 does not', () => {
    const s = streamsFromFormats([v('1', 1920, 1080, 'vp9', { fps: 50 }), v('2', 1920, 1080, 'vp09.02.51', { fps: 50, dynamic_range: 'HDR10' })]);
    expect(s.video.map((x) => `${x.res} ${x.name}`)).toEqual(['1080p50 VP9 HDR', '1080p50 VP9']);
  });

  it('muxed formats are listed only without video-only ones, sized from tbr', () => {
    expect(HLS.video.map((x) => [x.id, x.res, x.name, x.muxed, x.sizeBytes])).toEqual([
      ['1500', '720p', '', true, 1_500_000], ['400', '360p', '', true, 400_000],
    ]);
    expect(HLS.audio).toEqual([]);
  });

  it("keeps only the best audio's language", () => {
    const s = streamsFromFormats([a('de', 'opus', 130, { language: 'de' }), a('en', 'opus', 129)]);
    expect(s.audio.map((x) => x.id)).toEqual(['en']);
  });

  it('a lone codec-less audio survives; DRM and junk do not', () => {
    expect(streamsFromFormats([a('233', null, null)]).audio).toHaveLength(1);
    expect(streamsFromFormats([v('1', 640, 360, 'vp9', { has_drm: true }), null, { vcodec: 'vp9' }])).toEqual({ video: [], audio: [] });
    expect(streamsFromFormats(undefined)).toEqual({ video: [], audio: [] });
  });

  it('without a duration, tbr gives no size', () => {
    expect(streamsFromFormats([v('1', 640, 360, 'vp9', { tbr: 500 })]).video[0].sizeBytes).toBeNull();
  });
});

describe('recommend', () => {
  it('picks the four combinations', () => {
    expect(recommend(S).map((c) => c && [c.video, c.audio, c.container, c.audioOut, c.rec, c.label])).toEqual([
      ['299', '140', 'mp4', 'keep', 0, says('车机兼容')],
      ['401', '251', 'mkv', 'keep', 1, says('最高画质')],
      ['397', '250', 'mkv', 'keep', 2, says('体积最小')],
      [null, '251', 'mkv', 'keep', 3, says('只要音频')],
    ]);
  });

  it('compat prefers stereo AAC over a better 5.1 one, and takes 5.1 when that is all there is', () => {
    const six = a('258', 'mp4a.40.2', 388, { audio_channels: 6 });
    const s = streamsFromFormats([a('140', 'mp4a.40.2', 129, { audio_channels: 2 }), six, v('1', 1920, 1080, 'avc1.64')]);
    expect(recommend(s).map((c) => c?.audio)).toEqual(['140', '258', '140', '258']);
    expect(s.audio.map((x) => x.tags)).toEqual([['hq'], ['compat']]);
    expect(recommend(streamsFromFormats([six, v('1', 1920, 1080, 'avc1.64')]))[0]?.audio).toBe('258');
  });

  it('audio only is an MP3 for the car preset, as the preset itself makes', () => {
    expect(initialChoice(S, 'music-compat')).toMatchObject({ video: null, audio: '251', audioOut: 'mp3', rec: 3 });
    expect(initialChoice(S, 'music-best')).toMatchObject({ audioOut: 'keep', rec: 3 });
  });

  it('muxed only: no compat without a known codec, no audio only, never an audio id', () => {
    expect(recommend(HLS).map((c) => c && [c.video, c.audio])).toEqual([null, ['1500', null], ['400', null], null]);
  });

  it('smallest steps below the best tier, and hides when it is the same pick', () => {
    const two = (h1: number, h2: number) => recommend(streamsFromFormats([v('1', (h1 * 16) / 9, h1, 'vp9'), v('2', (h2 * 16) / 9, h2, 'vp9')]))[2]?.video;
    expect([two(360, 720), two(720, 1080), two(144, 360)]).toEqual(['1', '1', '1']);
    expect(recommend(streamsFromFormats([v('1', 1280, 720, 'vp9')]))[2]).toBeNull();
  });

  it('no H.264 or no AAC leaves compat out', () => {
    expect(recommend(streamsFromFormats([a('1', 'opus', 100), v('2', 640, 360, 'avc1.4D')]))[0]).toBeNull();
    expect(recommend(streamsFromFormats([a('1', 'mp4a.40.2', 100), v('2', 640, 360, 'vp9')]))[0]).toBeNull();
  });

  it('a silent video needs no audio', () => {
    expect(recommend(streamsFromFormats([v('1', 640, 360, 'vp9'), v('2', 1280, 720, 'vp9')]))[1]).toMatchObject({ video: '2', audio: null });
  });

  it('opens on the preset, or the first one this link has', () => {
    expect([defaultRec('music-best'), defaultRec('video-compat'), defaultRec('video-recode')]).toEqual([3, 0, 1]);
    expect(initialChoice(S, 'video-compat')?.rec).toBe(0);
    expect(initialChoice(HLS, 'video-compat')?.rec).toBe(1);
    expect(initialChoice({ video: [], audio: [] }, 'video-best')).toBeNull();
  });
});

describe('isPickable', () => {
  it('needs two streams, and an audio stream for a music preset', () => {
    expect(isPickable(S, 'music')).toBe(true);
    expect(isPickable(HLS, 'video')).toBe(true);
    expect(isPickable(HLS, 'music')).toBe(false);
    expect(isPickable({ video: HLS.video.slice(0, 1), audio: [] }, 'video')).toBe(false);
  });
});

describe('containers', () => {
  it.each([
    ['401', '251', true, true], ['401', '140', true, false], ['299', '251', true, false], ['303', '250', true, true],
  ])('%s+%s: mp4 %s, webm %s', (vid, aud, mp4, webm) => {
    expect(containerAllowed(findVideo(S, vid), findAudio(S, aud))).toEqual({ mkv: true, mp4, webm });
  });

  it('unknown codecs go only into mkv', () => {
    const s = streamsFromFormats([a('328', 'ec-3', 384), v('1', 640, 360, 'vp8')]);
    expect(containerAllowed(s.video[0], null)).toEqual({ mkv: true, mp4: false, webm: false });
    expect(containerAllowed(findVideo(S, '299'), s.audio[0])).toMatchObject({ mp4: false });
    expect(coerceContainer('webm', findVideo(S, '299'), findAudio(S, '251'))).toBe('mkv');
    expect(coerceContainer('webm', findVideo(S, '401'), findAudio(S, '251'))).toBe('webm');
  });
});

describe('comboWarning', () => {
  it.each<[Partial<FormatChoice>, RegExp | null]>([
    [{ container: 'mp4' }, /^MP4 里装 Opus/],
    [{ container: 'mp4', video: '303', audio: '140' }, /^MP4 里装 VP9/],
    [{}, /^4K AV1/],
    [{ video: '299', audio: '140', container: 'mp4' }, null],
    [{ video: null, audioOut: 'flac' }, /^FLAC/],
    [{ video: null, audioOut: 'mp3' }, /重新编码/],
    [{ video: null, audioOut: 'm4a' }, /^Opus 转 AAC/],
    [{ video: null, audio: '140', audioOut: 'm4a' }, null],
    [{ video: null }, null],
  ])('%o', (o, re) => {
    const c = choice(o);
    const m = comboWarning(c, ...pair(c));
    const w = m && tr(m);
    if (re) expect(w).toMatch(re);
    else expect(w).toBeNull();
  });
});

describe('estimateSize', () => {
  const size = (o: Partial<FormatChoice>, sec?: number) => {
    const c = choice(o);
    return estimateSize(c, ...pair(c), sec);
  };
  it('adds the streams; a transcode uses its own bitrate', () => {
    expect(size({ video: '399' })).toBe(1300 + 128_700);
    expect(size({ video: null })).toBe(128_700);
    expect(size({ video: null, audioOut: 'opus' })).toBe(128_700);
    expect(size({ video: null, audioOut: 'flac' }, 100)).toBe(16_250_000);
    expect(size({ video: null, audioOut: 'mp3' })).toBeNull();
  });
  it('an unknown part leaves it unknown', () => {
    expect(estimateSize(choice({}), { ...findVideo(S, '401')!, sizeBytes: null }, findAudio(S, '251'))).toBeNull();
  });
});

describe('choiceToSceneArgs', () => {
  it.each<[Partial<FormatChoice>, string[]]>([
    [{}, ['-f', '401+251', '--merge-output-format', 'mkv']],
    [{ video: '1500', audio: null }, ['-f', '1500']],
    [{ video: null }, ['-f', '251', '-x']],
    [{ video: null, audioOut: 'mp3' }, ['-f', '251', '-x', '--audio-format', 'mp3', '--audio-quality', '0']],
    [{ video: null, audioOut: 'flac' }, ['-f', '251', '-x', '--audio-format', 'flac']],
  ])('%o', (o, args) => {
    expect(choiceToSceneArgs(choice(o))).toEqual(args);
  });

  it('refuses a choice without any stream', () => {
    expect(() => choiceToSceneArgs(choice({ video: null, audio: null }))).toThrow();
  });
});

describe('what the choice means for the task', () => {
  it('requested formats, kind and extension', () => {
    expect(requestedOf(choice({}), S).map((f) => [f.formatId, f.vcodec, f.acodec])).toEqual([['401', 'av01', 'none'], ['251', 'none', 'opus']]);
    expect(requestedOf(choice({ video: null }), S)).toEqual([]);
    expect([kindOfChoice(choice({})), kindOfChoice(choice({ video: null }))]).toEqual(['video', 'music']);
    const ext = (o: Partial<FormatChoice>) => extOfChoice(choice(o), findAudio(S, choice(o).audio));
    expect([ext({}), ext({ video: '1500', audio: null }), ext({ video: null }), ext({ video: null, audio: '140' }), ext({ video: null, audioOut: 'mp3' })])
      .toEqual(['mkv', null, 'opus', 'm4a', 'mp3']);
  });
});
