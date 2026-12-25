import { expect, type Page, test } from '@playwright/test';
import { openApp } from './app';

/** Watches every frame for a move or resize. Spinners, sweeps and progress bars may keep moving (style.md §4). */
async function watch(page: Page) {
  await page.evaluate(() => {
    const MOVES = ['transform', 'translate', 'scale', 'rotate', 'left', 'top', 'right', 'bottom', 'width', 'height', 'marginTop', 'marginLeft'];
    const seen = new Set<string>();
    // Motion's layout pass writes a transform for one frame and clears it before painting the next; that is not motion. On a leaving (inert) element it is.
    const last = new WeakMap<Element, { at: number; run: number }>();
    let now = 0;
    (window as any).__moves = seen;
    const where = (el: Element | null) => `${el?.tagName.toLowerCase()}.${el?.getAttribute('class') ?? ''}`;
    const look = () => {
      now++;
      for (const a of document.getAnimations()) {
        const effect = a.effect as KeyframeEffect;
        if (effect.getComputedTiming().endTime === Infinity) continue;
        const props = effect.getKeyframes().flatMap((k) => Object.keys(k));
        if (/(^|_)bar/.test(effect.target?.parentElement?.getAttribute('class') ?? '')) continue;
        const bad = props.filter((p) => MOVES.includes(p));
        if (bad.length > 0) seen.add(`${where(effect.target)}: ${bad.join(',')}`);
      }
      // Motion writes to the style attribute when it does not hand over to WAAPI.
      for (const el of document.querySelectorAll<HTMLElement>('[style*="transform"]')) {
        const m = /transform:\s*([^;]+)/.exec(el.getAttribute('style') ?? '')?.[1].trim();
        if (!m || m === 'none') continue;
        const before = last.get(el);
        const run = before?.at === now - 1 ? before.run + 1 : 1;
        last.set(el, { at: now, run });
        if (run > 2 || el.inert) seen.add(`${where(el)}: style ${m}`);
      }
      requestAnimationFrame(look);
    };
    look();
  });
  return () => page.evaluate(() => [...((window as any).__moves as Set<string>)]);
}

/** Hovers one element per class, so a hundred equal rows count once. */
async function movesOnHover(page: Page): Promise<string[]> {
  const out: string[] = [];
  const picks = await page.evaluate(() => {
    const byClass = new Map<string, number>();
    document.querySelectorAll('button, article, [role="listitem"]').forEach((el, i) => {
      el.setAttribute('data-hover', String(i));
      if (el.checkVisibility() && !byClass.has(el.className)) byClass.set(el.className, i);
    });
    return [...byClass.values()];
  });
  for (const i of picks) {
    const el = page.locator(`[data-hover="${i}"]`);
    const read = () => el.evaluate((x) => `${getComputedStyle(x).transform} ${getComputedStyle(x).scale}`);
    const before = await read();
    if (!(await el.hover({ timeout: 500, force: true }).then(() => true, () => false))) continue;
    if ((await read()) !== before) out.push(`${await el.evaluate((x) => x.outerHTML.slice(0, 90))}`);
  }
  return out;
}

const PAGES = [['queue', 'queue-failed'], ['queue', 'queue'], ['lists', 'lists-sync'], ['history', 'history'], ['presets', 'presets'], ['platforms', ''], ['settings', '']] as const;
for (const [view, scenario] of PAGES) {
  test(`reduced motion · nothing moves on ${view} ${scenario}`, async ({ page }) => {
    await openApp(page, 'dark', 'queue', scenario || undefined);
    const moves = await watch(page);
    await page.evaluate((v) => (window as any).__dlp.store.app.getState().setView(v), view);
    await page.waitForTimeout(500);
    // The download button takes no hover while the box is empty.
    if (view === 'queue') await page.getByPlaceholder(/粘贴链接/).fill('https://example.com/v/hover');
    expect(await movesOnHover(page)).toEqual([]);
    expect(await moves()).toEqual([]);
  });
}

test('reduced motion · windows, menus, the command sheet and a full download', async ({ page }) => {
  await openApp(page, 'dark', 'queue');
  const moves = await watch(page);
  const act = (js: string) => page.evaluate(`{ const s = window.__dlp.store.app.getState(); ${js} }`);
  await act("s.addFromText('https://example.com/v/ok')");
  await page.getByRole('button', { name: '命令' }).first().click();
  await page.keyboard.press('Escape');
  await expect(page.locator('article')).toHaveAttribute('data-status', 'done', { timeout: 15_000 });
  await act("s.addFromText('https://cdn.example.com/hls/master.m3u8')");
  await expect(page.getByRole('dialog')).toBeVisible();
  await act('s.requestClose()');
  await expect(page.getByRole('dialog', { name: /^还有/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('article')).toHaveCount(1);
  await act("s.setView('history')");
  await page.getByRole('button', { name: '更多' }).click();
  await page.getByRole('menuitem', { name: /^删除记录 / }).click();
  await expect(page.getByText('还没有下载记录')).toBeVisible();
  await act("s.setView('queue'); s.clearFinished()");
  await expect(page.getByText('粘贴链接开始下载')).toBeVisible();
  expect(await moves()).toEqual([]);
});

for (const [view, act] of [['queue', 's.clearFinished()'], ['history', "s.removeHistory(s.history[0].id, 'record')"]] as const) {
  test(`reduced motion · what leaves ${view} only fades`, async ({ page }) => {
    await openApp(page, 'dark', 'queue', view);
    await page.evaluate((v) => (window as any).__dlp.store.app.getState().setView(v), view);
    await page.waitForTimeout(500);
    const moves = await watch(page);
    const items = page.locator(view === 'queue' ? 'article' : '[data-history]');
    const before = await items.count();
    await page.evaluate(`{ const s = window.__dlp.store.app.getState(); ${act} }`);
    await expect.poll(() => items.count()).toBeLessThan(before);
    expect(await moves()).toEqual([]);
  });
}
