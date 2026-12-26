import { type Settings, type Skin, defaultSettings, encodeSettings, resolveSkin } from '../../core/settings';
import { msg } from '../../shared/msg';
import { type Slice, errText } from '../types';

export interface SettingsSlice {
  settings: Settings;
  resolvedSkin: Skin;
  /** Throws at once on an invalid value or before boot. Otherwise memory changes first and the promise never rejects. */
  updateSettings(patch: Partial<Settings>): Promise<void>;
}

export const createSettingsSlice: Slice<SettingsSlice> = (set, get, { platform, pools }) => {
  let writes: Promise<void> = Promise.resolve();
  const initial = defaultSettings({ videoDir: '', musicDir: '' });
  return {
    settings: initial,
    resolvedSkin: resolveSkin(initial.skin, 'light'),
    updateSettings(patch) {
      if (get().boot !== 'ready') throw new Error('settings are not loaded yet');
      const rows = encodeSettings(patch);
      const prev = get().settings;
      const known = Object.fromEntries(rows.map(([k]) => [k, patch[k as keyof Settings]])) as Partial<Settings>;
      const next: Settings = { ...prev, ...known };
      set({ settings: next, resolvedSkin: resolveSkin(next.skin, get().systemTheme) });
      if (next.downloadLimit !== prev.downloadLimit) pools.download.setLimit(next.downloadLimit);
      if (next.prefetchLimit !== prev.prefetchLimit) pools.prefetch.setLimit(next.prefetchLimit);

      // Chained so the database ends with the same value as memory; parallel invokes may land out of order.
      const done = writes.then(async () => {
        for (const [k, v] of rows) await platform.db.settings.set(k, v);
      });
      writes = done.catch(() => {});
      return done.catch((e) => get().showToast(msg('toast.settingsNotSaved', { why: errText(e) })));
    },
  };
};
