import { expect, type Page, test } from '@playwright/test';
import { openApp } from './app';

const state = (page: Page) =>
  page.evaluate(() => {
    const st = (window as any).__dlp.store.app.getState();
    return { order: st.order as string[], presetId: st.settings.queuePresetId as string, draft: st.draftUrl as string };
  });

for (const skin of ['dark', 'warm'] as const) {
  test(`queue · ${skin}`, async ({ page }) => {
    const errors = await openApp(page, skin, 'queue', 'queue');
    await expect(page.locator('[data-id="members-only"]')).toBeVisible();
    await expect(page).toHaveScreenshot(`queue-${skin}.png`, { animations: 'disabled' });
    expect(errors).toEqual([]);
  });
}

for (const skin of ['dark', 'warm'] as const) {
  test(`queue-failed · ${skin}`, async ({ page }) => {
    await openApp(page, skin, 'queue', 'queue-failed');
    await expect(page.getByRole('button', { name: '重试失败的 2 个' })).toBeVisible();
    await expect(page).toHaveScreenshot(`queue-failed-${skin}.png`, { animations: 'disabled' });
  });
}

test('queue · 重试失败的 runs every failed card again but the refused one', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await page.evaluate(() => (window as any).__dlp.store.app.getState().addFromText(['removed', 'offline', 'denied'].map((x) => `https://example.com/v/slow-${x}`).join('\n')));
  await expect(page.locator('article[data-status="failed"]')).toHaveCount(3, { timeout: 15_000 });
  await page.getByRole('button', { name: '重试失败的 2 个' }).click();
  await expect(page.locator('article[data-status="failed"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^重试失败的/ })).toHaveCount(0);
  await expect(page.locator('article[data-status="failed"]')).toHaveCount(3, { timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('queue · Ctrl+V anywhere adds the link, the card runs to done', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors = await openApp(page, 'dark');
  await expect(page.getByText('粘贴链接开始下载')).toBeVisible();
  await page.evaluate(() => navigator.clipboard.writeText('https://example.com/v/ok'));
  await page.locator('body').click({ position: { x: 600, y: 400 } });
  await page.keyboard.press('Control+V');

  const card = page.locator('article[data-status]');
  await expect(card).toHaveCount(1);
  await expect(card).toHaveAttribute('data-status', 'done', { timeout: 15_000 });
  await expect(card.getByText('Sample Clip')).toBeVisible();
  await expect(page.getByText('已结束1')).toBeVisible();

  await page.keyboard.press('Control+V');
  await expect(page.getByText('这个链接已经在队列里了')).toHaveCount(0);
  expect((await state(page)).order).toHaveLength(2);
  expect(errors).toEqual([]);
});

test('queue · the URL box submits on Enter and keeps a draft without a link', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  const box = page.getByRole('textbox', { name: '链接' });
  const go = page.getByRole('main').getByRole('button', { name: '下载' });
  await expect(go).toBeDisabled();

  await box.fill('not a link');
  await box.press('Enter');
  await expect(page.getByText('没有找到链接')).toBeVisible();
  await expect(box).toHaveValue('not a link');

  await box.fill('https://example.com/v/slow');
  await go.click();
  await expect(box).toHaveValue('');
  await expect(page.locator('article[data-status="running"]')).toHaveCount(1);

  await box.fill('https://example.com/v/slow');
  await box.press('Enter');
  await expect(page.getByText('这个链接已经在队列里了')).toBeVisible();
  expect(errors).toEqual([]);
});

test('queue · cancel removes the card and toasts once both processes ended', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await page.evaluate(() => (window as any).__dlp.store.app.getState().addFromText('https://example.com/v/slow'));
  const card = page.locator('article[data-status="running"]');
  await expect(card).toHaveCount(1);
  await card.getByRole('button', { name: '取消' }).click();
  await expect(page.getByText('已取消，相关进程已全部结束')).toBeVisible();
  await expect(page.getByText('粘贴链接开始下载')).toBeVisible();
  expect(errors).toEqual([]);
});

test('queue · pills and the preset menu both set queuePresetId', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await page.getByRole('radiogroup', { name: '种类' }).getByRole('radio', { name: '音乐' }).click();
  expect((await state(page)).presetId).toBe('music-compat');
  await expect(page.getByText('保存到 音乐')).toBeVisible();

  await page.getByRole('button', { name: '音乐·车机兼容' }).click();
  await page.getByRole('menuitemradio', { name: /视频·强制转码/ }).click();
  expect((await state(page)).presetId).toBe('video-recode');
  await expect(page.getByRole('radiogroup', { name: '种类' }).getByRole('radio', { checked: true })).toHaveCount(0);

  await page.getByRole('radiogroup', { name: '规格' }).getByRole('radio', { name: '最高规格' }).click();
  expect((await state(page)).presetId).toBe('video-best');

  await page.getByRole('button', { name: '视频·最高画质' }).click();
  await expect(page.getByRole('menu', { name: '选择预设' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu', { name: '选择预设' })).toBeHidden();
  expect(errors).toEqual([]);
});

test('queue · a direct link asks for a name; Enter starts it, Escape drops the next one', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await page.evaluate(() =>
    (window as any).__dlp.store.app.getState().addFromText('https://cdn.example/hls/01/master.m3u8?t=a\nhttps://cdn.example/hls/02/master.m3u8?t=b'),
  );
  const dialog = page.getByRole('dialog', { name: '给这个文件起个名字' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('还有 1 个直链等着命名')).toBeVisible();
  await expect(page.locator('article[data-status="awaiting-name"]')).toHaveCount(2);
  const box = dialog.getByRole('textbox', { name: '文件名' });
  await expect(box).toBeFocused();
  await box.fill('导演访谈');
  await expect(dialog.getByText('视频\\导演访谈.mp4')).toBeVisible();
  await expect(page).toHaveScreenshot('name-modal-dark.png', { animations: 'disabled' });

  await box.press('Enter');
  await expect(dialog.getByText('还有 1 个直链等着命名')).toBeHidden();
  await expect(box).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  const outs = await page.evaluate(() => {
    const st = (window as any).__dlp.store.app.getState();
    return st.order.map((id: string) => st.tasks[id].outputName);
  });
  expect(outs).toEqual(['导演访谈']);
  await expect(page.locator('article[data-status="awaiting-name"]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('queue · 不下载 in the name window drops that link only', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await page.evaluate(() =>
    (window as any).__dlp.store.app.getState().addFromText('https://cdn.example/hls/01/master.m3u8\nhttps://cdn.example/hls/02/master.m3u8'),
  );
  const dialog = page.getByRole('dialog', { name: '给这个文件起个名字' });
  await dialog.getByRole('button', { name: '不下载' }).click();
  await expect(dialog.getByText('还有 1 个直链等着命名')).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(page.locator('article[data-status="awaiting-name"]')).toHaveCount(1);
  await dialog.getByRole('button', { name: '用默认名' }).click();
  await expect(dialog).toBeHidden();
  const urls = await page.evaluate(() => {
    const st = (window as any).__dlp.store.app.getState();
    return st.order.map((id: string) => st.tasks[id].url);
  });
  expect(urls).toEqual(['https://cdn.example/hls/02/master.m3u8']);
  expect(errors).toEqual([]);
});

test('queue · a clashing name warns; the cards say where they stand in line', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  const add = (u: string) => page.evaluate((x) => (window as any).__dlp.store.app.getState().addFromText(x), u);
  await add('https://cdn.example/hls/01/master.m3u8');
  const dialog = page.getByRole('dialog', { name: '给这个文件起个名字' });
  await dialog.getByRole('textbox', { name: '文件名' }).fill('片头');
  await dialog.getByRole('button', { name: '开始下载' }).click();

  await add('https://cdn.example/hls/02/master.m3u8\nhttps://cdn.example/hls/03/master.m3u8');
  await expect(dialog.getByText('还有 1 个直链等着命名')).toBeVisible();
  await expect(page.getByText('正在命名…')).toHaveCount(1);
  await expect(page.getByText('排在上一个之后命名')).toHaveCount(1);
  await dialog.getByRole('textbox', { name: '文件名' }).fill('片头');
  await expect(dialog.getByText('队列里已经有一个任务叫这个名字')).toBeVisible();
  await dialog.getByRole('button', { name: '全部用默认名' }).click();
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});

test('queue · auto-skip asks about gaps (round6 G1); refilling fetches them and ends clean', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await page.evaluate(() => (window as any).__dlp.store.app.getState().addFromText('https://example.com/v/fragment-gap-heal'));
  const gap = page.locator('article[data-status="awaiting-gap"]');
  await expect(gap).toBeVisible({ timeout: 15_000 });
  await gap.getByRole('button', { name: '重下缺的片段' }).click();
  const done = page.locator('article[data-status="done"]');
  await expect(done).toBeVisible({ timeout: 15_000 });
  await expect(done.getByText('· 不完整')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('queue · a source done before asks first (round6 D1); 跳过 drops it, 重新下载 runs it', async ({ page }) => {
  // The masked "下载完成" time is proportional text, so its width (and the mask's) follows the clock.
  await page.clock.setFixedTime(new Date('2026-12-13T10:00:00'));
  const errors = await openApp(page, 'dark');
  const add = () => page.evaluate(() => (window as any).__dlp.store.app.getState().addFromText('https://example.com/v/ok?from=a'));
  await add();
  await expect(page.locator('article[data-status="done"]')).toHaveCount(1, { timeout: 15_000 });
  await page.evaluate(() => (window as any).__dlp.store.app.getState().clearFinished());
  await add();
  const dialog = page.getByRole('dialog', { name: '这个视频下载过了' });
  await expect(dialog).toBeVisible();
  await expect(page.locator('article[data-status="awaiting-dup"]')).toHaveCount(1);
  await expect(page).toHaveScreenshot('seen-modal-dark.png', { animations: 'disabled', mask: [dialog.getByText(/下载完成$/)] });
  await dialog.getByRole('button', { name: '跳过', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('article')).toHaveCount(0);
  await add();
  await dialog.getByRole('button', { name: '重新下载' }).click();
  await expect(page.locator('article[data-status="done"]')).toHaveCount(1, { timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('queue · a missing fragment waits to resume (mock I2), skip finishes it', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await page.evaluate(async () => {
    const dlp = (window as any).__dlp;
    dlp.retryDelays.ms = [600_000, 600_000, 600_000];
    await dlp.store.app.getState().updateSettings({ autoSkipFragments: false });
    dlp.store.app.getState().addFromText('https://example.com/v/fragment-gap');
  });
  const card = page.locator('article[data-status="waiting-retry"]');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.getByText('自动重试 1/3')).toBeVisible();
  await expect(card.getByText(/片段 4 下载不到，9:5\d 后接着下/)).toBeVisible();
  await expect(page).toHaveScreenshot('retry-wait-dark.png', { animations: 'disabled', mask: [card.locator('[class*="big"]'), card.getByText(/后接着下/)] });

  await card.getByRole('button', { name: '跳过缺的片段' }).click();
  const gap = page.locator('article[data-status="awaiting-gap"]');
  await expect(gap).toBeVisible({ timeout: 15_000 });
  await expect(gap.getByText('缺 1 个片段（约 2 秒），已经重试过 3 次')).toBeVisible();
  await expect(gap.getByRole('img', { name: '缺 1 / 10 个片段' })).toBeVisible();
  await expect(page).toHaveScreenshot('gap-wait-dark.png', { animations: 'disabled' });
  await gap.getByRole('button', { name: '就这样，完成' }).click();
  const done = page.locator('article[data-status="done"]');
  await expect(done).toBeVisible({ timeout: 15_000 });
  await expect(done.getByText('缺 1 个片段（约 2 秒），播放时会跳一下')).toBeVisible();
  await expect(done.getByText('· 不完整')).toBeVisible();
  await expect(page).toHaveScreenshot('incomplete-dark.png', { animations: 'disabled' });
  await expect(done.getByRole('button', { name: '重新下载' })).toBeEnabled();
  expect(errors).toEqual([]);
});

for (const skin of ['dark', 'neutral'] as const) {
  test(`queue · an album asks before downloading (round10 P1) · ${skin}`, async ({ page }) => {
    const errors = await openApp(page, skin);
    await page.evaluate(() => (window as any).__dlp.store.app.getState().addFromText('https://example.com/album/mixtape'));
    const card = page.locator('article[data-status="awaiting-collection"]');
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card.getByText('这是一个合集，有 4 个')).toBeVisible();
    await expect(page).toHaveScreenshot(`collection-${skin}.png`, { animations: 'disabled' });
    if (skin !== 'dark') return;

    await card.getByRole('button', { name: '建成列表' }).click();
    const list = page.getByRole('dialog', { name: '新建列表' });
    await expect(list.getByLabel('名字')).toHaveValue('CC Mixtape');
    await expect(list.getByLabel('频道')).toHaveValue('https://example.com/album/mixtape');
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
    await card.getByRole('button', { name: '全部下到这里' }).click();
    await expect(page.locator('article[data-status="done"]')).toContainText('CC Mixtape', { timeout: 30_000 });
    expect(errors).toEqual([]);
  });
}

test('queue · a refused link resumes with a new link and a Referer (mock J1)', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await page.evaluate(() => (window as any).__dlp.store.app.getState().addFromText('https://cdn.example/hls/01/19101/master.m3u8?t=denied&e=14400'));
  await page.getByRole('dialog', { name: '给这个文件起个名字' }).getByRole('button', { name: '用默认名' }).click();
  const card = page.locator('article[data-status="failed"]');
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card.getByRole('button', { name: '重试' })).toHaveCount(0);
  await card.getByRole('button', { name: '换新链接续传' }).click();

  const dialog = page.getByRole('dialog', { name: '这个链接被拒绝了' });
  await expect(dialog.getByText('服务器返回 403。换一个新链接，或者补上请求头再试')).toBeVisible();
  await dialog.getByLabel('来源页').fill('https://player.example/');
  await dialog.getByLabel('其他').fill('not a header');
  await expect(dialog.getByRole('button', { name: '续传' })).toBeDisabled();
  await dialog.getByLabel('其他').fill('Origin: https://player.example');
  await expect(dialog.getByText('Referer:https://player.example/')).toBeVisible();
  await expect(page).toHaveScreenshot('relink-dark.png', { animations: 'disabled' });

  await dialog.getByLabel('新链接').fill('https://cdn.example/hls/01/19101/master.m3u8?t=fresh');
  await dialog.getByRole('button', { name: '续传' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('article[data-status="done"]')).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('queue · a live recording shows time recorded (mock H1); stop and save finishes it', async ({ page }) => {
  const errors = await openApp(page, 'dark');
  await page.evaluate(() => (window as any).__dlp.store.app.getState().addFromText('https://example.com/livestream-slow'));
  const card = page.locator('article[data-status="running"]');
  await expect(card.getByText('● 直播')).toBeVisible({ timeout: 15_000 });
  await expect(card.getByText('录制', { exact: true })).toBeVisible();
  await expect(card.getByText(/已录 \d/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(/直播 1/)).toBeVisible();
  await expect(page).toHaveScreenshot('live-dark.png', { animations: 'disabled', mask: [card.locator('[class*="big"]'), card.getByText(/已录/)] });

  await card.getByRole('button', { name: '停止并保存' }).click();
  await expect(page.locator('article[data-status="done"]')).toBeVisible({ timeout: 15_000 });
  expect(errors).toEqual([]);
});

test('queue · clear finished drops done and failed cards, active ones stay', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'queue', 'queue');
  const failed = page.locator('[data-id="members-only"]');
  await expect(failed.getByText('需要登录才能观看')).toBeVisible();
  await page.getByRole('button', { name: '清除已完成' }).click();
  await expect(failed).toHaveCount(0);
  await expect(page.locator('[data-id="spring"]')).toHaveCount(0);
  await expect(page.locator('[data-id="sintel"]')).toBeVisible();
  expect(errors).toEqual([]);
});
