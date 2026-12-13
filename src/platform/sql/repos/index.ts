import type { SqlExecutor } from '../executor';
import { type HistoryRepo, historyRepo } from './history';
import { type SettingsRepo, settingsRepo } from './settings';

export type { HistoryRepo, NewHistoryRow, SourceQuery } from './history';
export type { SettingsRepo } from './settings';

export interface Repos {
  settings: SettingsRepo;
  history: HistoryRepo;
}

export const createRepos = (db: SqlExecutor): Repos => ({ settings: settingsRepo(db), history: historyRepo(db) });
