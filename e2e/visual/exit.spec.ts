import { expect, type Page, test } from '@playwright/test';
import { openApp } from './app';

const add = (page: Page, text: string) => page.evaluate((t) => (window as any).__dlp.store.app.getState().addFromText(t), text);
const calls = (page: Page) => page.evaluate(() => (window as any).__dlp.platform.win.calls as string[]);
const close = (page: Page) => page.getByTitle('关闭', { exact: true }).click();

for (const [scenario, skin] of [['exit', 'dark'], ['exit', 'warm'], ['exit-live', 'dark'], ['exit-saving', 'dark']] as const) {
  test(`${scenario} · ${skin}`, async ({ page }) => {
    await openApp(page, skin, 'queue', scenario);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page).toHaveScreenshot(`${scenario}-${skin}.png`, { animations: 'disabled' });
  });
}

test('exit · nothing unfinished closes at once', async ({ page }) => {
  await openApp(page, 'dark');
  await close(page);
  await expect.poll(() => calls(page)).toContain('destroy');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('exit · asks, 继续下载 leaves the download running, 退出 closes', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await add(page, 'https://example.com/v/slow');
  await close(page);
  const dialog = page.getByRole('dialog', { name: '还有 1 个任务没完成' });
  await expect(dialog.getByText('下次打开 App 时会接着下')).toBeVisible();
  await expect(dialog.getByRole('button', { name: '继续下载' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('article')).toHaveAttribute('data-status', 'running');
  expect(await calls(page)).not.toContain('destroy');

  await close(page);
  await dialog.getByRole('button', { name: '退出' }).click();
  await expect.poll(() => calls(page)).toContain('destroy');
  expect(errors).toEqual([]);
});

test('exit · Escape closes only the question, not the window under it', async ({ page }) => {
  await openApp(page, 'dark');
  await add(page, 'https://cdn.example.com/hls/master.m3u8');
  const name = page.getByRole('dialog', { name: '给这个文件起个名字' });
  await expect(name).toBeVisible();
  // As Alt+F4 does: the title bar is behind the name window.
  await page.evaluate(() => (window as any).__dlp.platform.win.requestSystemClose());
  const ask = page.getByRole('dialog', { name: '还有 1 个任务没完成' });
  await expect(ask).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ask).toHaveCount(0);
  await expect(name).toBeVisible();
});

test('exit · a recording is saved first', async ({ page }) => {
  await openApp(page, 'dark');
  await add(page, 'https://example.com/v/livestream-slow');
  await expect(page.getByText('录制中')).toBeVisible();
  await close(page);
  const ask = page.getByRole('dialog', { name: '还有 1 个任务没完成' });
  await expect(ask.getByText(/^录制中 0:/)).toBeVisible();
  await ask.getByRole('button', { name: '保存录像并退出' }).click();
  await expect(page.getByRole('dialog', { name: '正在保存录像' }).getByRole('button', { name: '不等了，直接退出' })).toBeVisible();
  await expect.poll(() => calls(page), { timeout: 15_000 }).toContain('destroy');
  const status = await page.evaluate(() => {
    const s = (window as any).__dlp.store.app.getState();
    return s.tasks[s.order[0]].status;
  });
  expect(status).toBe('done');
});
