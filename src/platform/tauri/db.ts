import Database from '@tauri-apps/plugin-sql';
import { type SqlExecutor, sqlParams } from '../sql/executor';

/** autoCreate:false stops plugin-sql from creating app_config_dir; Rust creates the file at startup. */
export async function openTauriDb(dbUrl: string): Promise<SqlExecutor> {
  const db = await Database.load(dbUrl, { autoCreate: false });
  return {
    async execute(sql, params = []) {
      const r = await db.execute(sql, sqlParams(params));
      return { rowsAffected: r.rowsAffected, lastInsertId: r.lastInsertId ?? null };
    },
    select: <T,>(sql: string, params: unknown[] = []) => db.select<T[]>(sql, sqlParams(params)),
  };
}
