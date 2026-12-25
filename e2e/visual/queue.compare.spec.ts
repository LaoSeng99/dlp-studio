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

