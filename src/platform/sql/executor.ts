export interface ExecResult {
  rowsAffected: number;
  lastInsertId: number | null;
}

/** Placeholders are plain `?`, bound in order; both sqlx and sql.js accept them. */
export interface SqlExecutor {
  execute(sql: string, params?: unknown[]): Promise<ExecResult>;
  select<T>(sql: string, params?: unknown[]): Promise<T[]>;
}

/** Defers opening until the first query; a failed open is retried on the next query. */
export function lazyExecutor(open: () => Promise<SqlExecutor>): SqlExecutor {
  let pending: Promise<SqlExecutor> | null = null;
  const get = () => {
    pending ??= open().catch((e) => {
      pending = null;
      throw e;
    });
    return pending;
  };
  return {
    execute: async (sql, params) => (await get()).execute(sql, params),
    select: async <T,>(sql: string, params?: unknown[]) => (await get()).select<T>(sql, params),
  };
}
