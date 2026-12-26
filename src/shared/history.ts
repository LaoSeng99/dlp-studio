import type { Msg } from './msg';

/** A finished download found in history for a pasted link (round6 D1). */
export interface PastDownload {
  title: string | null;
  filePath: string | null;
  finishedAt: number;
}

/** A row of the history page. The args and the job stay in the database until a retry needs them. */
export interface HistoryItem {
  id: number;
  kind: 'video' | 'music';
  status: 'done' | 'failed' | 'interrupted';
  url: string;
  title: string | null;
  uploader: string | null;
  thumbnail: string | null;
  extractor: string | null;
  videoId: string | null;
  filePath: string | null;
  sizeBytes: number | null;
  presetId: string;
  listId: string | null;
  /** Text on rows written before 2026-12-26. */
  error: Msg | null;
  finishedAt: number;
}

export interface HistoryFilter {
  status: 'all' | 'ok' | 'err';
  source: 'all' | 'manual' | 'list';
  /** Matches the title or uploader, or the link of a row without a title. */
  q: string;
  /** Only rows that finished earlier than this. */
  before?: number;
}