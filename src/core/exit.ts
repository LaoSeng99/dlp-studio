import { fmtClock } from './fmt';
import { type ChannelRun, isBusy } from './listSync';
import { queueSections } from './queue';
import { postprocessLabel } from './stage';
import type { Task } from './task';

export interface Unfinished {
  /** Live recordings first: they are the ones quitting would cut short. */
  taskIds: string[];
  /** Lists with a sync going on. A check that only counts videos does not hold the window open. */
  listIds: string[];
}

export function unfinishedWork(
  tasks: Record<string, Task>,
  order: string[],
  channelIds: Record<string, string[]>,
  runs: Record<string, ChannelRun>,
): Unfinished {
  const active = queueSections(tasks, order).active;
  const syncing = (chId: string) => isBusy(runs[chId]) && runs[chId].mode === 'sync';
  return {
    taskIds: [...active.filter((id) => isRecording(tasks[id])), ...active.filter((id) => !isRecording(tasks[id]))],
    listIds: Object.keys(channelIds).filter((id) => channelIds[id].some(syncing)),
  };
}

/** Still taking in the stream. Once yt-dlp or ffprobe is finishing the file, stopping it is no longer possible. */
export const isRecording = (t: Task): boolean =>
  t.status === 'running' && !!t.meta.isLive && t.stage?.kind !== 'postprocess' && t.stage?.kind !== 'verifying';

/** Live, from the first line to the finished file: quitting before the end leaves no playable file. */
export const isLiveRun = (t: Task | undefined): boolean => t?.status === 'running' && !!t.meta.isLive;

/** The right-hand column of the exit window. */
export function exitState(t: Task, p: { percent: number | null; elapsed?: number | null } | undefined): string {
  switch (t.status) {
    case 'queued':
      return '排队中';
    case 'waiting-retry':
      return '等待重试';
    case 'awaiting-name':
      return '等你命名';
    case 'awaiting-format':
      return '等你选规格';
    case 'awaiting-dup':
    case 'awaiting-gap':
    case 'awaiting-collection':
      return '等你决定';
    case 'running':
      break;
    default:
      return '';
  }
  if (isRecording(t)) return `录制中 ${fmtClock(p?.elapsed ?? 0)}`;
  const st = t.stage;
  if (!st || st.kind === 'starting') return '正在启动…';
  if (st.kind === 'verifying') return '检查中…';
  if (st.kind === 'postprocess') return `${postprocessLabel(st.name)}中…`;
  return p?.percent == null ? '下载中…' : `下载中 ${Math.floor(p.percent)}%`;
}
