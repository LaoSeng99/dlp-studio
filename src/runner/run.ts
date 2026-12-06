import { Channel, invoke } from '@tauri-apps/api/core';
import { flatten } from '../args/build';
import type { Segment } from '../args/types';

export type Tool = 'yt-dlp';

export type RunEvent =
  | { type: 'line'; stream: 'stdout' | 'stderr'; text: string }
  | { type: 'exit'; code: number | null; cancelled: boolean };

export function runJob(
  id: string,
  segments: Segment[],
  onEvent: (ev: RunEvent) => void,
  tool: Tool = 'yt-dlp',
): Promise<void> {
  const channel = new Channel<RunEvent>();
  channel.onmessage = onEvent;
  return invoke('run_job', { id, tool, args: flatten(segments), onEvent: channel });
}

export const cancelJob = (id: string): Promise<boolean> => invoke('cancel_job', { id });
