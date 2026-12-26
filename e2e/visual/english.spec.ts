import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { openApp, openSetup } from './app';

type Tree = { [k: string]: string | Tree };
const EN = JSON.parse(readFileSync('src/shared/locales/en.json', 'utf8')) as Tree;

/** The English text of a key, so a reworded message does not break the way to a page. */
const en = (key: string, params: Record<string, string | number> = {}): string => {
  const text = key.split('.').reduce<string | Tree>((at, k) => (at as Tree)[k], EN);
  if (typeof text !== 'string') throw new Error(`no text for ${key}`);
  return text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(params[k]));
};

const app = (page: Page, run: string) => page.evaluate(`(async () => { const dlp = window.__dlp; const st = dlp.store.app.getState(); ${run} })()`);
const add = (page: Page, text: string) => app(page, `st.addFromText(${JSON.stringify(text)})`);
const button = (page: Page, key: string) => page.getByRole('button', { name: en(key), exact: true });
const status = (page: Page, s: string) => expect(page.locator(`article[data-status="${s}"]`).first()).toBeVisible({ timeout: 15_000 });

/** Names that stay as they are in every language. */
const NOT_TRANSLATED = ['简体中文'];

/** Han characters in anything the user can read or a screen reader says. */
const hanOnPage = (page: Page) =>
  page.evaluate((keep) => {
    const seen = [document.body.innerText];
    for (const el of document.querySelectorAll('*')) for (const a of ['title', 'aria-label', 'placeholder', 'alt']) seen.push(el.getAttribute(a) ?? '');
    for (const el of document.querySelectorAll('input, textarea')) seen.push((el as HTMLInputElement).value);
    return seen.flatMap((s) => s.split('\n')).filter((s) => /\p{Script=Han}/u.test(s) && !keep.includes(s.trim()));
  }, NOT_TRANSLATED);

/** Text and buttons that something around them cuts off. An ellipsis is fine, the full text is in a tooltip. */
const cutOff = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const cut = (from: Element, right: number, name: string) => {
      for (let el: Element | null = from; el; el = el.parentElement) {
        const css = getComputedStyle(el);
        if (css.overflowX === 'visible' || css.display === 'inline') continue;
        if (css.textOverflow === 'ellipsis' && css.display !== 'flex') return;
        const edge = el.getBoundingClientRect().right;
        if (right > edge + 1) return void out.push(`${name}: ${Math.round(right - edge)}px`);
      }
      if (right > innerWidth + 1) out.push(`${name}: past the window`);
    };
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = texts.nextNode(); n; n = texts.nextNode()) {
      if (!n.textContent!.trim() || !n.parentElement?.checkVisibility()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      cut(n.parentElement, Math.max(...[...range.getClientRects()].map((r) => r.right)), n.textContent!.trim().slice(0, 60));
    }
    for (const b of document.querySelectorAll('button')) if (b.checkVisibility()) cut(b.parentElement!, b.getBoundingClientRect().right, `button ${b.textContent || b.title || b.ariaLabel}`);
    return out;
  });

interface Shot {
  name: string;
  view?: string;
  scenario?: string;
  prepare?: (page: Page) => Promise<unknown>;
  mask?: (page: Page) => ReturnType<Page['locator']>[];
}

const DIRECT = 'https://cdn.example/hls/01/master.m3u8?t=a';

const SHOTS: Shot[] = [
  { name: 'queue-empty' },
  { name: 'queue', scenario: 'queue' },
  { name: 'queue-failed', scenario: 'queue-failed' },
  { name: 'pick-first', scenario: 'pick-first' },
  { name: 'picker-rec', scenario: 'picker-rec' },
  { name: 'picker-diy', scenario: 'picker-diy' },
  { name: 'picker-list', scenario: 'picker-list' },
  { name: 'exit', scenario: 'exit' },
  { name: 'exit-live', scenario: 'exit-live' },
  { name: 'exit-saving', scenario: 'exit-saving' },
  { name: 'lists-empty', view: 'lists' },
  { name: 'lists', view: 'lists', scenario: 'lists' },
  { name: 'lists-sync', view: 'lists', scenario: 'lists-sync' },
  { name: 'syncbar', scenario: 'lists-sync' },
  {
    name: 'newlist', view: 'lists', scenario: 'lists',
    prepare: async (page) => {
      await button(page, 'lists.new').click();
      await page.getByRole('dialog').locator('textarea').fill('https://example.com/@open-movie-studio\nnot a link\nhttps://example.com/@open-film-archive');
    },
  },
  { name: 'list-command', view: 'lists', scenario: 'lists', prepare: (page) => button(page, 'common.command').click() },
  { name: 'history', view: 'history', scenario: 'history' },
  { name: 'history-cleanup', view: 'history', scenario: 'history', prepare: (page) => button(page, 'history.cleanup').click() },
  { name: 'history-menu', view: 'history', scenario: 'history', prepare: (page) => page.locator('[data-history]').nth(1).getByRole('button', { name: en('common.more') }).click() },
  {
    name: 'history-picked', view: 'history', scenario: 'history',
    prepare: async (page) => {
      for (const i of [0, 2, 3]) await page.locator('[data-history]').nth(i).getByRole('checkbox').click();
    },
  },
  { name: 'presets-builtin', view: 'presets' },
  { name: 'presets', view: 'presets', scenario: 'presets', prepare: (page) => page.getByRole('button', { name: /Car subtitles/ }).click() },
  {
    name: 'presets-end', view: 'presets', scenario: 'presets',
    prepare: async (page) => {
      await page.getByRole('button', { name: /Car subtitles/ }).click();
      await page.getByRole('switch').last().scrollIntoViewIfNeeded();
    },
  },
  { name: 'platforms', view: 'platforms', prepare: (page) => expect(page.getByText(/^\d+ sites$/)).toBeVisible() },
  { name: 'settings', view: 'settings' },
  { name: 'settings-end', view: 'settings', prepare: (page) => page.getByRole('switch').last().scrollIntoViewIfNeeded() },
  { name: 'cmd-queue', prepare: (page) => button(page, 'common.command').click() },
  { name: 'name-modal', prepare: async (page) => { await add(page, `${DIRECT}\nhttps://cdn.example/hls/02/master.m3u8?t=b`); await expect(page.getByRole('dialog')).toBeVisible(); } },
  {
    name: 'seen-modal',
    prepare: async (page) => {
      await add(page, 'https://example.com/v/ok?from=a');
      await status(page, 'done');
      await app(page, 'st.clearFinished()');
      await add(page, 'https://example.com/v/ok?from=a');
      await expect(page.getByRole('dialog')).toBeVisible();
    },
  },
  {
    name: 'retry-wait',
    prepare: async (page) => {
      await app(page, "dlp.retryDelays.ms = [600000, 600000, 600000]; await st.updateSettings({ autoSkipFragments: false }); st.addFromText('https://example.com/v/fragment-gap');");
      await status(page, 'waiting-retry');
    },
    mask: (page) => [page.locator('article [class*="big"]'), page.getByText(/retry in/)],
  },
  {
    name: 'gap-wait',
    prepare: async (page) => {
      await app(page, "dlp.retryDelays.ms = [600000, 600000, 600000]; await st.updateSettings({ autoSkipFragments: false }); st.addFromText('https://example.com/v/fragment-gap');");
      await status(page, 'waiting-retry');
      await button(page, 'card.skipMissing').click();
      await status(page, 'awaiting-gap');
    },
  },
  { name: 'collection', prepare: async (page) => { await add(page, 'https://example.com/album/mixtape'); await status(page, 'awaiting-collection'); } },
  {
    name: 'relink',
    prepare: async (page) => {
      await add(page, 'https://cdn.example/hls/01/19101/master.m3u8?t=denied&e=14400');
      await button(page, 'name.useDefault').click();
      await status(page, 'failed');
      await button(page, 'card.relink').click();
    },
  },
  {
    name: 'live',
    prepare: async (page) => {
      await add(page, 'https://example.com/livestream-slow');
      await expect(page.locator('article').getByText(/Recorded|recorded/)).toBeVisible({ timeout: 15_000 });
    },
    mask: (page) => [page.locator('article [class*="big"]'), page.getByText(/recorded/i)],
  },
];

async function check(page: Page, name: string, mask: Shot['mask']) {
  await page.mouse.move(5, 300);
  await page.screenshot({ animations: 'disabled', path: `e2e/visual/out/en-${name}.png`, mask: mask?.(page) });
  expect.soft(await hanOnPage(page), 'text left in Chinese').toEqual([]);
  expect.soft(await cutOff(page), 'text that does not fit').toEqual([]);
}

for (const s of SHOTS) {
  test(`english · ${s.name}`, async ({ page }) => {
    if (s.scenario === 'history') await page.clock.setFixedTime(new Date('2026-12-25T14:30:00'));
    const errors = await openApp(page, 'dark', s.view, s.scenario, 'en');
    await s.prepare?.(page);
    await check(page, s.name, s.mask);
    expect(errors).toEqual([]);
  });
}

/** `slow` holds the card in one stage, a real card also has the command button beside the cancel button. */
test('english · every stage of a running card', async ({ page }) => {
  const errors = await openApp(page, 'dark', 'queue', '', 'en');
  await add(page, 'https://example.com/v/slow');
  await status(page, 'running');
  await expect(page.locator('article button')).toHaveCount(2);
  for (const patch of ["stage: { kind: 'starting' }", "stage: { kind: 'postprocess', name: 'Merger' }", "stage: { kind: 'verifying' }", "stage: { kind: 'download', stream: 'video' }, retry: { fragment: 1284, attempt: 2, max: 3 }"]) {
    await app(page, `const { tasks, order } = st; dlp.store.app.setState({ tasks: { ...tasks, [order[0]]: { ...tasks[order[0]], retry: null, ${patch} } } });`);
    expect.soft(await cutOff(page), patch).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test('english · setup', async ({ page }) => {
  const errors = await openSetup(page, 'dark', 'en');
  await check(page, 'setup', undefined);
  expect(errors).toEqual([]);
});
