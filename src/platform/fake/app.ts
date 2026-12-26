import type { AppApi } from '../types';

export interface FakeApp extends AppApi {
  /** What GitHub answers; a function may reject. */
  release: string | null | (() => Promise<string | null>);
  opened: number;
}

/** `app-update`: a newer version is out. */
export function createFakeApp(scenario: string | null): FakeApp {
  const app: FakeApp = {
    release: scenario === 'app-update' ? 'v0.2.0' : 'v0.1.0',
    opened: 0,
    version: async () => '0.1.0',
    latest: async () => (typeof app.release === 'function' ? app.release() : app.release),
    async openReleases() {
      app.opened++;
    },
  };
  return app;
}
