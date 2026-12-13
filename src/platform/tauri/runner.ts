import { Channel, invoke } from '@tauri-apps/api/core';
import type { RunEvent, Tool } from '../../shared/events';
import type { RunnerApi } from '../types';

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

export const cancelAll = (): Promise<number> => invoke('cancel_all');

export const stopJob = (id: string): Promise<boolean> => invoke('stop_job', { id });

export const tauriRunner: RunnerApi = { run: runJob, cancel: cancelJob, stop: stopJob, cancelAll };
