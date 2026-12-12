import type { BindParams, SqlJsStatic } from 'sql.js';
import type { SqlExecutor } from '../sql/executor';

const MIGRATIONS = import.meta.glob<string>('../../../src-tauri/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
});

export const migrationFiles = (): string[] => Object.keys(MIGRATIONS).sort();

const bind = (params: unknown[]) => params.map((p) => (typeof p === 'boolean' ? Number(p) : p)) as BindParams;

/** Errors reject with a string, as plugin-sql's invoke does. */
async function guard<T>(fn: () => T): Promise<T> {
  try {
    return fn();
  } catch (e) {
    throw e instanceof Error ? e.message : String(e);
  }
}

/** In-memory database running the same migration files Rust registers, with sqlx's foreign_keys default. */
export function openSqlJsDb(SQL: SqlJsStatic): SqlExecutor {
  const db = new SQL.Database();
  db.exec('PRAGMA foreign_keys = ON');
  for (const file of migrationFiles()) db.exec(MIGRATIONS[file]);

  return {
    execute: (sql, params = []) =>
      guard(() => {
        db.run(sql, bind(params));
        const rowsAffected = db.getRowsModified();
        const id = db.exec('SELECT last_insert_rowid()')[0]?.values[0]?.[0];
        return { rowsAffected, lastInsertId: typeof id === 'number' ? id : null };
      }),
    select: <T,>(sql: string, params: unknown[] = []) =>
      guard(() => {
        const stmt = db.prepare(sql);
        try {
          stmt.bind(bind(params));
          const rows: T[] = [];
          while (stmt.step()) rows.push(stmt.getAsObject() as T);
          return rows;
        } finally {
          stmt.free();
        }
      }),
  };
}

export async function loadBrowserSqlJs(): Promise<SqlJsStatic> {
  const [{ default: initSqlJs }, { default: wasmUrl }] = await Promise.all([
    import('sql.js'),
    import('sql.js/dist/sql-wasm-browser.wasm?url'),
  ]);
  return initSqlJs({ locateFile: () => wasmUrl });
}
