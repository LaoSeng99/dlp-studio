export type RunEvent =
  | { type: 'line'; stream: 'stdout' | 'stderr'; text: string }
  | { type: 'exit'; code: number | null; cancelled: boolean };

export type Tool = 'yt-dlp' | 'ffprobe' | 'ffmpeg';

export type Dep = 'yt-dlp' | 'ffmpeg' | 'deno';

export interface Installed {
  tag: string;
  publishedAt: string | null;
  asset: string;
  digest: string;
}

export interface DepStatus {
  dep: Dep;
  installed: boolean;
  version: Installed | null;
}

export interface Release {
  tag: string;
  publishedAt: string | null;
  asset: string;
  digest: string;
  size: number;
}

export type DepEvent =
  | { type: 'resolved'; tag: string; size: number }
  | { type: 'progress'; downloaded: number; total: number }
  | { type: 'verifying' }
  | { type: 'extracting' };
