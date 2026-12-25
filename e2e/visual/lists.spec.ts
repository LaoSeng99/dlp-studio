import { expect, type Page, test } from '@playwright/test';
import { openApp, SKINS } from './app';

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

for (const skin of SKINS) {
  test(`lists · ${skin}`, async ({ page }) => {
    const errors = await openApp(page, skin, 'lists', 'lists');
    await expect(page.locator('[data-id="c3"]')).toBeVisible();
    await expect(page).toHaveScreenshot(`lists-${skin}.png`, { animations: 'disabled' });
    expect(errors).toEqual([]);
  });
}

test('lists · syncing, and its bar on the queue page', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'lists', 'lists-sync');
  await expect(page.locator('[data-id="c1"][data-phase="dl"]')).toBeVisible();
  await expect(page).toHaveScreenshot('lists-sync-dark.png', { animations: 'disabled' });
  await page.evaluate(() => (window as any).__dlp.store.app.getState().setView('queue'));
  await expect(page.locator('[data-syncbar]')).toBeVisible();
  await expect(page).toHaveScreenshot('syncbar-dark.png', { animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('lists · new-list window', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'lists', 'lists');
  await page.getByRole('button', { name: '新建列表' }).click();
  await page.getByLabel('频道', { exact: true }).fill('https://example.com/@open-movie-studio\nnot a link\nhttps://example.com/@open-film-archive');
  await page.getByLabel('名字').fill('开放电影');
  await expect(page).toHaveScreenshot('newlist-dark.png', { animations: 'disabled' });
  expect(errors).toEqual([]);
});

test('lists · command sheet', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'lists', 'lists');
  await page.getByRole('button', { name: '命令' }).click();
  await expect(page.getByRole('region', { name: '命令' })).toBeVisible();
  await expect(page).toHaveScreenshot('list-command-dark.png', { animations: 'disabled' });
  expect(errors).toEqual([]);
});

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

test('lists · create one from the window; the folder follows the name until it is typed', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'lists');
  await page.getByRole('button', { name: '新建列表' }).click();
  const dialog = page.getByRole('dialog', { name: '新建列表' });
  const name = dialog.getByLabel('名字');
  const dir = dialog.getByLabel('保存到');
  const go = dialog.getByRole('button', { name: '创建' });
  await expect(name).toBeFocused();
  await expect(go).toBeDisabled();
  await name.fill('动画');
  await expect(dir).toHaveValue('C:\\Users\\fake\\Videos\\动画');
  await dialog.getByLabel('预设').selectOption('music-compat');
  await expect(dir).toHaveValue('C:\\Users\\fake\\Music\\动画');
  await dir.fill('here');
  await expect(dialog.getByText('保存位置要写完整路径')).toBeVisible();
  await expect(go).toBeDisabled();
  await dir.fill('E:\\CC');
  await name.fill('动画短片');
  await expect(dir).toHaveValue('E:\\CC');
  await dialog.getByLabel('频道', { exact: true }).fill('https://example.com/@cc\nnot a link');
  await expect(dialog.getByText('1 个频道，创建后会先检查各有多少个视频')).toBeVisible();
  await expect(dialog.getByText('忽略 1 行不是 http(s) 链接的内容')).toBeVisible();
  await expect(dialog.getByText(`'https://example.com/@cc'`, { exact: true })).toHaveCount(1);
  await name.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: '动画短片' })).toBeVisible();
  await expect(card(page, '@cc')).toHaveAttribute('data-phase', 'checked', { timeout: 15_000 });

  await page.getByRole('button', { name: '新建列表' }).click();
  await name.fill('动画短片');
  await expect(dialog.getByText('已经有叫「动画短片」的列表了')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test('lists · the command sheet shows the args that run; it leaves with its list', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'lists');
  await create(page, 'x', ['https://example.com/@cc']);
  await expect(card(page, '@cc')).toHaveAttribute('data-phase', 'checked', { timeout: 15_000 });
  await page.getByRole('button', { name: '命令' }).click();
  const sheet = page.getByRole('region', { name: '命令' });
  await expect(sheet.getByText('--flat-playlist')).toBeVisible();
  await expect(sheet.locator('[class*="list"]').filter({ hasText: '--download-archive' })).toHaveCount(1);
  await expect(sheet.getByText('绿色：列表专属')).toBeVisible();
  await page.getByRole('checkbox', { name: /重新下载/ }).click();
  await expect(sheet.getByText('--download-archive')).toHaveCount(0);
  await page.evaluate(() => {
    const a = (window as any).__dlp.store.app.getState();
    return a.deleteList(a.currentListId);
  });
  await expect(sheet).toBeHidden();
  expect(errors).toEqual([]);
});

test('queue · a syncing list shows above the cards and on the nav, and leads to its page', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'lists');
  await create(page, 'other', []);
  await create(page, 'x', ['https://example.com/@slow']);
  await page.evaluate(() => {
    const a = (window as any).__dlp.store.app.getState();
    a.selectList(a.listOrder[0]);
    a.setView('queue');
  });
  const bar = page.locator('[data-syncbar]');
  await expect(bar.getByText(/列表 x 检查中 · slow/)).toBeVisible();
  await expect(page.getByRole('img', { name: '列表同步中' })).toBeVisible();
  await bar.getByRole('button', { name: '查看' }).click();
  await expect(page.getByRole('heading', { name: 'x' })).toBeVisible();
  await expect(page.getByRole('img', { name: '列表同步中' })).toHaveCount(0, { timeout: 15_000 });
  expect(errors).toEqual([]);
});
