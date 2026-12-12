import { expect, test } from '@playwright/test';
import { SKINS, openApp } from './app';

for (const skin of SKINS) {
  test(`shell · ${skin}`, async ({ page }) => {
    const errors = await openApp(page, skin);
    await expect(page).toHaveScreenshot(`shell-${skin}.png`, { animations: 'disabled' });
    expect(errors).toEqual([]);
  });
}
