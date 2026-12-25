import { expect, type Page, test } from '@playwright/test';
import { openApp, sideBySide } from './app';

// Side-by-side images for a human to judge, like queue.compare.spec.ts.
const openMock = (act: string) => (p: Page) => p.evaluate(act).then(() => undefined);
const ED = "tasks.find((t) => t.title === 'Elephants Dream').id";
const CASES = [
  ['picker-rec', `openPicker(${ED})`],
  ['picker-diy', `openPicker(${ED}); PK.tab = 'diy'; PK.v = '399'; PK.ctn = 'mp4'; PK.rec = -1; renderPicker()`],
] as const;

for (const skin of ['dark', 'warm'] as const) {
  for (const [scenario, act] of CASES) {
    test(`${scenario} vs mock · ${skin}`, async ({ page, browser }) => {
      const errors = await openApp(page, skin, 'queue', scenario);
      await expect(page.getByRole('dialog')).toBeVisible();
      await sideBySide(page, browser, `queue-${skin}`, `${scenario}-${skin}`, openMock(act));
      expect(errors).toEqual([]);
    });
  }
}

test('pick-first cards · warm', async ({ page }) => {
  await openApp(page, 'warm', 'queue', 'pick-first');
  await expect(page.getByRole('button', { name: '选择规格' })).toHaveCount(3);
  await page.screenshot({ animations: 'disabled', path: 'e2e/visual/out/pick-first-warm-app.png' });
});
