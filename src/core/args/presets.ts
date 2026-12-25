import type { Preset, PresetOptions, SceneId } from './types';

/** `short` is the card chip, `desc` the queue's preset line (mock PRESETS). */
export const SCENES: Record<SceneId, { name: string; short: string; desc: string; args: string[] }> = {
  'music-compat': {
    name: '音乐·车机兼容',
    short: '音乐·车机',
    desc: '转成 MP3，有原生 MP3 就不转码',
    args: ['-f', 'bestaudio[acodec^=mp3]/bestaudio/best', '-x', '--audio-format', 'mp3', '--audio-quality', '0'],
  },
  'music-best': {
    name: '音乐·最高音质',
    short: '音乐·最高',
    desc: '保留原始编码（通常是 Opus）',
    args: ['-f', 'bestaudio/best', '-x'],
  },
  'video-compat': {
    name: '视频·车机兼容',
    short: '视频·车机',
    desc: 'H.264 + AAC，最高 1080p，MP4',
    // Stereo first, as some car players are silent on 5.1; `<=?` keeps tracks with unknown channels.
    args: [
      '-f',
      'bestvideo[vcodec^=avc1][height<=1080]+(bestaudio[acodec^=mp4a][audio_channels<=?2]/bestaudio[acodec^=mp4a])/best[ext=mp4]',
      '--merge-output-format',
      'mp4',
    ],
  },
  'video-best': {
    name: '视频·最高画质',
    short: '视频·最高',
    desc: '任意编码，MKV 封装，不转码',
    args: ['-f', 'bestvideo+bestaudio/best', '--merge-output-format', 'mkv'],
  },
  'video-recode': {
    name: '视频·强制转码',
    short: '视频·转码',
    desc: '慢，兼容性最好',
    args: ['--recode-video', 'mp4'],
  },
};

/** design §4: paste-to-download uses this one. */
export const DEFAULT_PRESET_ID: SceneId = 'video-compat';

/** The id keeps two videos with one title apart; without it yt-dlp skips the second and archives it (stage5-lists.md S7). */
export const LIST_TEMPLATE = '%(uploader)s/%(title)s [%(id)s].%(ext)s';

export const defaultOptions = (): PresetOptions => ({
  embedMetadata: false,
  embedThumbnail: false,
  embedChapters: false,
  embedSubs: false,
  // Sites name the same Chinese differently; a language a video lacks is ignored.
  subLangs: 'zh-Hans,zh-CN,zh,en',
  autoSubs: false,
  sponsorblockRemove: null,
  splitChapters: false,
  concurrentFragments: 1,
  limitRate: '',
  impersonate: null,
  hlsUseMpegts: false,
  outputTemplate: '%(title)s.%(ext)s',
  // NTFS allows 255 characters in a file name; a longer one fails the download (stage6-presets.md F2).
  trimTitle: true,
});

export const BUILTIN_PRESETS: Preset[] = (Object.keys(SCENES) as SceneId[]).map((id) => ({
  id,
  name: SCENES[id].name,
  builtin: true,
  base: id,
  opts: defaultOptions(),
}));
