import type { Preset, PresetOptions, SceneId } from './types';

export const SCENES: Record<SceneId, { name: string; args: string[] }> = {
  'music-compat': {
    name: '音乐·车机兼容',
    args: ['-f', 'bestaudio[ext=m4a]/bestaudio', '-x', '--audio-format', 'm4a', '--audio-quality', '0'],
  },
  'music-best': {
    name: '音乐·最高音质',
    args: ['-f', 'bestaudio/best', '-x'],
  },
  'video-compat': {
    name: '视频·车机兼容',
    args: [
      '-f',
      'bestvideo[vcodec^=avc1][height<=1080]+bestaudio[acodec^=mp4a]/best[ext=mp4]',
      '--merge-output-format',
      'mp4',
    ],
  },
  'video-best': {
    name: '视频·最高画质',
    args: ['-f', 'bestvideo+bestaudio/best', '--merge-output-format', 'mkv'],
  },
  'video-recode': {
    name: '视频·强制转码',
    args: ['--recode-video', 'mp4'],
  },
};

/** design §4: paste-to-download uses this one. */
export const DEFAULT_PRESET_ID: SceneId = 'video-compat';

export const LIST_TEMPLATE = '%(uploader)s/%(title)s.%(ext)s';

export const defaultOptions = (): PresetOptions => ({
  embedMetadata: false,
  embedThumbnail: false,
  embedChapters: false,
  embedSubs: false,
  subLangs: '',
  autoSubs: false,
  sponsorblockRemove: null,
  splitChapters: false,
  concurrentFragments: 1,
  limitRate: '',
  impersonate: null,
  hlsUseMpegts: false,
  outputTemplate: '%(title)s.%(ext)s',
  trimTitle: false,
});

export const BUILTIN_PRESETS: Preset[] = (Object.keys(SCENES) as SceneId[]).map((id) => ({
  id,
  name: SCENES[id].name,
  builtin: true,
  base: id,
  opts: defaultOptions(),
}));
