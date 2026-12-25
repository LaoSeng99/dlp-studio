import { expect, test } from '@playwright/test';
import { openApp, sideBySide, SKINS } from './app';

// Side-by-side images for a human to judge; no pixel asserts.
for (const skin of SKINS) {
  test(`platforms vs mock · ${skin}`, async ({ page, browser }) => {
    const errors = await openApp(page, skin, 'platforms');
    await expect(page.getByText(/^共 \d+ 个$/)).toBeVisible();
    await sideBySide(page, browser, `platforms-${skin}`, `platforms-${skin}`);
    expect(errors).toEqual([]);
  });
}
