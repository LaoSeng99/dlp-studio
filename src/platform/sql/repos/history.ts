import type { SqlExecutor } from '../executor';

export interface NewHistoryRow {
  kind: 'video' | 'music';
  status: 'done' | 'failed' | 'interrupted';
  url: string;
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

export interface HistoryRepo {
  insert(r: NewHistoryRow): Promise<number>;
}

const COLUMNS: [string, keyof NewHistoryRow][] = [
  ['kind', 'kind'],
  ['status', 'status'],
  ['url', 'url'],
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

export function historyRepo(db: SqlExecutor): HistoryRepo {
  return {
    async insert(r) {
      const { lastInsertId } = await db.execute(INSERT, COLUMNS.map(([, k]) => r[k]));
      if (lastInsertId === null) throw new Error('history insert returned no id');
      return lastInsertId;
    },
  };
}
