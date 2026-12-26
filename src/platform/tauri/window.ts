import { getCurrentWindow } from '@tauri-apps/api/window';
import type { WindowApi } from '../types';

export function tauriWindow(): WindowApi {
  const w = getCurrentWindow();
  return {
    minimize: () => w.minimize(),
    toggleMaximize: () => w.toggleMaximize(),
    show: () => w.show(),
    focus: async () => {
      await w.unminimize();
      await w.setFocus();
    },
    destroy: () => w.destroy(),
    theme: async () => ((await w.theme()) === 'dark' ? 'dark' : 'light'),
    language: () => navigator.language,
    onThemeChange: (h) => unlistenLater(w.onThemeChanged(({ payload }) => h(payload === 'dark' ? 'dark' : 'light'))),
    onCloseRequested: (h) =>
      unlistenLater(
        w.onCloseRequested((e) => {
          e.preventDefault();
          h();
        }),
      ),
  };
}

function unlistenLater(pending: Promise<() => void>): () => void {
  let off: (() => void) | null = null;
  let dropped = false;
  pending.then((un) => {
    if (dropped) un();
    else off = un;
  });
  return () => {
    dropped = true;
    off?.();
  };
}
