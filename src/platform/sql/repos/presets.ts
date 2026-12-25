import type { SqlExecutor } from '../executor';

/** One of the user's own presets; the built-in ones live in code. */
export interface PresetRow {
  id: string;
  name: string;
  base: string;
  optsJson: string;
  createdAt: number;
}

export interface PresetsRepo {
  /** Oldest first. */
  list(): Promise<PresetRow[]>;
  upsert(r: PresetRow): Promise<void>;
  remove(id: string): Promise<void>;
}

export const presetsRepo = (db: SqlExecutor): PresetsRepo => ({
  list: () => db.select<PresetRow>('SELECT id, name, base, opts_json AS "optsJson", created_at AS "createdAt" FROM presets ORDER BY created_at, id'),
  async upsert(r) {
    await db.execute(
      `INSERT INTO presets (id, name, base, opts_json, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET name = excluded.name, base = excluded.base, opts_json = excluded.opts_json`,
      [r.id, r.name, r.base, r.optsJson, r.createdAt],
    );
  },
  async remove(id) {
    await db.execute('DELETE FROM presets WHERE id = ?', [id]);
  },
});