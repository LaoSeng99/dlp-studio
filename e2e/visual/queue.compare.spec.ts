import { expect, test } from '@playwright/test';
import { openApp, sideBySide } from './app';

// Side-by-side images for a human to judge; the mock animates and has features the app does not yet, so no pixel asserts.
for (const skin of ['dark', 'warm'] as const) {
  test(`queue vs mock · ${skin}`, async ({ page, browser }) => {
    const errors = await openApp(page, skin, 'queue', 'queue');
    await expect(page.locator('[data-id="members-only"]')).toBeVisible();
    await sideBySide(page, browser, `queue-${skin}`, `queue-${skin}`);
    expect(errors).toEqual([]);
  });
}

for (const skin of ['dark', 'warm'] as const) {
  test(`queue-failed · ${skin}`, async ({ page }) => {
    await openApp(page, skin, 'queue', 'queue-failed');
    await expect(page.getByRole('button', { name: '重试失败的 2 个' })).toBeVisible();
    await page.screenshot({ animations: 'disabled', path: `e2e/visual/out/queue-failed-${skin}-app.png` });
  });
}
