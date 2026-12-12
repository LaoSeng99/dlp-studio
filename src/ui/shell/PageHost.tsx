import type { ComponentType } from 'react';
import type { View } from '../../core/view';
import { useApp } from '../../store/context';
import { HistoryPage } from '../pages/history/HistoryPage';
import { ListsPage } from '../pages/lists/ListsPage';
import { PlatformsPage } from '../pages/platforms/PlatformsPage';
import { PresetsPage } from '../pages/presets/PresetsPage';
import { QueuePage } from '../pages/queue/QueuePage';
import { SettingsPage } from '../pages/settings/SettingsPage';
import { SetupPage } from '../pages/setup/SetupPage';
import s from './AppShell.module.css';

const PAGES: Record<View, ComponentType> = {
  queue: QueuePage,
  lists: ListsPage,
  history: HistoryPage,
  presets: PresetsPage,
  platforms: PlatformsPage,
  settings: SettingsPage,
  setup: SetupPage,
};

/** key={view} remounts the page, so the old one vanishes and the new one replays its enter stagger. */
export function PageHost() {
  const view = useApp((st) => st.view);
  const Page = PAGES[view];
  return (
    <main key={view} className={s.main}>
      <Page />
    </main>
  );
}
