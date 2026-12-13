import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { openApp } from './app';

const OUT = 'e2e/visual/out';

test('commands · a card opens what it ran: yt-dlp, ffprobe, the remux, ffprobe again (round7 C1)', async ({ page, browser, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors = await openApp(page, 'dark');
  await page.evaluate(() => (window as any).__dlp.store.app.getState().addFromText('https://cdn.example/hls/disguised/master.m3u8?t=secret'));
  await page.getByRole('dialog', { name: '给这个文件起个名字' }).getByRole('button', { name: '用默认名' }).click();
  const card = page.locator('article[data-status="done"]');
  await expect(card).toBeVisible({ timeout: 15_000 });

  await card.getByRole('button', { name: '命令' }).click();
  const sheet = page.getByRole('region', { name: '命令' });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(/执行过的命令$/)).toBeVisible();
  await expect(sheet.locator('b')).toHaveText(['yt-dlp', 'ffprobe', 'ffmpeg', 'ffprobe']);
  await expect(sheet.getByText('封装后再检查')).toBeVisible();
  // Shown masked, copied in full.
  await expect(sheet.getByText('https://cdn.example/hls/disguised/master.m3u8?t=…')).toBeVisible();
  await expect(sheet.getByText('secret')).toHaveCount(0);
  await expect(page).toHaveScreenshot('cmd-task-dark.png', { animations: 'disabled' });

  const app = await page.screenshot({ animations: 'disabled', path: `${OUT}/cmd-task-app.png` });
  const side = await browser.newPage({ viewport: { width: 2100, height: 1500 } });
  const img = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;
  await side.setContent(`<body style="margin:0;display:flex;gap:24px;background:#888;font:14px sans-serif;align-items:flex-start">
    <figure style="margin:0"><figcaption>app</figcaption><img src="${img(app)}"></figure>
    <figure style="margin:0"><figcaption>docs/ui/round7/shots/C1.png</figcaption><img src="${img(readFileSync('docs/ui/round7/shots/C1.png'))}"></figure></body>`);
  await side.screenshot({ path: `${OUT}/cmd-task-side.png`, fullPage: true });

  await sheet.getByRole('button', { name: '复制 yt-dlp 命令' }).click();
  await expect(page.getByText('已复制，可以直接粘贴到 PowerShell 运行')).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^& '.+\\yt-dlp\\yt-dlp\.exe' --ignore-config /);
  expect(copied).toMatch(/ https:\/\/cdn\.example\/hls\/disguised\/master\.m3u8\?t=secret$/);

  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  expect(errors).toEqual([]);
});

test('commands · the top button shows the next paste; a new preset flashes what changed', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await page.getByRole('button', { name: '命令' }).click();
  const sheet = page.getByRole('region', { name: '命令' });
  await expect(sheet.getByText('粘贴即下载的命令')).toBeVisible();
  await expect(sheet.getByText('<url>', { exact: true })).toBeVisible();
  await expect(sheet.locator('[class*="chg"]')).toHaveCount(0);
  await expect(page).toHaveScreenshot('cmd-queue-dark.png', { animations: 'disabled' });

  await page.getByRole('textbox', { name: '链接' }).fill('https://example.com/v/ok');
  await expect(sheet.getByText('https://example.com/v/ok', { exact: true })).toBeVisible();
  await expect(sheet.locator('[class*="chg"]')).toHaveCount(0);

  await page.getByRole('radiogroup', { name: '规格' }).getByRole('radio', { name: '最高规格' }).click();
  await expect(sheet.locator('[class*="chg"]').first()).toBeVisible();
  await expect(sheet.locator('[class*="chg"]').filter({ hasText: 'mkv' })).toHaveCount(1);

  await page.getByRole('navigation').getByText('历史').click();
  await expect(sheet).toBeHidden();
  expect(errors).toEqual([]);
});

test('commands · a card waiting for a slot shows what it will run; clearing it closes the sheet', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await page.evaluate(async () => {
    const st = (window as any).__dlp.store.app.getState();
    await st.updateSettings({ downloadLimit: 1, prefetch: false });
    st.addFromText('https://example.com/v/slow\nhttps://example.com/v/ok');
  });
  const queued = page.locator('article[data-status="queued"]');
  await queued.getByRole('button', { name: '命令' }).click();
  const sheet = page.getByRole('region', { name: '命令' });
  await expect(sheet.getByText(/将要执行的命令$/)).toBeVisible();
  await queued.getByRole('button', { name: '取消' }).click();
  await expect(sheet).toBeHidden();
  expect(errors).toEqual([]);
});
