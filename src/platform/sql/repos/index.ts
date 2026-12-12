import type { SqlExecutor } from '../executor';
import { type SettingsRepo, settingsRepo } from './settings';

export type { SettingsRepo } from './settings';

export interface Repos {
  settings: SettingsRepo;
}

export const createRepos = (db: SqlExecutor): Repos => ({ settings: settingsRepo(db) });
