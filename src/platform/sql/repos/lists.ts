import type { SqlExecutor } from '../executor';

export interface ListRow {
  id: string;
  name: string;
  presetId: string;
  outputDir: string;
  createdAt: number;
  redownloadNext: boolean;
  lastSyncedAt: number | null;
}

/** A channel or playlist in a list. Everything after `position` is what the last check or sync found. */
export interface ListItemRow {
  id: string;
  listId: string;
  url: string;
  position: number;
  name: string | null;
  avatar: string | null;
  banner: string | null;
  total: number | null;
  recorded: number | null;
  fresh: number | null;
  lastSyncedAt: number | null;
}

export interface ListsRepo {
  /** Lists by creation, items by position. */
  load(): Promise<{ lists: ListRow[]; items: ListItemRow[] }>;
  /** Leaves nothing behind when an item cannot be added. */
  create(l: ListRow, items: ListItemRow[]): Promise<void>;
  update(id: string, patch: Partial<Omit<ListRow, 'id'>>): Promise<void>;
  /** Its items go with it. */
  remove(id: string): Promise<void>;
  addItem(it: ListItemRow): Promise<void>;
  updateItem(id: string, patch: Partial<Omit<ListItemRow, 'id' | 'listId'>>): Promise<void>;
  removeItem(id: string): Promise<void>;
}

const LIST_COLUMNS: Record<keyof ListRow, string> = {
  id: 'id',
  name: 'name',
  presetId: 'preset_id',
  outputDir: 'output_dir',
  createdAt: 'created_at',
  redownloadNext: 'redownload_next',
  lastSyncedAt: 'last_synced_at',
};

const ITEM_COLUMNS: Record<keyof ListItemRow, string> = {
  id: 'id',
  listId: 'list_id',
  url: 'url',
  position: 'position',
  name: 'name',
  avatar: 'thumbnail',
  banner: 'banner',
  total: 'total',
  recorded: 'recorded',
  fresh: 'fresh',
  lastSyncedAt: 'last_synced_at',
};

export function listsRepo(db: SqlExecutor): ListsRepo {
  const insert = <T extends object>(table: string, columns: Record<keyof T, string>, row: T) => {
    const keys = Object.keys(columns) as (keyof T)[];
    return db.execute(
      `INSERT INTO ${table} (${keys.map((k) => columns[k]).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
      keys.map((k) => row[k]),
    );
  };
  const patch = async <T extends object>(table: string, columns: Record<keyof T, string>, id: string, p: Partial<T>) => {
    const keys = (Object.keys(p) as (keyof T)[]).filter((k) => p[k] !== undefined);
    if (keys.length === 0) return;
    await db.execute(`UPDATE ${table} SET ${keys.map((k) => `${columns[k]} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => p[k]), id]);
  };
  const select = <T extends object>(table: string, columns: Record<keyof T, string>, order: string) =>
    db.select<T>(`SELECT ${(Object.keys(columns) as (keyof T)[]).map((k) => `${columns[k]} AS "${String(k)}"`).join(', ')} FROM ${table} ORDER BY ${order}`);

  return {
    async load() {
      const lists = await select<ListRow>('lists', LIST_COLUMNS, 'created_at, id');
      const items = await select<ListItemRow>('list_items', ITEM_COLUMNS, 'position, id');
      return { lists: lists.map((l) => ({ ...l, redownloadNext: Boolean(l.redownloadNext) })), items };
    },
    async create(l, items) {
      await insert('lists', LIST_COLUMNS, l);
      try {
        for (const it of items) await insert('list_items', ITEM_COLUMNS, it);
      } catch (e) {
        await db.execute('DELETE FROM lists WHERE id = ?', [l.id]);
        throw e;
      }
    },
    update: (id, p) => patch<ListRow>('lists', LIST_COLUMNS, id, p),
    async remove(id) {
      await db.execute('DELETE FROM lists WHERE id = ?', [id]);
    },
    async addItem(it) {
      await insert('list_items', ITEM_COLUMNS, it);
    },
    updateItem: (id, p) => patch<ListItemRow>('list_items', ITEM_COLUMNS, id, p),
    async removeItem(id) {
      await db.execute('DELETE FROM list_items WHERE id = ?', [id]);
    },
  };
}
