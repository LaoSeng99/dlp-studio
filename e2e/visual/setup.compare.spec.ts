import { expect, test } from '@playwright/test';
import { openSetup, sideBySide } from './app';

// Side-by-side for a human; the mock animates its own tiles, so this never asserts pixels.
test('setup vs mock · dark', async ({ page, browser }) => {
  const errors = await openSetup(page, 'dark');
  await sideBySide(page, browser, 'setup-dark', 'setup-dark');
  expect(errors).toEqual([]);
});
