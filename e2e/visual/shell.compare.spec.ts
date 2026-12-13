import { expect, test } from '@playwright/test';
import { SKINS, openApp, sideBySide } from './app';

// Side-by-side images for a human to judge; the mock has random content, so this never asserts pixels.
for (const skin of SKINS) {
  test(`shell vs mock · ${skin}`, async ({ page, browser }) => {
    const errors = await openApp(page, skin);
    await sideBySide(page, browser, `queue-${skin}`, skin);
    expect(errors).toEqual([]);
  });
}
