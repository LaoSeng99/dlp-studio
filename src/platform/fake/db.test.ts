import initSqlJs from 'sql.js';
import { describe, expect, it, vi } from 'vitest';
import { msg } from '../../shared/msg';
import { lazyExecutor } from '../sql/executor';
import { type NewHistoryRow, historyRepo } from '../sql/repos/history';
import { settingsRepo } from '../sql/repos/settings';
import { migrationFiles, openSqlJsDb } from './db';

const open = async () => openSqlJsDb(await initSqlJs());

const HISTORY = `INSERT INTO history (kind, status, url, preset_id, args_json, finished_at) VALUES (?, ?, ?, ?, ?, ?)`;

describe('sql.js database', () => {
  it('runs the migration files Rust registers', async () => {
    expect(migrationFiles()).toEqual([
      '../../../src-tauri/migrations/001_init.sql',
      '../../../src-tauri/migrations/002_history_url_key.sql',
      '../../../src-tauri/migrations/003_queue.sql',
      '../../../src-tauri/migrations/004_list_items_banner.sql',
      '../../../src-tauri/migrations/005_history_job.sql',
      '../../../src-tauri/migrations/006_history_error_msg.sql',
    ]);
    const db = await open();
    const tables = await db.select<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    );
    expect(tables.map((t) => t.name)).toEqual(['history', 'list_items', 'lists', 'presets', 'queue_tasks', 'settings']);
  });

  it('enforces foreign keys like sqlx does', async () => {
    const db = await open();
    await expect(
      db.execute('INSERT INTO list_items (id, list_id, url, position) VALUES (?, ?, ?, ?)', ['i1', 'nope', 'https://example.com/c', 0]),
    ).rejects.toMatch(/FOREIGN KEY/);
  });

  it('cascades list deletion to its items', async () => {
    const db = await open();
    await db.execute('INSERT INTO lists (id, name, preset_id, output_dir, created_at) VALUES (?, ?, ?, ?, ?)', ['l1', 'CC', 'video-best', 'D:\\L', 1]);
    await db.execute('INSERT INTO list_items (id, list_id, url, position) VALUES (?, ?, ?, ?)', ['i1', 'l1', 'https://example.com/c', 0]);
    await db.execute('DELETE FROM lists WHERE id = ?', ['l1']);
    expect(await db.select('SELECT * FROM list_items')).toEqual([]);
  });

  it('rejects values outside the CHECK constraints with a string', async () => {
    const db = await open();
    const err = await db.execute(HISTORY, ['video', 'cancelled', 'https://example.com/v', 'video-best', '[]', 1]).catch((e: unknown) => e);
    expect(typeof err).toBe('string');
    expect(err).toMatch(/CHECK/);
  });

  it('history ids increase and lastInsertId reports them', async () => {
    const db = await open();
    const a = await db.execute(HISTORY, ['video', 'done', 'https://example.com/a', 'video-best', '[]', 1]);
    const b = await db.execute(HISTORY, ['music', 'failed', 'https://example.com/b', 'music-best', '[]', 2]);
    expect(a).toEqual({ rowsAffected: 1, lastInsertId: 1 });
    expect(b.lastInsertId).toBe(2);
  });

  it('binds booleans as 0 and 1', async () => {
    const db = await open();
    await db.execute('INSERT INTO lists (id, name, preset_id, output_dir, created_at, redownload_next) VALUES (?, ?, ?, ?, ?, ?)', ['l1', 'CC', 'video-best', 'D:\\L', 1, true]);
    expect(await db.select('SELECT redownload_next FROM lists')).toEqual([{ redownload_next: 1 }]);
  });
});

describe('settings repo', () => {
  it('upserts and reads back every key', async () => {
    const repo = settingsRepo(await open());
    expect(await repo.getAll()).toEqual({});
    await repo.set('skin', '"dark"');
    await repo.set('downloadLimit', '2');
    await repo.set('skin', '"warm"');
    expect(await repo.getAll()).toEqual({ skin: '"warm"', downloadLimit: '2' });
  });
});

describe('history repo', () => {
  it('insert maps every field to its column and returns the id', async () => {
    const db = await open();
    const repo = historyRepo(db);
    const row: NewHistoryRow = {
      kind: 'video', status: 'failed', url: 'https://example.com/v', urlKey: 'example.com/v', host: 'example.com', title: 'T', uploader: null,
      thumbnail: null, extractor: 'Generic', videoId: 'v', filePath: null, sizeBytes: 12, presetId: 'video-best',
      listId: null, argsJson: '[]', jobJson: null, error: 'boom', startedAt: 5, finishedAt: 9,
    };
    expect(await repo.insert(row)).toBe(1);
    expect(await repo.insert({ ...row, status: 'done' })).toBe(2);
    expect((await db.select('SELECT * FROM history WHERE id = 1'))[0]).toEqual({
      id: 1, kind: 'video', status: 'failed', url: 'https://example.com/v', host: 'example.com', title: 'T', uploader: null,
      thumbnail: null, extractor: 'Generic', video_id: 'v', file_path: null, size_bytes: 12, preset_id: 'video-best',
      list_id: null, args_json: '[]', job_json: null, error: 'boom', error_msg: null, started_at: 5, finished_at: 9, url_key: 'example.com/v',
    });
  });

  it('an error reads back as it was written, whether text or a translatable message', async () => {
    const db = await open();
    const repo = historyRepo(db);
    const row = (error: NewHistoryRow['error']): NewHistoryRow => ({
      kind: 'video', status: 'failed', url: 'https://example.com/v', urlKey: null, host: null, title: null, uploader: null, thumbnail: null, extractor: null,
      videoId: null, filePath: null, sizeBytes: null, presetId: 'video-best', listId: null, argsJson: '[]', jobJson: null, error, startedAt: null, finishedAt: 9,
    });
    const errors = [null, 'KeyError: x', msg('error.denied', { status: '403' })];
    for (const e of errors) await repo.insert(row(e));
    expect((await repo.page({ status: 'all', source: 'all', q: '' }, null, 9)).map((h) => h.error)).toEqual([...errors].reverse());
    expect((await repo.rows([3]))[0]).toMatchObject({ error: errors[2], job: null });
    expect((await repo.rows([3]))[0]).not.toHaveProperty('errorMsg');
    expect(await db.select('SELECT error FROM history WHERE id = 3')).toEqual([{ error: null }]);
  });

  it('findDone matches done rows by url_key or by extractor and id, latest first', async () => {
    const repo = historyRepo(await open());
    const base: NewHistoryRow = {
      kind: 'video', status: 'done', url: 'https://example.com/a?t=1', urlKey: 'example.com/a', host: 'example.com', title: 'A', uploader: null,
      thumbnail: null, extractor: 'Site', videoId: 'a1', filePath: 'D:\\V\\A.mp4', sizeBytes: null, presetId: 'video-best',
      listId: null, argsJson: '[]', jobJson: null, error: null, startedAt: null, finishedAt: 10,
    };
    await repo.insert(base);
    await repo.insert({ ...base, title: 'A again', finishedAt: 20 });
    await repo.insert({ ...base, status: 'failed', urlKey: 'example.com/f', videoId: 'f1', finishedAt: 30 });
    expect(await repo.findDone({ urlKey: 'example.com/a' })).toEqual({ title: 'A again', filePath: 'D:\\V\\A.mp4', finishedAt: 20 });
    expect(await repo.findDone({ urlKey: 'example.com/other', extractor: 'Site', videoId: 'a1' })).toMatchObject({ title: 'A again' });
    expect(await repo.findDone({ urlKey: 'example.com/f' })).toBeNull();
    expect(await repo.findDone({ urlKey: 'example.com/other', extractor: 'Site' })).toBeNull();
    expect(await repo.findDone({ urlKey: null })).toBeNull();
  });
});

describe('lazyExecutor', () => {
  it('opens once on first use and retries after a failed open', async () => {
    const real = await open();
    const opener = vi.fn().mockRejectedValueOnce('locked').mockResolvedValue(real);
    const db = lazyExecutor(opener);
    expect(opener).not.toHaveBeenCalled();
    await expect(db.select('SELECT 1')).rejects.toBe('locked');
    await db.select('SELECT 1');
    await db.execute("INSERT INTO settings (key, value) VALUES ('a', '1')");
    expect(opener).toHaveBeenCalledTimes(2);
  });
});
