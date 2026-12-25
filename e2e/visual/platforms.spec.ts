import { expect, test } from '@playwright/test';
import { openApp, sideBySide, SKINS } from './app';

// Side-by-side images for a human to judge; no pixel asserts.
for (const skin of SKINS) {
  test(`platforms vs mock · ${skin}`, async ({ page, browser }) => {
    const errors = await openApp(page, skin, 'platforms');
    await expect(page.getByText(/^共 \d+ 个$/)).toBeVisible();
    await sideBySide(page, browser, `platforms-${skin}`, `platforms-${skin}`);
    expect(errors).toEqual([]);
  });
}

test('platforms · search highlights and counts; nothing found points at the generic extractor', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'platforms');
  const box = page.getByRole('textbox', { name: '搜索平台' });
  await box.fill('CLIPS');
  await expect(page.getByText(/^\d+ \/ \d+ 个$/)).toBeVisible();
  await expect(page.locator('mark').first()).toHaveText('clips');
  expect(await page.locator('mark').count()).toBe(await page.locator('[data-initial] div > div').count());
  await page.screenshot({ animations: 'disabled', path: 'e2e/visual/out/platforms-search.png' });
  await box.fill('没有');
  await expect(page.getByText('没有找到「没有」')).toBeVisible();
  await expect(page.getByRole('button', { name: '跳到 A' })).toBeDisabled();
  expect(errors).toEqual([]);
});

test('platforms · the rail jumps; broken ones are marked', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'platforms');
  await page.getByRole('button', { name: '跳到 S' }).click();
  await expect(page.getByRole('region', { name: 'S', exact: true })).toBeInViewport();
  await page.getByRole('button', { name: '跳到 #' }).click();
  await expect(page.getByTitle('7reel：yt-dlp 标注为暂时不可用')).toBeInViewport();
  expect(errors).toEqual([]);
});

test('platforms · a failure shows why and can be tried again', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'queue');
  await page.evaluate(() => {
    const { platform, store } = (window as any).__dlp;
    const run = platform.runner.run;
    platform.runner.run = async (_id: string, _args: string[], on: (ev: unknown) => void) => {
      platform.runner.run = run;
      on({ type: 'line', stream: 'stderr', text: 'ERROR: broken install' });
      on({ type: 'exit', code: 1, cancelled: false });
    };
    store.app.getState().setView('platforms');
  });
  await expect(page.getByRole('alert')).toHaveText('ERROR: broken install');
  await page.getByRole('button', { name: '重试' }).click();
  await expect(page.getByText(/^共 \d+ 个$/)).toBeVisible();
  expect(errors).toEqual([]);
});
