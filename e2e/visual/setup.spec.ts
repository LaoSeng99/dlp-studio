import { expect, test } from '@playwright/test';
import { openSetup } from './app';

test('setup · dark', async ({ page }) => {
  const errors = await openSetup(page, 'dark');
  await expect(page).toHaveScreenshot('setup-dark.png', { animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('setup · retry finishes and enters the queue', async ({ page }) => {
  const errors = await openSetup(page, 'dark');
  const go = page.getByRole('button', { name: '开始使用' });
  await expect(go).toBeDisabled();
  await page.evaluate(() => (window as any).__dlp.store.app.getState().retry('ffmpeg'));
  await page.getByRole('button', { name: /重试/ }).click();
  await expect(page.locator('[data-dep="deno"]')).toHaveAttribute('data-state', 'done', { timeout: 15_000 });
  await expect(page.locator('[data-dep="ffmpeg"]')).toHaveAttribute('data-state', 'done', { timeout: 15_000 });
  await go.click();
  await expect(page.locator('nav')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__dlp.store.app.getState().view)).toBe('queue');
  expect(errors).toEqual([]);
});
