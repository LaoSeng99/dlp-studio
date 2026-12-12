import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/.results',
  fullyParallel: true,
  reporter: 'list',
  use: {
    channel: 'msedge',
    viewport: { width: 1000, height: 680 },
    reducedMotion: 'reduce',
  },
  webServer: [
    { command: 'npm run dev:fake', url: 'http://localhost:1420/', reuseExistingServer: true },
    { command: 'npm run mocks', url: 'http://127.0.0.1:5178/round2/hybrid.html', reuseExistingServer: true },
  ],
});
