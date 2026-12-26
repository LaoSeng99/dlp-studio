import { type Msg, msg } from '../shared/msg';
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
export function exitState(t: Task, p: { percent: number | null; elapsed?: number | null } | undefined): Msg {
  switch (t.status) {
    case 'queued':
      return msg('exit.queued');
    case 'waiting-retry':
      return msg('exit.waitingRetry');
    case 'awaiting-name':
      return msg('exit.awaitingName');
    case 'awaiting-format':
      return msg('exit.awaitingFormat');
    case 'awaiting-dup':
    case 'awaiting-gap':
    case 'awaiting-collection':
      return msg('exit.awaitingYou');
    case 'running':
      break;
    default:
      return '';
  }
  if (isRecording(t)) return msg('exit.recording', { time: fmtClock(p?.elapsed ?? 0) });
  const st = t.stage;
  if (!st || st.kind === 'starting') return msg('exit.starting');
  if (st.kind === 'verifying') return msg('exit.verifying');
  if (st.kind === 'postprocess') return postprocessLabel(st.name);
  return p?.percent == null ? msg('exit.downloading') : msg('exit.downloadingPercent', { percent: Math.floor(p.percent) });
}
