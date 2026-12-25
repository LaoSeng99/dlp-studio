import { expect, test } from '@playwright/test';
import { openApp, sideBySide, SKINS } from './app';

const NOW = new Date('2026-12-25T14:30:00');

// Side-by-side images for a human to judge; no pixel asserts.
for (const skin of SKINS) {
  test(`history vs mock · ${skin}`, async ({ page, browser }) => {
    await page.clock.setFixedTime(NOW);
    const errors = await openApp(page, skin, 'history', 'history');
    await expect(page.getByText('共 12 条')).toBeVisible();
    await sideBySide(page, browser, `history-${skin}`, `history-${skin}`);
    expect(errors).toEqual([]);
  });
}

test('history menu vs mock', async ({ page, browser }) => {
  await page.clock.setFixedTime(NOW);
  const errors = await openApp(page, 'dark', 'history', 'history');
  await page.locator('[data-history]').filter({ hasText: 'Spring' }).getByRole('button', { name: '更多' }).click();
  await sideBySide(page, browser, 'history-dark', 'history-menu-dark', async (mock) => {
    await mock.locator('.hr[data-id="h2"] .cb').click();
    await mock.waitForTimeout(300);
  });
  expect(errors).toEqual([]);
});

test('history states, for a human to judge', async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  const shot = (name: string) => page.screenshot({ animations: 'disabled', path: `e2e/visual/out/history-${name}.png` });
  const errors = await openApp(page, 'dark', 'history');
  await expect(page.getByText('还没有下载记录')).toBeVisible();
  await shot('empty');
  await openApp(page, 'dark', 'history', 'history');
  await page.getByRole('textbox', { name: '搜索历史' }).fill('没有这个');
  await expect(page.getByText('没有匹配的记录')).toBeVisible();
  await shot('no-match');
  expect(errors).toEqual([]);
});
