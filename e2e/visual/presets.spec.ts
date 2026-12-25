import { expect, type Page, test } from '@playwright/test';
import { openApp, SKINS } from './app';

const mine = (page: Page) => page.evaluate(() => (window as any).__dlp.store.app.getState().myPresets);
const command = (page: Page) => page.getByRole('region', { name: '命令' });

for (const skin of SKINS) {
  test(`presets · ${skin}`, async ({ page }) => {
    const errors = await openApp(page, skin, 'presets', 'presets');
    await page.getByRole('button', { name: /我的 · 车机加字幕/ }).click();
    await expect(page).toHaveScreenshot(`presets-${skin}.png`, { animations: 'disabled' });
    if (skin === 'dark') {
      await page.getByLabel('命名模板').scrollIntoViewIfNeeded();
      await expect(page).toHaveScreenshot('presets-end-dark.png', { animations: 'disabled' });
    }
    expect(errors).toEqual([]);
  });
}

test('presets · a built-in one is read-only; a copy can be edited and its command follows', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'presets');
  await expect(page.getByRole('heading', { name: '视频·车机兼容' })).toBeVisible();
  await expect(page.getByRole('switch', { name: '元数据' })).toBeDisabled();
  await expect(page.getByRole('radio', { name: /视频·最高画质/ })).toBeDisabled();
  await expect(page.getByRole('combobox', { name: '命名模板' })).toBeDisabled();
  await page.getByRole('button', { name: '复制为我的预设' }).click();
  await expect(page.getByRole('heading', { name: '我的 · 视频·车机兼容' })).toBeVisible();

  const cmd = command(page);
  await expect(cmd.getByText('隔离参数 ×')).toHaveAttribute('title', /--ignore-config/);
  await page.getByRole('switch', { name: '元数据' }).click();
  await expect(cmd.getByText('--embed-metadata', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: /视频·最高画质/ }).click();
  await expect(cmd.getByText('mkv', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'SponsorBlock 去片段' }).selectOption('sponsor');
  await page.getByRole('group', { name: '并发分片' }).getByRole('button', { name: '增加' }).click();
  await page.getByRole('switch', { name: '直播流用 MPEG-TS' }).click();
  await expect(cmd.getByText('仅直播')).toBeVisible();
  expect((await mine(page))[0]).toMatchObject({ base: 'video-best', opts: { embedMetadata: true, sponsorblockRemove: 'sponsor', concurrentFragments: 2, hlsUseMpegts: true } });
  expect(errors).toEqual([]);
});

test('presets · speed and languages are saved only when valid', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'presets', 'presets');
  await page.getByRole('button', { name: /我的 · 车机加字幕/ }).click();
  const rate = page.getByRole('textbox', { name: '限速' });
  await rate.fill('fast');
  await rate.blur();
  await expect(page.getByRole('alert')).toHaveText('写数字加单位，例如 5M 或 800K');
  expect((await mine(page))[0].opts.limitRate).toBe('');
  await rate.fill('5 m');
  await rate.press('Escape');
  await expect(rate).toHaveValue('');
  await rate.fill('5mb/s');
  await rate.press('Enter');
  await expect(rate).toHaveValue('5M');
  await expect(command(page).getByText('5M', { exact: true })).toBeVisible();
  await expect(command(page).getByText('5M', { exact: true })).toBeInViewport();
  const langs = page.getByRole('textbox', { name: '字幕语言' });
  await langs.fill('ja，en');
  await langs.blur();
  await expect(langs).toHaveValue('ja,en');
  expect((await mine(page))[0].opts).toMatchObject({ limitRate: '5M', subLangs: 'ja,en' });
  expect(errors).toEqual([]);
});

test('presets · a music base turns subtitles off without losing the choice', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'presets', 'presets');
  await page.getByRole('button', { name: /我的 · 车机加字幕/ }).click();
  const subs = page.getByRole('switch', { name: '嵌入字幕' });
  await expect(subs).toBeChecked();
  await page.getByRole('radio', { name: /音乐·最高音质/ }).click();
  await expect(subs).toBeDisabled();
  await expect(subs).not.toBeChecked();
  await expect(command(page).getByText('--embed-subs')).toHaveCount(0);
  await page.getByRole('radio', { name: /视频·车机兼容/ }).click();
  await expect(subs).toBeChecked();
  expect(errors).toEqual([]);
});

test('presets · rename, use it on the queue and lists pages, then delete it', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'presets');
  await page.getByRole('button', { name: '复制为我的预设' }).click();
  await page.getByRole('button', { name: '重命名' }).click();
  const box = page.getByRole('textbox', { name: '预设名字' });
  await box.fill('视频·最高画质');
  await box.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('已经有叫「视频·最高画质」的预设了');
  await box.fill('通勤');
  await box.press('Enter');
  await expect(page.getByRole('heading', { name: '通勤' })).toBeVisible();

  await page.evaluate(() => (window as any).__dlp.store.app.getState().setView('queue'));
  await page.getByRole('button', { name: '视频·车机兼容' }).click();
  await page.getByRole('menuitemradio', { name: /通勤/ }).click();
  await expect(page.getByRole('button', { name: '通勤' })).toBeVisible();
  await page.evaluate(() => (window as any).__dlp.store.app.getState().setView('lists'));
  await page.getByRole('button', { name: '新建列表' }).click();
  await page.getByLabel('名字').fill('短片');
  await page.getByLabel('预设').selectOption({ label: '通勤' });
  await page.getByRole('button', { name: '创建' }).click();
  await expect(page.getByRole('heading', { name: '短片' })).toContainText('通勤');

  await page.evaluate(() => (window as any).__dlp.store.app.getState().setView('presets'));
  await page.getByRole('button', { name: '删除' }).click();
  const dialog = page.getByRole('dialog', { name: '删除预设「通勤」？' });
  await expect(dialog.getByText('1 个列表和下载页在用它，会改用「视频·车机兼容」')).toBeVisible();
  await dialog.getByRole('button', { name: '删除' }).click();
  await expect(page.getByRole('heading', { name: '视频·车机兼容' })).toBeVisible();
  expect(await mine(page)).toEqual([]);
  const lists = await page.evaluate(() => Object.values((window as any).__dlp.store.app.getState().lists).map((l: any) => l.presetId));
  expect(lists).toEqual(['video-compat']);
  expect(errors).toEqual([]);
});
