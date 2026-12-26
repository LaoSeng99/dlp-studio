import type { HistoryFilter, HistoryItem, PastDownload } from '../../../shared/history';
import type { Msg } from '../../../shared/msg';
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
  /** What a retry rebuilds the task from; null for a list's own videos, which are rebuilt from the list. */
  jobJson: string | null;
  error: Msg | null;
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
  /** `replaces` is the failure this one retried. It goes only once the new row is in. */
  insert(r: NewHistoryRow, replaces?: number): Promise<number>;
  /** For a list's video: also drops its earlier failure in the same list, or every sync would add one more. */
  insertFromList(r: NewHistoryRow): Promise<number>;
  /** The latest done row with the same url_key, or the same extractor and video id. */
  findDone(q: SourceQuery): Promise<PastDownload | null>;
  /** Newest first, starting after `before` (the last row of the previous page). */
  page(f: HistoryFilter, before: Pick<HistoryItem, 'id' | 'finishedAt'> | null, limit: number): Promise<HistoryItem[]>;
  count(f: HistoryFilter): Promise<number>;
  jobOf(id: number): Promise<string | null>;
  remove(id: number): Promise<void>;
  /** Every matching row's id, newest first. */
  ids(f: HistoryFilter): Promise<number[]>;
  /** `job` only for a row that did not finish. */
  rows(ids: number[]): Promise<(HistoryItem & { job: string | null })[]>;
  removeMany(ids: number[]): Promise<void>;
}

/** Bound parameters per statement, well under SQLite's limit. */
const CHUNK = 500;
const chunks = (ids: number[]) => Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));
const marks = (ids: number[]) => ids.map(() => '?').join(', ');

const COLUMNS: [string, keyof NewHistoryRow | 'errorMsg'][] = [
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
  ['job_json', 'jobJson'],
  ['error', 'error'],
  ['error_msg', 'errorMsg'],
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

const ITEM_KEYS = [
  'id', 'kind', 'status', 'url', 'title', 'uploader', 'thumbnail', 'extractor', 'videoId', 'filePath', 'sizeBytes', 'presetId', 'listId', 'error', 'finishedAt',
] as const satisfies readonly (keyof HistoryItem)[];
const columnOf = (k: string) => COLUMNS.find(([, key]) => key === k)?.[0] ?? k;
const ITEM = [...ITEM_KEYS, 'errorMsg'].map((k) => `${columnOf(k)} AS "${k}"`).join(', ');
const PAGE = `SELECT ${ITEM} FROM history`;

/** `error` holds text and `error_msg` a translatable message; a row has at most one of them. */
const itemOf = <T extends HistoryItem>({ errorMsg, ...r }: T & { errorMsg: string | null }): T =>
  ({ ...r, error: errorMsg === null ? r.error : (JSON.parse(errorMsg) as Msg) }) as unknown as T;

function where(f: HistoryFilter): { sql: string; params: unknown[] } {
  const parts: string[] = [];
  const params: unknown[] = [];
  if (f.status !== 'all') parts.push(f.status === 'ok' ? "status = 'done'" : "status <> 'done'");
  if (f.source !== 'all') parts.push(f.source === 'list' ? 'list_id IS NOT NULL' : 'list_id IS NULL');
  if (f.before !== undefined) {
    parts.push('finished_at < ?');
    params.push(f.before);
  }
  const q = f.q.trim();
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    parts.push("(COALESCE(title, url) LIKE ? ESCAPE '\\' OR uploader LIKE ? ESCAPE '\\')");
    params.push(like, like);
  }
  return { sql: parts.length > 0 ? parts.join(' AND ') : '1', params };
}

export function historyRepo(db: SqlExecutor): HistoryRepo {
  const remove = async (id: number) => {
    await db.execute('DELETE FROM history WHERE id = ?', [id]);
  };
  const insert = async (r: NewHistoryRow) => {
    const keyed = r.error !== null && typeof r.error === 'object';
    const row = { ...r, error: keyed ? null : r.error, errorMsg: keyed ? JSON.stringify(r.error) : null };
    const { lastInsertId } = await db.execute(INSERT, COLUMNS.map(([, k]) => row[k]));
    if (lastInsertId === null) throw new Error('history insert returned no id');
    return lastInsertId;
  };
  return {
    async insert(r, replaces) {
      const id = await insert(r);
      if (replaces !== undefined) await remove(replaces);
      return id;
    },
    async page(f, before, limit) {
      const w = where(f);
      const after = before ? ' AND (finished_at < ? OR (finished_at = ? AND id < ?))' : '';
      const rows = await db.select<HistoryItem & { errorMsg: string | null }>(`${PAGE} WHERE ${w.sql}${after} ORDER BY finished_at DESC, id DESC LIMIT ?`, [
        ...w.params,
        ...(before ? [before.finishedAt, before.finishedAt, before.id] : []),
        limit,
      ]);
      return rows.map(itemOf<HistoryItem>);
    },
    async count(f) {
      const w = where(f);
      return (await db.select<{ n: number }>(`SELECT COUNT(*) AS n FROM history WHERE ${w.sql}`, w.params))[0].n;
    },
    async jobOf(id) {
      return (await db.select<{ job: string | null }>('SELECT job_json AS job FROM history WHERE id = ?', [id]))[0]?.job ?? null;
    },
    remove,
    async ids(f) {
      const w = where(f);
      return (await db.select<{ id: number }>(`SELECT id FROM history WHERE ${w.sql} ORDER BY finished_at DESC, id DESC`, w.params)).map((r) => r.id);
    },
    async rows(ids) {
      type Row = HistoryItem & { job: string | null };
      const out: Row[] = [];
      for (const c of chunks(ids)) {
        const rows = await db.select<Row & { errorMsg: string | null }>(`SELECT ${ITEM}, CASE WHEN status <> 'done' THEN job_json END AS job FROM history WHERE id IN (${marks(c)}) ORDER BY finished_at DESC, id DESC`, c);
        out.push(...rows.map(itemOf<Row>));
      }
      return out;
    },
    async removeMany(ids) {
      for (const c of chunks(ids)) await db.execute(`DELETE FROM history WHERE id IN (${marks(c)})`, c);
    },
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
