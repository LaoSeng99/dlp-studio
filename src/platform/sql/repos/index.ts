import type { SqlExecutor } from '../executor';
import { type HistoryRepo, historyRepo } from './history';
import { type ListsRepo, listsRepo } from './lists';
import { type PresetsRepo, presetsRepo } from './presets';
import { type QueueRepo, queueRepo } from './queue';
import { type SettingsRepo, settingsRepo } from './settings';

export type { HistoryRepo, NewHistoryRow, SourceQuery } from './history';
export type { ListItemRow, ListRow, ListsRepo } from './lists';
export type { PresetRow, PresetsRepo } from './presets';
export type { QueueRepo, QueueRow } from './queue';
export type { SettingsRepo } from './settings';

export interface Repos {
  settings: SettingsRepo;
  history: HistoryRepo;
  queue: QueueRepo;
  lists: ListsRepo;
  presets: PresetsRepo;
}

export const createRepos = (db: SqlExecutor): Repos => ({ settings: settingsRepo(db), history: historyRepo(db), queue: queueRepo(db), lists: listsRepo(db), presets: presetsRepo(db) });
