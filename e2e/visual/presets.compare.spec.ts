import { expect, test } from '@playwright/test';
import { openApp, sideBySide, SKINS } from './app';

// Side-by-side images for a human to judge; no pixel asserts.
for (const skin of SKINS) {
  test(`presets vs mock · ${skin}`, async ({ page, browser }) => {
    const errors = await openApp(page, skin, 'presets', 'presets');
    await page.getByRole('button', { name: /我的 · 车机加字幕/ }).click();
    await sideBySide(page, browser, `presets-${skin}`, `presets-${skin}`);
    expect(errors).toEqual([]);
  });
}

test('presets, scrolled, vs mock', async ({ page, browser }) => {
  const errors = await openApp(page, 'dark', 'presets', 'presets');
  await page.getByRole('button', { name: /我的 · 车机加字幕/ }).click();
  await page.getByLabel('命名模板').scrollIntoViewIfNeeded();
  await sideBySide(page, browser, 'presets-dark', 'presets-end-dark', async (mock) => {
    await mock.locator('.pe-body').evaluate((el) => el.scrollTo(0, el.scrollHeight));
  });
  expect(errors).toEqual([]);
});

test('presets states, for a human to judge', async ({ page }) => {
  const shot = (name: string) => page.screenshot({ animations: 'disabled', path: `e2e/visual/out/presets-${name}.png` });
  const errors = await openApp(page, 'dark', 'presets');
  await shot('builtin');
  await page.getByRole('button', { name: /音乐·车机兼容/ }).click();
  await page.getByRole('button', { name: '复制为我的预设' }).click();
  await page.getByLabel('嵌入字幕').scrollIntoViewIfNeeded();
  await shot('music');
  await page.getByRole('radio', { name: /视频·最高画质/ }).click();
  await page.getByRole('switch', { name: '嵌入字幕' }).click();
  await page.getByRole('switch', { name: '直播流用 MPEG-TS' }).click();
  await page.getByRole('textbox', { name: '限速' }).fill('很快');
  await page.getByRole('textbox', { name: '限速' }).press('Enter');
  await shot('bad-rate');
  await page.getByRole('button', { name: '重命名' }).click();
  await page.getByRole('textbox', { name: '预设名字' }).fill('视频·车机兼容');
  await page.keyboard.press('Enter');
  await shot('rename');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '删除' }).click();
  await shot('delete');
  expect(errors).toEqual([]);
});
