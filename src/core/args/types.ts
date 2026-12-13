export interface Paths {
  bin: string;
  cache: string;
  outputDir: string;
  archivesDir: string;
}

export type SceneId =
  | 'music-compat'
  | 'music-best'
  | 'video-compat'
  | 'video-best'
  | 'video-recode';

export interface PresetOptions {
  embedMetadata: boolean;
  embedThumbnail: boolean;
  embedChapters: boolean;
  embedSubs: boolean;
  subLangs: string;
  autoSubs: boolean;
  sponsorblockRemove: string | null;
  splitChapters: boolean;
  concurrentFragments: number;
  limitRate: string;
  impersonate: string | null;
  hlsUseMpegts: boolean;
  outputTemplate: string;
  trimTitle: boolean;
}

export interface Preset {
  id: string;
  name: string;
  builtin: boolean;
  base: SceneId;
  opts: PresetOptions;
}

export type Job =
  | { kind: 'single'; url: string; formatOverride?: string }
  | { kind: 'list'; url: string; listId: string; redownload: boolean }
  /** anyFormat: skip the preset's `-f`, so the picker still gets formats when the preset's would fail. */
  | { kind: 'prefetch'; url: string; anyFormat?: boolean };

export type SegmentTag = 'iso' | 'io' | 'scene' | 'opts' | 'mode' | 'url';

export interface Segment {
  tag: SegmentTag;
  args: string[];
}
