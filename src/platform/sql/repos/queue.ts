import type { SqlExecutor } from '../executor';

export interface QueueRow {
  id: string;
  pos: number;
  taskJson: string;
  jobJson: string;
}

export interface QueueRepo {
  /** In queue order. */
  list(): Promise<QueueRow[]>;
  upsert(r: QueueRow): Promise<void>;
  remove(id: string): Promise<void>;
}

export function queueRepo(db: SqlExecutor): QueueRepo {
  return {
    async list() {
      const rows = await db.select<{ id: string; pos: number; task_json: string; job_json: string }>(
        'SELECT id, pos, task_json, job_json FROM queue_tasks ORDER BY pos',
      );
      return rows.map((r) => ({ id: r.id, pos: r.pos, taskJson: r.task_json, jobJson: r.job_json }));
    },
    async upsert(r) {
      await db.execute(
        `INSERT INTO queue_tasks (id, pos, task_json, job_json) VALUES (?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET pos = excluded.pos, task_json = excluded.task_json, job_json = excluded.job_json`,
        [r.id, r.pos, r.taskJson, r.jobJson],
      );
    },
    async remove(id) {
      await db.execute('DELETE FROM queue_tasks WHERE id = ?', [id]);
    },
  };
}
