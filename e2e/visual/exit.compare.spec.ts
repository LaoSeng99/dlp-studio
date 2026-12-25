import { expect, test } from '@playwright/test';
import { openApp, sideBySide } from './app';

// Side-by-side images for a human to judge, like queue.compare.spec.ts.
for (const skin of ['dark', 'warm'] as const) {
  for (const scenario of ['exit', 'exit-live', 'exit-saving']) {
    test(`${scenario} vs mock · ${skin}`, async ({ page, browser }) => {
      const errors = await openApp(page, skin, 'queue', scenario);
      await expect(page.getByRole('dialog')).toBeVisible();
      await sideBySide(page, browser, `queue-${skin}`, `${scenario}-${skin}`, (p) => p.evaluate('openExit()').then(() => undefined));
      expect(errors).toEqual([]);
    });
  }
}
