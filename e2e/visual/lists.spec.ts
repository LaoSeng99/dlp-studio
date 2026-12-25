import { expect, type Page, test } from '@playwright/test';
import { openApp } from './app';

const st = (page: Page) =>
  page.evaluate(() => {
    const a = (window as any).__dlp.store.app.getState();
    return { lists: a.lists, order: a.listOrder as string[], channelIds: a.channelIds, current: a.currentListId as string };
  });

const create = (page: Page, name: string, urls: string[]) =>
  page.evaluate(
    ([n, u]) => (window as any).__dlp.store.app.getState().createList({ name: n, presetId: 'video-best', dir: '', dirTouched: false, urls: u }),
    [name, urls.join('\n')] as const,
  );

const card = (page: Page, name: string) => page.locator('article[data-phase]').filter({ hasText: name });

test('lists · add a channel, sync it, sync again finds nothing', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'lists');
  await expect(page.getByText('还没有列表', { exact: true })).toBeVisible();
  await create(page, '动画', []);
  await expect(page.getByText('还没有频道')).toBeVisible();
  await expect(page.getByRole('button', { name: '同步全部' })).toBeDisabled();

  const box = page.getByRole('textbox', { name: '频道链接' });
  await box.fill('https://example.com/@cc');
  await box.press('Enter');
  await expect(box).toHaveValue('');
  const cc = card(page, 'example.com/@cc');
  await expect(cc).toHaveAttribute('data-phase', 'checked', { timeout: 15_000 });
  await expect(cc.getByText('发现 4 个新视频，还没下载')).toBeVisible();

  await box.fill('https://example.com/@cc');
  await page.getByRole('button', { name: '添加' }).click();
  await expect(page.getByText('这个频道已经在列表里了')).toBeVisible();
  await expect(box).toHaveValue('https://example.com/@cc');

  await cc.getByRole('button', { name: '同步' }).click();
  await expect(cc).toHaveAttribute('data-phase', 'dl', { timeout: 15_000 });
  await expect(cc.getByRole('button', { name: '更多' })).toHaveCount(0);
  await expect(cc).toHaveAttribute('data-phase', 'done', { timeout: 30_000 });
  await expect(cc.getByText('新增 4 个')).toBeVisible();
  await page.getByRole('button', { name: '同步全部' }).click();
  await expect(cc.getByText('没有新视频')).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('lists · a failure shows on the card, a removed channel fails alone, stopping frees the card', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'lists');
  await create(page, 'x', ['https://example.com/@one-fails', 'https://example.com/@removed', 'https://example.com/@slow']);
  const slow = card(page, '@slow');
  await expect(slow).toHaveAttribute('data-phase', 'checked', { timeout: 15_000 });
  await expect(card(page, '@removed').getByText('频道不存在或已被删除')).toBeVisible();
  await card(page, '@one-fails').getByRole('button', { name: '同步' }).click();
  await slow.getByRole('button', { name: '同步' }).click();
  await expect(card(page, '@one-fails').getByText('新增 3 个 · 失败 1 个')).toBeVisible({ timeout: 30_000 });
  await expect(slow).toHaveAttribute('data-phase', 'dl', { timeout: 15_000 });
  await slow.getByRole('button', { name: '停止' }).click();
  await expect(slow).toHaveAttribute('data-phase', 'idle');
  await expect(page.getByText('已停止这个频道的同步')).toBeVisible();
  expect(errors).toEqual([]);
});

test('lists · rename in place (round8 R1), preset menu (P1)', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'lists', 'lists');
  const more = page.getByRole('button', { name: '列表的更多操作' });
  await more.click();
  await page.getByRole('menuitem', { name: '重命名…' }).click();
  const box = page.getByRole('textbox', { name: '列表名字' });
  await expect(box).toBeFocused();
  await box.pressSequentially('车机歌单');
  await box.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('已经有叫「车机歌单」的列表了');
  await box.press('Escape');
  await expect(page.getByRole('heading', { name: '动画短片' })).toBeVisible();

  await more.click();
  await page.getByRole('menuitem', { name: '重命名…' }).click();
  await box.fill('短片');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('heading', { name: '短片' })).toBeVisible();

  await more.click();
  await page.getByRole('menuitem', { name: '改预设…' }).click();
  await expect(page.getByRole('menu', { name: '改预设' })).toBeVisible();
  await expect(page.getByRole('menuitemradio', { name: /视频·最高画质/ })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('menuitemradio', { name: /音乐·最高音质/ }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  const s = await st(page);
  expect(s.lists[s.current]).toMatchObject({ name: '短片', presetId: 'music-best' });
  expect(errors).toEqual([]);
});

test('lists · delete asks first; removing a channel does not; menus leave with a click outside', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'lists');
  await create(page, 'other', []);
  await create(page, 'x', ['https://example.com/@a1', 'https://example.com/@b1']);
  const a1 = card(page, '@a1');
  await expect(card(page, '@b1')).toHaveAttribute('data-phase', 'checked', { timeout: 15_000 });
  await expect(a1).toHaveAttribute('data-phase', 'checked');
  await a1.getByRole('button', { name: '更多' }).click();
  await page.mouse.click(600, 640);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await a1.getByRole('button', { name: '更多' }).click();
  await page.getByRole('menuitem', { name: /移除频道/ }).click();
  await expect(a1).toHaveCount(0);
  await expect(page.getByText('已移除「a1」')).toBeVisible();

  await page.getByRole('button', { name: '列表的更多操作' }).click();
  await page.getByRole('menuitem', { name: /删除列表/ }).click();
  const dialog = page.getByRole('dialog', { name: '删除列表「x」？' });
  await dialog.getByRole('button', { name: '取消' }).click();
  await expect(dialog).toBeHidden();
  expect((await st(page)).order).toHaveLength(2);
  await page.getByRole('button', { name: '列表的更多操作' }).click();
  await page.getByRole('menuitem', { name: /删除列表/ }).click();
  await dialog.getByRole('button', { name: '删除' }).click();
  await expect(page.getByRole('heading', { name: 'other' })).toBeVisible();
  expect((await st(page)).order).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('lists · redownload shows its warning until unticked', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'lists', 'lists');
  const box = page.getByRole('checkbox', { name: /重新下载/ });
  await box.click();
  await expect(page.getByText('下一次同步不读 archive，230 个视频都会再走一遍')).toBeVisible();
  await box.click();
  await expect(page.getByText('下一次同步不读 archive')).toHaveCount(0);
  expect(errors).toEqual([]);
});
