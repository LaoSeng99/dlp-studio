import { getCurrentWindow } from '@tauri-apps/api/window';
import type { WindowApi } from '../types';

export function tauriWindow(): WindowApi {
  const w = getCurrentWindow();
  return {
    minimize: () => w.minimize(),
    toggleMaximize: () => w.toggleMaximize(),
    show: () => w.show(),
    close: () => w.close(),
    theme: async () => ((await w.theme()) === 'dark' ? 'dark' : 'light'),
    onThemeChange(h) {
      let off: (() => void) | null = null;
      let dropped = false;
      w.onThemeChanged(({ payload }) => h(payload === 'dark' ? 'dark' : 'light')).then((un) => {
        if (dropped) un();
        else off = un;
      });
      return () => {
        dropped = true;
        off?.();
      };
    },
  };
}
