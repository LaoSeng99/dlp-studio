import { expect, test } from '@playwright/test';
import { SKINS, openApp } from './app';

const state = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const st = (window as any).__dlp.store.app.getState();
    return { settings: st.settings, skin: st.resolvedSkin };
  });

for (const skin of SKINS) {
  test(`settings · ${skin}`, async ({ page }) => {
    const errors = await openApp(page, skin, 'settings');
    await expect(page).toHaveScreenshot(`settings-${skin}.png`, { animations: 'disabled' });
    expect(errors).toEqual([]);
  });
}

test('settings · controls write through the store', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'settings');

  const stepper = page.getByRole('group', { name: '同时下载' });
  await stepper.getByRole('button', { name: '增加' }).click();
  await expect(stepper.locator('b')).toHaveText('3');
  expect((await state(page)).settings.downloadLimit).toBe(3);

  await page.getByRole('radio', { name: '暖色' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-skin', 'warm');

  await page.getByRole('switch', { name: '下载完成后通知' }).click();
  expect((await state(page)).settings.notifyOnDone).toBe(false);

  await page.getByRole('button', { name: '更改' }).first().click();
  await expect(page.getByTitle('D:\\Downloads\\dlp-studio')).toBeVisible();
  expect((await state(page)).settings.videoDir).toBe('D:\\Downloads\\dlp-studio');
  expect(errors).toEqual([]);
});

test('nav 组件 scrolls the settings page to the component card', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 480 });
  await openApp(page, 'dark', 'queue');
  await page.getByRole('button', { name: '组件' }).click();
  const card = page.locator('[data-anchor="deps"]');
  await expect(card).toBeInViewport({ ratio: 0.9 });
  await expect(page.getByRole('button', { name: '设置' })).toHaveAttribute('aria-current', 'page');
  await expect
    .poll(() =>
      card.evaluate((el) => {
        const scrolled: string[] = [];
        for (let p = el.parentElement; p; p = p.parentElement) if (p.scrollTop > 0) scrolled.push(p.className);
        return scrolled.length === 1 && /set/.test(scrolled[0]) && document.scrollingElement!.scrollTop === 0;
      }),
    )
    .toBe(true);
});

test('update · dot on the nav, update from settings, dot gone', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'settings', 'update');
  const dot = page.getByRole('img', { name: '有新版本' });
  await expect(dot).toBeVisible();
  await expect(page).toHaveScreenshot('settings-update-dark.png', { animations: 'disabled' });

  await page.getByRole('button', { name: '更新到 2026.12.01' }).click();
  await expect(page.getByText('yt-dlp 已更新到 2026.12.01')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: '检查更新' }).first()).toBeVisible();
  await expect(dot).toBeHidden();
  await expect(page.getByText('2026.12.01 · 有新版本时提醒')).toBeVisible();
  expect(errors).toEqual([]);
});

test('update · a new version of the app itself: dot on the nav, the button opens the release page', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'queue', 'app-update');
  await expect(page.getByRole('img', { name: '有新版本' })).toHaveAttribute('title', 'dlp-studio 有新版本');
  await page.getByRole('button', { name: '组件' }).click();
  await page.getByRole('button', { name: '获取 v0.2.0' }).click();
  expect(await page.evaluate(() => (window as any).__dlp.platform.app.opened)).toBe(1);
  expect(errors).toEqual([]);
});
