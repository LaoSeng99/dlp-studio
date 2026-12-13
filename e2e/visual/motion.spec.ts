import { readFileSync } from 'node:fs';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { openApp } from './app';

// playwright.config.ts turns motion off for every other spec.
test.use({ reducedMotion: 'no-preference' });

const OUT = 'e2e/visual/out';
const slot = (page: Page, id: string) => page.locator(`article[data-id="${id}"]`).locator('..');
const box = async (page: Page, id: string) => (await slot(page, id).boundingBox())!;

/** Motion runs on rAF and performance.now, both faked here; opacity may run on WAAPI, so seek those to the same time. */
async function freezeAt(page: Page, ms: number, elapsed: { ms: number }) {
  await page.clock.runFor(ms - elapsed.ms);
  elapsed.ms = ms;
  await page.evaluate((t) => {
    const before: Set<Animation> = (window as any).__preAnims;
    for (const a of document.getAnimations()) if (!before.has(a)) a.pause(), (a.currentTime = t);
  }, ms);
}

/** Only animations started by the action get seeked; rewinding page-enter or skin fades would dim the frame. */
const markAnimations = (page: Page) => page.evaluate(() => ((window as any).__preAnims = new Set(document.getAnimations())));

async function withReference(browser: Browser, frames: string[], ref: string, name: string) {
  const img = (p: string) => `data:image/png;base64,${readFileSync(p).toString('base64')}`;
  const side = await browser.newPage({ viewport: { width: 1600, height: 720 } });
  await side.setContent(
    `<body style="margin:0;display:flex;flex-wrap:wrap;gap:16px;background:#888;font:14px sans-serif">` +
      frames.map((f) => `<figure style="margin:0"><figcaption>${f}</figcaption><img src="${img(f)}"></figure>`).join('') +
      `<figure style="margin:0"><figcaption>${ref}</figcaption><img src="${img(ref)}"></figure></body>`,
  );
  await side.screenshot({ path: `${OUT}/${name}-side.png`, fullPage: true });
  await side.close();
}

async function openPaused(page: Page) {
  await page.clock.install();
  const errors = await openApp(page, 'dark', 'queue', 'queue');
  await expect(page.locator('article[data-id="ed"]')).toBeVisible();
  // CSS runs on the real document timeline: let the skin fade and page-enter finish before freezing anything.
  await expect
    .poll(() =>
      page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity).length),
    )
    .toBe(0);
  // Time still flows until pauseAt, so aim far enough ahead; the jump also lets page-enter finish.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  return errors;
}

test('motion · cancel slides out, the rest fill in 140ms later (style.md §3 B)', async ({ page, browser }) => {
  const errors = await openPaused(page);
  const before = await box(page, 'ed');
  const t = { ms: 0 };
  await markAnimations(page);
  await page.evaluate(() => (window as any).__dlp.store.app.getState().cancel('tos'));

  await freezeAt(page, 120, t);
  await page.screenshot({ path: `${OUT}/motion-cancel-120.png`, animations: 'allow' });
  const gone = await slot(page, 'tos').evaluate((el) => ({ o: Number(getComputedStyle(el).opacity), tr: getComputedStyle(el).transform }));
  expect(gone.o).toBeLessThan(1);
  expect(gone.tr).not.toBe('none');
  expect((await box(page, 'ed')).x).toBeCloseTo(before.x, 0);

  await freezeAt(page, 260, t);
  await page.screenshot({ path: `${OUT}/motion-cancel-260.png`, animations: 'allow' });
  const mid = (await box(page, 'ed')).x;

  await freezeAt(page, 900, t);
  const after = (await box(page, 'ed')).x;
  expect(after).toBeLessThan(before.x);
  expect(mid).toBeLessThan(before.x);
  expect(mid).toBeGreaterThan(after);
  await page.evaluate(() =>
    document.getAnimations().forEach((a) => (a.effect?.getComputedTiming().endTime === Infinity ? a.play() : a.finish())),
  );
  await page.clock.runFor(100);
  await expect(page.locator('article[data-id="tos"]')).toHaveCount(0);

  await withReference(browser, [`${OUT}/motion-cancel-120.png`, `${OUT}/motion-cancel-260.png`], 'docs/ui/round2/motion-cancel.png', 'motion-cancel');
  expect(errors).toEqual([]);
});

test('motion · a finished card moves to 已结束 without remounting (style.md §3 B)', async ({ page, browser }) => {
  const errors = await openPaused(page);
  await page.locator('article[data-id="tos"]').evaluate((el) => (el.dataset.mark = 'same'));
  const before = await box(page, 'tos');
  const t = { ms: 0 };
  await markAnimations(page);
  await page.evaluate(() => {
    const app = (window as any).__dlp.store.app;
    const { tasks } = app.getState();
    app.setState({ tasks: { ...tasks, tos: { ...tasks.tos, status: 'done', files: ['C:\\Users\\fake\\Videos\\Tears of Steel.mp4'] } } });
  });

  await freezeAt(page, 160, t);
  await page.screenshot({ path: `${OUT}/motion-done-160.png`, animations: 'allow' });
  const mid = await box(page, 'tos');

  await freezeAt(page, 900, t);
  const after = await box(page, 'tos');
  expect(after.y).toBeGreaterThan(before.y);
  expect(mid.y).toBeGreaterThan(before.y);
  expect(mid.y).toBeLessThan(after.y);
  await expect(page.locator('article[data-id="tos"]')).toHaveAttribute('data-mark', 'same');

  await withReference(browser, [`${OUT}/motion-done-160.png`], 'docs/ui/round2/motion-done.png', 'motion-done');
  expect(errors).toEqual([]);
});

test('motion · reduced motion enters with a fade only', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = await openPaused(page);
  const t = { ms: 0 };
  await markAnimations(page);
  await page.evaluate(() => {
    const app = (window as any).__dlp.store.app;
    const { tasks, order } = app.getState();
    app.setState({ tasks: { ...tasks, fresh: { ...tasks.bbb, id: 'fresh' } }, order: [...order, 'fresh'] });
  });
  await freezeAt(page, 60, t);
  const s = await slot(page, 'fresh').evaluate((el) => ({ o: Number(getComputedStyle(el).opacity), tr: getComputedStyle(el).transform }));
  expect(s.o).toBeGreaterThan(0);
  expect(s.o).toBeLessThan(1);
  expect(s.tr).toBe('none');
  await page.screenshot({ path: `${OUT}/motion-reduce-60.png`, animations: 'allow' });
  await freezeAt(page, 200, t);
  expect(await slot(page, 'fresh').evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(1);
  expect(errors).toEqual([]);
});
