import { defineConfig } from '@playwright/test';
import { APP_PORT } from './e2e/visual/app';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/.results',
  fullyParallel: true,
  // The default, half the cores, starves whatever else runs on this machine.
  workers: 2,
  reporter: 'list',
  use: {
    channel: 'msedge',
    viewport: { width: 1000, height: 680 },
    reducedMotion: 'reduce',
  },
  webServer: [
    { command: `npm run dev:fake -- --port ${APP_PORT}`, url: `http://localhost:${APP_PORT}/`, reuseExistingServer: true },
    { command: 'npm run mocks', url: 'http://127.0.0.1:5178/round2/hybrid.html', reuseExistingServer: true },
  ],
});
