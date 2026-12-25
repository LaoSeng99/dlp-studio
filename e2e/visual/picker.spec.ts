import { expect, type Page, test } from '@playwright/test';
import { openApp } from './app';

const paste = async (page: Page, url: string) => {
  await page.getByLabel('链接').fill(url);
  await page.getByLabel('链接').press('Enter');
};
const argsOf = (page: Page, n = 0) =>
  page.evaluate((i) => {
    const s = (window as any).__dlp.store.app.getState();
    return s.tasks[s.order[i]].segments.flatMap((x: { args: string[] }) => x.args) as string[];
  }, n);
const pickFirst = (page: Page) => page.getByRole('switch', { name: '粘贴后先选规格' }).click();

for (const skin of ['dark', 'warm'] as const) {
  for (const scenario of ['picker-rec', 'picker-diy']) {
    test(`${scenario} · ${skin}`, async ({ page }) => {
      await openApp(page, skin, 'queue', scenario);
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page).toHaveScreenshot(`${scenario}-${skin}.png`, { animations: 'disabled' });
    });
  }
}

for (const skin of ['dark', 'warm'] as const) {
  test(`picker-list · ${skin}`, async ({ page }) => {
    await openApp(page, skin, 'queue', 'picker-list');
    await expect(page.getByRole('radiogroup', { name: '下载范围' })).toBeVisible();
    await expect(page).toHaveScreenshot(`picker-list-${skin}.png`, { animations: 'disabled' });
    if (skin !== 'dark') return;
    await page.getByRole('radio', { name: '整个播放列表 · 24 个' }).click();
    await expect(page).toHaveScreenshot('picker-list-all-dark.png', { animations: 'disabled' });
    await page.getByRole('button', { name: '新建列表…' }).click();
    await expect(page).toHaveScreenshot('picker-list-new-dark.png', { animations: 'disabled' });
  });
}

test('picker · toggle, paste, combine by hand, download what the footer showed', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await pickFirst(page);
  await expect(page.getByText('之后粘贴的链接会先等你选规格，不会自动开始')).toBeVisible();
  await paste(page, 'https://example.com/v/ok');
  await page.getByRole('button', { name: '选择规格' }).click();

  const dialog = page.getByRole('dialog', { name: /^选择规格/ });
  await expect(dialog.getByRole('radio', { name: /^车机兼容/ })).toBeChecked();
  await dialog.getByRole('tab', { name: '自己搭配' }).click();
  await dialog.getByRole('radio', { name: /^1080p AV1/ }).check();
  await expect(dialog.getByText(/^MP4 里装 AV1/)).toBeVisible();
  await expect(dialog.getByRole('radio', { name: 'WEBM' })).toBeDisabled();
  await dialog.getByRole('radio', { name: /^Opus 160/ }).check();
  await dialog.getByRole('radio', { name: 'WEBM' }).click();
  // AAC does not fit WebM, so the container falls back.
  await dialog.getByRole('radio', { name: /^AAC/ }).check();
  await expect(dialog.getByRole('radio', { name: 'MKV' })).toHaveAttribute('aria-checked', 'true');
  await expect(dialog.locator('code')).toHaveText('-f 399+140 --merge-output-format mkv');
  await dialog.getByRole('button', { name: '用这个规格开始' }).click();

  const card = page.locator('article').first();
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 20_000 });
  await expect(card).toContainText('1080p AV1');
  expect((await argsOf(page)).join(' ')).toContain('-f 399+140 --merge-output-format mkv');
  expect(errors).toEqual([]);
});

test('picker · audio only shows output formats and says where it goes', async ({ page }) => {
  await openApp(page, 'dark');
  await pickFirst(page);
  await paste(page, 'https://example.com/v/ok');
  await page.getByRole('button', { name: '选择规格' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /^只要音频/ }).check();
  await expect(dialog.getByText(/存到音乐文件夹/)).toBeVisible();
  await dialog.getByRole('tab', { name: '自己搭配' }).click();
  await expect(dialog.getByRole('radio', { name: /不要视频/ })).toBeChecked();
  await dialog.getByRole('radio', { name: 'FLAC' }).click();
  await expect(dialog.getByText(/^FLAC 只会变大/)).toBeVisible();
  await expect(dialog.locator('code')).toHaveText('-f 251 -x --audio-format flac');
});

test('picker · the whole playlist becomes a new list; backing out returns to the picker', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await pickFirst(page);
  await paste(page, 'https://example.com/watch?v=ok&list=PLopen');
  await page.getByRole('button', { name: '选择规格' }).click();
  const picker = page.getByRole('dialog', { name: /^选择规格/ });
  await expect(picker.getByText('这个链接在播放列表「Open Movie Projects」里')).toBeVisible();
  await picker.getByRole('radio', { name: '整个播放列表 · 24 个' }).click();
  await expect(picker.getByText('整个播放列表用预设「视频·车机兼容」')).toBeVisible();
  await picker.getByRole('radio', { name: /^最高画质/ }).check();
  await expect(picker.getByText('整个播放列表用预设「视频·最高画质」')).toBeVisible();
  await picker.getByRole('button', { name: '新建列表…' }).click();

  const list = page.getByRole('dialog', { name: '新建列表' });
  await expect(list.getByLabel('名字')).toHaveValue('Open Movie Projects');
  await expect(list.getByLabel('频道')).toHaveValue('https://example.com/playlist?list=PLopen');
  await expect(list.getByLabel('预设')).toHaveValue('video-best');
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(picker).toBeVisible();

  await picker.getByRole('button', { name: '新建列表…' }).click();
  await list.getByRole('button', { name: '创建' }).click();
  await expect(page.getByRole('heading', { name: 'Open Movie Projects' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: '下载', exact: true }).click();
  await expect(page.getByText('粘贴链接开始下载')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a pasted playlist link opens the new list; its name fills in unless one was typed', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  const link = 'https://example.com/playlist?list=PLopen';
  const list = page.getByRole('dialog', { name: '新建列表' });
  await paste(page, link);
  await expect(list.getByLabel('频道')).toHaveValue(link);
  await expect(list.getByLabel('名字')).toHaveValue('Open Movie Projects');
  await expect(list.getByLabel('保存到')).toHaveValue(/\\Open Movie Projects$/);
  await expect(page.locator('article')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);

  await paste(page, link);
  await expect(list.getByPlaceholder('正在读取播放列表的名字…')).toBeVisible();
  await list.getByLabel('名字').fill('我的动画');
  await expect(list.getByPlaceholder('例如：动画短片')).toBeVisible();
  await expect(list.getByLabel('名字')).toHaveValue('我的动画');
  await list.getByRole('button', { name: '创建' }).click();
  await expect(page.getByRole('heading', { name: '我的动画' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('picker · a playlist link pasted over the picker lies on top, and Escape returns to it', async ({ page }) => {
  await openApp(page, 'dark');
  await pickFirst(page);
  await paste(page, 'https://example.com/v/ok');
  await page.getByRole('button', { name: '选择规格' }).click();
  const picker = page.getByRole('dialog', { name: /^选择规格/ });
  await expect(picker).toBeVisible();
  await page.evaluate(() => (window as any).__dlp.store.app.getState().addFromText('https://example.com/playlist?list=PLopen'));
  const list = page.getByRole('dialog', { name: '新建列表' });
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(picker).toBeVisible();
});

test('picker · arrow keys move the choice, Escape leaves the task waiting',async ({ page }) => {
  await openApp(page, 'dark');
  await pickFirst(page);
  await paste(page, 'https://example.com/v/ok');
  await page.getByRole('button', { name: '选择规格' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /^车机兼容/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(dialog.getByRole('radio', { name: /^最高画质/ })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('article').first()).toHaveAttribute('data-status', 'awaiting-format');
});

test('picker · formats with their own audio hide the audio choice', async ({ page }) => {
  await openApp(page, 'dark');
  await pickFirst(page);
  await paste(page, 'https://example.com/v/muxed');
  await page.getByRole('button', { name: '选择规格' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('radio')).toHaveCount(2);
  await dialog.getByRole('tab', { name: '自己搭配' }).click();
  await expect(dialog.getByText('自带音轨', { exact: true })).toHaveCount(3);
  await expect(dialog.getByText('声音已经在视频里，不用另选')).toBeVisible();
  await dialog.getByRole('radio', { name: /^360p/ }).check();
  await expect(dialog.locator('code')).toHaveText('-f 400');
  await page.screenshot({ animations: 'disabled', path: 'e2e/visual/out/picker-muxed-dark-app.png' });
});

test('picker · a paste while picking keeps the draft; the name window comes after', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page, 'dark');
  await pickFirst(page);
  await paste(page, 'https://example.com/v/ok');
  await page.getByRole('button', { name: '选择规格' }).click();
  const dialog = page.getByRole('dialog', { name: /^选择规格/ });
  await dialog.getByRole('radio', { name: /^体积最小/ }).check();
  await page.evaluate(() => (window as any).__dlp.store.app.getState().addFromText('https://cdn.example.com/hls/master.m3u8'));
  await expect(page.locator('article')).toHaveCount(2);
  await expect(dialog.getByRole('radio', { name: /^体积最小/ })).toBeChecked();
  await dialog.getByRole('button', { name: '取消' }).click();
  const name = page.getByRole('dialog', { name: '给这个文件起个名字' });
  await expect(name.getByRole('button', { name: '下一步' })).toBeVisible();
  await expect(name.getByText(/由规格决定/).first()).toBeVisible();
});

test('picker · a queued card can change its format', async ({ page }) => {
  await openApp(page, 'dark');
  await page.evaluate(() => (window as any).__dlp.store.app.getState().updateSettings({ downloadLimit: 1 }));
  await paste(page, 'https://example.com/v/slow');
  await paste(page, 'https://example.com/v/ok');
  const card = page.locator('article').nth(1);
  await card.getByRole('button', { name: '规格' }).click();
  await page.getByRole('radio', { name: /^体积最小/ }).check();
  await page.getByRole('button', { name: '应用到这个任务' }).click();
  await expect(card).toContainText('体积最小');
  await expect(card).toHaveAttribute('data-status', 'queued');
  expect(await argsOf(page, 1)).toContain('397+250');
});
