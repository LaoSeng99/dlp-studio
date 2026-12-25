import { expect, test } from '@playwright/test';
import { openApp, sideBySide } from './app';

// Side-by-side images for a human to judge; no pixel asserts.
for (const skin of ['dark', 'warm', 'neutral'] as const) {
  test(`lists vs mock · ${skin}`, async ({ page, browser }) => {
    const errors = await openApp(page, skin, 'lists', 'lists');
    await expect(page.locator('[data-id="c3"]')).toBeVisible();
    await sideBySide(page, browser, `lists-${skin}`, `lists-${skin}`);
    expect(errors).toEqual([]);
  });
}

test('lists syncing vs mock', async ({ page, browser }) => {
  const errors = await openApp(page, 'dark', 'lists', 'lists-sync');
  await expect(page.locator('[data-id="c1"][data-phase="dl"]')).toBeVisible();
  await sideBySide(page, browser, 'lists-dark', 'lists-sync-dark', async (mock) => {
    await mock.locator('#lsync').click();
    await mock.waitForTimeout(6000);
  });
  expect(errors).toEqual([]);
});

test('new list vs mock', async ({ page, browser }) => {
  const urls = 'https://example.com/@open-movie-studio\nnot a link\nhttps://example.com/@open-film-archive';
  const errors = await openApp(page, 'dark', 'lists', 'lists');
  await page.getByRole('button', { name: '新建列表' }).click();
  await page.getByLabel('频道', { exact: true }).fill(urls);
  await page.getByLabel('名字').fill('开放电影');
  await sideBySide(page, browser, 'lists-dark', 'newlist-dark', async (mock) => {
    await mock.locator('#newlist').click();
    await mock.locator('#nlurls').fill(urls);
    await mock.locator('#nlname').fill('开放电影');
  });
  expect(errors).toEqual([]);
});

test('list command and the sync bar vs mock', async ({ page, browser }) => {
  const errors = await openApp(page, 'dark', 'lists', 'lists');
  await page.getByRole('button', { name: '命令' }).click();
  await sideBySide(page, browser, 'lists-dark', 'list-command-dark', async (mock) => {
    await mock.locator('#lcmd').click();
    await mock.waitForTimeout(500);
  });
  await openApp(page, 'dark', 'queue', 'lists-sync');
  await sideBySide(page, browser, 'lists-dark', 'syncbar-dark', async (mock) => {
    await mock.locator('#lsync').click();
    await mock.locator('.ni[data-v="queue"]').click();
    await mock.waitForTimeout(6000);
  });
  expect(errors).toEqual([]);
});

test('lists states, for a human to judge', async ({ page }) => {
  const shot = (name: string) => page.screenshot({ animations: 'disabled', path: `e2e/visual/out/lists-${name}.png` });
  const more = page.getByRole('button', { name: '列表的更多操作' });
  const errors = await openApp(page, 'dark', 'lists');
  await shot('empty');
  await openApp(page, 'dark', 'lists', 'lists');
  await more.click();
  await shot('more');
  await page.getByRole('menuitem', { name: '重命名…' }).click();
  await page.getByRole('textbox', { name: '列表名字' }).fill('车机歌单');
  await page.keyboard.press('Enter');
  await shot('rename');
  await page.keyboard.press('Escape');
  await more.click();
  await page.getByRole('menuitem', { name: '改预设…' }).click();
  await shot('preset');
  await page.keyboard.press('Escape');
  await more.click();
  await page.getByRole('menuitem', { name: /删除列表/ }).click();
  await shot('delete');
  await page.keyboard.press('Escape');
  await page.getByRole('checkbox', { name: /重新下载/ }).click();
  await page.locator('[data-id="c2"]').getByRole('button', { name: '更多' }).click();
  await shot('channel-menu');
  expect(errors).toEqual([]);
});
