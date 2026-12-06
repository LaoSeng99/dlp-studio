import { Channel, invoke } from '@tauri-apps/api/core';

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

export const depsStatus = (): Promise<DepStatus[]> => invoke('deps_status');

export function installDep(dep: Dep, onEvent: (ev: DepEvent) => void): Promise<Release> {
  const channel = new Channel<DepEvent>();
  channel.onmessage = onEvent;
  return invoke('deps_install', { dep, onEvent: channel });
}

export const latestDep = (dep: Dep): Promise<Release> => invoke('deps_latest', { dep });

export const hasUpdate = (installed: Installed | null, latest: Release) =>
  installed === null || installed.digest !== latest.digest;
