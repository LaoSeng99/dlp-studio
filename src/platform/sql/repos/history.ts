import type { PastDownload } from '../../../shared/history';
import type { SqlExecutor } from '../executor';

export interface NewHistoryRow {
  kind: 'video' | 'music';
  status: 'done' | 'failed' | 'interrupted';
  url: string;
  /** core/urls.ts urlKey. */
  urlKey: string | null;
  host: string | null;
  title: string | null;
  uploader: string | null;
  thumbnail: string | null;
  extractor: string | null;
  videoId: string | null;
  filePath: string | null;
  sizeBytes: number | null;
  presetId: string;
  listId: string | null;
  argsJson: string;
  error: string | null;
  startedAt: number | null;
  finishedAt: number;
}

/** `extractor` and `videoId` only when both are known and the extractor is not Generic, whose ids repeat (archive-and-gaps.md A3). */
export interface SourceQuery {
  urlKey: string | null;
  extractor?: string;
  videoId?: string;
}

export interface HistoryRepo {
  insert(r: NewHistoryRow): Promise<number>;
  /** For a list's video: also drops its earlier failure in the same list, or every sync would add one more. */
  insertFromList(r: NewHistoryRow): Promise<number>;
  /** The latest done row with the same url_key, or the same extractor and video id. */
  findDone(q: SourceQuery): Promise<PastDownload | null>;
}

const COLUMNS: [string, keyof NewHistoryRow][] = [
  ['kind', 'kind'],
  ['status', 'status'],
  ['url', 'url'],
  ['url_key', 'urlKey'],
  ['host', 'host'],
  ['title', 'title'],
  ['uploader', 'uploader'],
  ['thumbnail', 'thumbnail'],
  ['extractor', 'extractor'],
  ['video_id', 'videoId'],
  ['file_path', 'filePath'],
  ['size_bytes', 'sizeBytes'],
  ['preset_id', 'presetId'],
  ['list_id', 'listId'],
  ['args_json', 'argsJson'],
  ['error', 'error'],
  ['started_at', 'startedAt'],
  ['finished_at', 'finishedAt'],
];

const INSERT = `INSERT INTO history (${COLUMNS.map(([c]) => c).join(', ')}) VALUES (${COLUMNS.map(() => '?').join(', ')})`;

const FIND_DONE = `SELECT title, file_path, finished_at FROM history
  WHERE status = 'done' AND (url_key = ? OR (extractor = ? AND video_id = ?))
  ORDER BY finished_at DESC LIMIT 1`;

/** By id first: a video that failed before its metadata may only have the channel's link, which its neighbours share. */
const DROP_FAILURE =
  "DELETE FROM history WHERE status = 'failed' AND list_id = ? AND CASE WHEN video_id IS NULL OR ? IS NULL THEN url = ? ELSE video_id = ? END";

export function historyRepo(db: SqlExecutor): HistoryRepo {
  const insert = async (r: NewHistoryRow) => {
    const { lastInsertId } = await db.execute(INSERT, COLUMNS.map(([, k]) => r[k]));
    if (lastInsertId === null) throw new Error('history insert returned no id');
    return lastInsertId;
  };
  return {
    insert,
    async insertFromList(r) {
      await db.execute(DROP_FAILURE, [r.listId, r.videoId, r.url, r.videoId]);
      return insert(r);
    },
    async findDone(q) {
      const rows = await db.select<{ title: string | null; file_path: string | null; finished_at: number }>(FIND_DONE, [
        q.urlKey,
        q.extractor ?? null,
        q.videoId ?? null,
      ]);
      const r = rows[0];
      return r ? { title: r.title, filePath: r.file_path, finishedAt: r.finished_at } : null;
    },
  };
}
