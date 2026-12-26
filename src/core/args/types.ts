import type { Msg } from '../../shared/msg';
import type { FormatChoice } from '../formats';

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
  /** What the user typed; a built-in one is translated. */
  name: Msg;
  builtin: boolean;
  base: SceneId;
  opts: PresetOptions;
}

export type Job =
  | {
      kind: 'single';
      url: string;
      /** The user's own pick; replaces the preset's whole scene segment. */
      choice?: FormatChoice;
      /** A name the user typed (already sanitized), or the hash8 that keeps direct links apart. */
      output?: { name: string } | { hash: string };
      /** Skip missing fragments instead of aborting: the last resort after auto-resume gave up. */
      skipMissing?: boolean;
      /** Drops -N: the retry after a .part-FragN error, which concurrent fragments can cause on Windows. */
      singleConn?: boolean;
      /** "Download again" for an incomplete file. Implies --no-continue (stage3-io.md #3), so never on an auto-resume. */
      forceOverwrites?: boolean;
      /** `FIELD:VALUE` pairs from the "Resume with new link" form, each sent as --add-headers. */
      headers?: string[];
      /** Only live recordings get --hls-use-mpegts; on VOD it would skip FixupM3u8 (disguised-hls.md). */
      live?: boolean;
      /** 8 hex naming the task's `-P temp:` folder, so the output folder shows only finished files. */
      temp?: string;
    }
  | {
      kind: 'list';
      url: string;
      listId: string;
      redownload: boolean;
      /** Like a single's `temp`, one per channel: a stopped or failed video resumes from it on the next sync. */
      temp?: string;
    }
  /** Lists a channel's videos without opening each one. */
  | { kind: 'list-check'; url: string }
  /** Only a playlist's name and size, for a video link that also names one. */
  | { kind: 'playlist-info'; url: string }
  /** anyFormat: skip the preset's `-f`, so the picker still gets formats when the preset's would fail. */
  | { kind: 'prefetch'; url: string; anyFormat?: boolean };

export type SegmentTag = 'iso' | 'io' | 'scene' | 'opts' | 'mode' | 'url';

export interface Segment {
  tag: SegmentTag;
  args: string[];
}
