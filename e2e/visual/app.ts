import { expect, type Page } from '@playwright/test';

export const SKINS = ['dark', 'warm', 'neutral'] as const;
export type Skin = (typeof SKINS)[number];

export const APP_URL = 'http://localhost:1420/';
export const MOCK_URL = 'http://127.0.0.1:5178/round2/hybrid.html';

/** Opens the fake-mode app, waits for boot and applies a skin through the store, as the settings page will. */
export async function openApp(page: Page, skin: Skin): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP_URL);
  await page.waitForFunction(() => (window as any).__dlp?.store.app.getState().boot === 'ready');
  await page.evaluate(async (s) => {
    const st = (window as any).__dlp.store.app.getState();
    st.setView('queue');
    await st.updateSettings({ skin: s });
  }, skin);
  await expect(page.locator('html')).toHaveAttribute('data-skin', skin);
  return errors;
}
