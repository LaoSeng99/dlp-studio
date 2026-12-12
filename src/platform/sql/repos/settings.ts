import type { SqlExecutor } from '../executor';

export interface SettingsRepo {
  getAll(): Promise<Record<string, string>>;
  set(key: string, value: string): Promise<void>;
}

export function settingsRepo(db: SqlExecutor): SettingsRepo {
  return {
    async getAll() {
      const rows = await db.select<{ key: string; value: string }>('SELECT key, value FROM settings');
      return Object.fromEntries(rows.map((r) => [r.key, r.value]));
    },
    async set(key, value) {
      await db.execute(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        [key, value],
      );
    },
  };
}
