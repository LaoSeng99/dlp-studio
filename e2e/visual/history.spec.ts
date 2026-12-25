import { expect, type Page, test } from '@playwright/test';
import { openApp, SKINS } from './app';

const row = (page: Page, text: string) => page.locator('[data-history]').filter({ hasText: text });
const more = (page: Page, text: string) => row(page, text).getByRole('button', { name: '更多' });

for (const skin of SKINS) {
  test(`history · ${skin}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-25T14:30:00'));
    const errors = await openApp(page, skin, 'history', 'history');
    await expect(page.getByText('共 12 条')).toBeVisible();
    await expect(page).toHaveScreenshot(`history-${skin}.png`, { animations: 'disabled' });
    if (skin === 'dark') {
      await more(page, 'Spring').click();
      await expect(page.getByRole('menu')).toBeVisible();
      await expect(page).toHaveScreenshot('history-menu-dark.png', { animations: 'disabled' });
    }
    expect(errors).toEqual([]);
  });

  test(`history bulk · ${skin}`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-25T14:30:00'));
    const errors = await openApp(page, skin, 'history', 'history');
    await page.getByRole('button', { name: '清理…' }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(page).toHaveScreenshot(`history-cleanup-${skin}.png`, { animations: 'disabled' });
    await page.keyboard.press('Escape');
    for (const i of [0, 2, 3]) await page.locator('[data-history]').nth(i).getByRole('checkbox').click();
    await page.mouse.move(5, 300);
    await expect(page).toHaveScreenshot(`history-picked-${skin}.png`, { animations: 'disabled' });
    expect(errors).toEqual([]);
  });
}

test('history · filters, search and the counts', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'history', 'history');
  await expect(page.getByText('共 12 条')).toBeVisible();
  await expect(page.getByRole('list')).toHaveCount(3);
  await page.getByRole('radiogroup', { name: '结果' }).getByRole('radio', { name: '失败' }).click();
  await expect(page.getByText('2 / 12 条')).toBeVisible();
  await expect(page.locator('[data-history]')).toHaveCount(2);
  await page.getByRole('radiogroup', { name: '来源' }).getByRole('radio', { name: '列表' }).click();
  await expect(page.locator('[data-history]')).toHaveCount(1);
  await expect(row(page, 'Charge').getByText('视频已不可用')).toBeVisible();
  await page.getByRole('radiogroup', { name: '结果' }).getByRole('radio', { name: '全部' }).click();
  const box = page.getByRole('textbox', { name: '搜索历史' });
  await box.fill('short film');
  await expect(page.locator('[data-history]')).toHaveCount(3);
  await expect(row(page, 'Wing It!').getByText('Short Film Commons · 列表：动画短片')).toBeVisible();
  await box.press('Escape');
  await expect(box).toHaveValue('');
  expect(errors).toEqual([]);
});

test('history · what a row offers depends on its result and its list', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'history', 'history');
  await more(page, 'Sintel').click();
  await expect(page.getByRole('menuitem')).toHaveCount(4);
  await expect(page.getByRole('menuitem', { name: /下次同步重新下载/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await more(page, 'Spring').click();
  await expect(page.getByRole('menuitem', { name: /下次同步重新下载 文件移到回收站，「车机歌单」会再下一次/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await more(page, '需要登录').click();
  await expect(page.getByRole('menuitem')).toHaveText(['复制链接', '删除记录没下完的文件一起清掉']);
  await page.keyboard.press('Escape');
  await expect(row(page, '需要登录').getByRole('button', { name: '重试' })).toBeVisible();
  await expect(row(page, '需要登录').getByRole('button', { name: '打开' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('history · deleting takes the row out; a day without rows goes too', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'history', 'history');
  await page.getByRole('textbox', { name: '搜索历史' }).fill('sintel');
  await expect(page.locator('[data-history]')).toHaveCount(1);
  await more(page, 'Sintel').click();
  await page.getByRole('menuitem', { name: '删除记录 文件不动' }).click();
  await expect(page.getByText('已删除记录，文件没有动')).toBeVisible();
  await expect(page.getByRole('list')).toHaveCount(0);
  await expect(page.getByText('没有匹配的记录')).toBeVisible();
  await expect(page.getByText('0 / 11 条')).toBeVisible();
  expect(errors).toEqual([]);
});

const tick = (page: Page, text: string) => row(page, text).getByRole('checkbox');

test('history · ticking rows swaps the bar; Shift takes a range, Escape leaves', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'history', 'history');
  const search = page.getByRole('textbox', { name: '搜索历史' });
  const top = async () => (await row(page, 'Sintel').boundingBox())!.y;
  const before = await top();
  await tick(page, 'Sintel').click();
  await expect(page.getByText('已选 1 条')).toBeVisible();
  await expect(search).toHaveCount(0);
  expect(await top()).toBe(before);
  // Now the whole row ticks, and a second click unticks.
  await page.locator('[data-history]').nth(3).click({ modifiers: ['Shift'], position: { x: 300, y: 20 } });
  await expect(page.getByText('已选 4 条')).toBeVisible();
  await page.locator('[data-history]').nth(3).click({ position: { x: 300, y: 20 } });
  await expect(page.getByText('已选 3 条')).toBeVisible();
  await page.getByRole('button', { name: '选中全部 12 条' }).click();
  await expect(page.getByText('已选 12 条')).toBeVisible();
  await expect(page.getByRole('button', { name: /^选中全部/ })).toHaveCount(0);
  await page.getByRole('button', { name: '删除记录', exact: true }).click();
  const all = page.getByRole('dialog', { name: '清空全部 12 条记录？' });
  await expect(all).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(all).toHaveCount(0);
  await expect(page.getByText('已选 12 条')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(search).toBeVisible();
  expect(errors).toEqual([]);
});

test('history · deleting ticked rows with their files asks first', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'history', 'history');
  await tick(page, 'Sintel').click();
  await tick(page, 'Spring').click();
  await page.getByRole('button', { name: '删除记录和文件' }).click();
  await page.getByRole('dialog', { name: '删除 2 条记录和它们的文件？' }).getByRole('button', { name: '删除' }).click();
  await expect(page.getByText('共 10 条')).toBeVisible();
  await expect(page.getByText(/^已删除 2 条记录/)).toBeVisible();
  await expect(row(page, 'Sintel')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('history · the cleanup menu clears the failures at once and asks before clearing all', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'history', 'history');
  const menu = page.getByRole('button', { name: '清理…' });
  await menu.click();
  await page.getByRole('menuitem', { name: /^清掉失败的 2 条/ }).click();
  await expect(page.getByText('共 10 条')).toBeVisible();
  await menu.click();
  await expect(page.getByRole('menuitem', { name: /失败/ })).toHaveCount(0);
  await page.getByRole('menuitem', { name: /^清空全部 10 条记录/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: '清空' }).click();
  await expect(page.getByText('还没有下载记录')).toBeVisible();
  expect(errors).toEqual([]);
});

test('history · with motion on, the rows below close the gap',async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const errors = await openApp(page, 'dark', 'history', 'history');
  await expect(row(page, 'Sintel')).toBeVisible();
  const y = async (t: string) => (await row(page, t).boundingBox())!.y;
  const first = await y('Sintel');
  await more(page, 'Sintel').click();
  await page.getByRole('menuitem', { name: '删除记录 文件不动' }).click();
  await expect(row(page, 'Sintel')).toHaveCount(0);
  expect(Math.abs((await y('Spring')) - first)).toBeLessThan(1);
  expect(errors).toEqual([]);
});

test('history · retry puts a card on the queue page and its result takes the row over', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'queue');
  const box = page.getByRole('textbox', { name: '链接' });
  await box.fill('https://example.com/v/removed');
  await box.press('Enter');
  await expect(page.locator('[data-status="failed"]')).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => {
    const a = (window as any).__dlp.store.app.getState();
    a.clearFinished();
    a.setView('history');
  });
  await page.locator('[data-history]').getByRole('button', { name: '重试' }).click();
  await expect(page.getByText('已重新加入下载队列')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__dlp.store.app.getState().order.length)).toBe(1);
  await expect.poll(() => page.evaluate(() => Object.values((window as any).__dlp.store.app.getState().tasks).map((t: any) => t.status)), { timeout: 15_000 }).toEqual(['failed']);
  await expect(page.locator('[data-history]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('history · older rows load on the way down', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'queue');
  await page.evaluate(async () => {
    const { platform, store } = (window as any).__dlp;
    for (let i = 0; i < 250; i++) {
      await platform.db.history.insert({
        kind: 'video', status: 'done', url: `https://example.com/${i}`, urlKey: null, host: null, title: `clip ${i}`, uploader: 'x', thumbnail: null, extractor: null, videoId: null,
        filePath: 'C:\\x.mp4', sizeBytes: 1, presetId: 'video-best', listId: null, argsJson: '[]', jobJson: null, error: null, startedAt: null, finishedAt: 1_000_000 + i,
      });
    }
    store.app.getState().setView('history');
  });
  await expect(page.getByText('共 250 条')).toBeVisible();
  await expect(page.locator('[data-history]')).toHaveCount(100);
  await expect(page.getByText('更早', { exact: true })).toBeVisible();
  await row(page, 'clip 150').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-history]')).toHaveCount(200);
  await row(page, 'clip 50').scrollIntoViewIfNeeded();
  await expect(page.locator('[data-history]')).toHaveCount(250);
  await expect(page.getByText('正在读取更早的记录')).toHaveCount(0);
  await expect(page.getByText('更早250')).toBeVisible();
  expect(errors).toEqual([]);
});
