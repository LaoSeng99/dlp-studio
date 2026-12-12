import { Channel, invoke } from '@tauri-apps/api/core';
import type { RunEvent } from '../../shared/events';

export type Tool = 'yt-dlp';

export function runJob(
  id: string,
  args: string[],
  onEvent: (ev: RunEvent) => void,
  tool: Tool = 'yt-dlp',
): Promise<void> {
  const channel = new Channel<RunEvent>();
  channel.onmessage = onEvent;
  return invoke('run_job', { id, tool, args, onEvent: channel });
}

export const cancelJob = (id: string): Promise<boolean> => invoke('cancel_job', { id });
