import type { Theme, WindowApi } from '../types';

export interface FakeWindow extends WindowApi {
  readonly calls: string[];
  setTheme(t: Theme): void;
  /** What Alt+F4 does in the real window. */
  requestSystemClose(): void;
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Without a fixed theme it follows the browser's color scheme, so Playwright's emulateMedia drives it. */
export function createFakeWindow(fixed?: Theme, language = 'zh-CN'): FakeWindow {
  const calls: string[] = [];
  const handlers = new Set<(t: Theme) => void>();
  const mq = !fixed && typeof matchMedia === 'function' ? matchMedia(DARK_QUERY) : null;
  let current: Theme = fixed ?? (mq?.matches ? 'dark' : 'light');

  const setTheme = (t: Theme) => {
    if (t === current) return;
    current = t;
    handlers.forEach((h) => h(t));
  };
  mq?.addEventListener('change', (e) => setTheme(e.matches ? 'dark' : 'light'));

  const closeHandlers = new Set<() => void>();
  const record = (name: string) => async () => {
    calls.push(name);
  };
  return {
    calls,
    setTheme,
    requestSystemClose: () => closeHandlers.forEach((h) => h()),
    minimize: record('minimize'),
    toggleMaximize: record('toggleMaximize'),
    show: record('show'),
    focus: record('focus'),
    destroy: record('destroy'),
    theme: async () => current,
    language: () => language,
    onThemeChange(h) {
      handlers.add(h);
      return () => handlers.delete(h);
    },
    onCloseRequested(h) {
      closeHandlers.add(h);
      return () => closeHandlers.delete(h);
    },
  };
}
