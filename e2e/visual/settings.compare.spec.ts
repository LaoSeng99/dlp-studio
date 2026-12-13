import { expect, test } from '@playwright/test';
import { SKINS, openApp, sideBySide } from './app';

for (const skin of SKINS) {
  test(`settings vs mock · ${skin}`, async ({ page, browser }) => {
    const errors = await openApp(page, skin, 'settings');
    await sideBySide(page, browser, `settings-${skin}`, `settings-${skin}`);
    expect(errors).toEqual([]);
  });
}
