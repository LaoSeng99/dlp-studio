import { type Browser, expect, type Page } from '@playwright/test';

export const SKINS = ['dark', 'warm', 'neutral'] as const;
export type Skin = (typeof SKINS)[number];

/** E2E_PORT lets the fake server run beside a `tauri dev` that holds 1420. */
export const APP_PORT = process.env.E2E_PORT ?? '1420';
export const APP_URL = `http://localhost:${APP_PORT}/`;
export const MOCK_URL = 'http://127.0.0.1:5178/round2/hybrid.html';

/** Opens the fake-mode app, waits for boot and applies a skin through the store, as the settings page will. */
export async function openApp(page: Page, skin: Skin, view = 'queue', scenario = '', lang = 'zh-CN'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${APP_URL}?scenario=${scenario}&lang=${lang}`);
  await page.waitForFunction(() => (window as any).__dlp?.store.app.getState().boot === 'ready');
  await page.evaluate(async ([s, v]) => {
    const st = (window as any).__dlp.store.app.getState();
    st.setView(v);
    await st.updateSettings({ skin: s });
  }, [skin, view] as const);
  await expect(page.locator('html')).toHaveAttribute('data-skin', skin);
  return errors;
}

/** Runs the real `setup-error` flow to the end, then holds ffmpeg at 61% so the frame matches `#setup-*`. */
export async function openSetup(page: Page, skin: Skin, lang = 'zh-CN'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${APP_URL}?scenario=setup-error&lang=${lang}`);
  await page.waitForFunction(() => (window as any).__dlp?.store.app.getState().boot === 'ready');
  await page.evaluate((s) => (window as any).__dlp.store.app.getState().updateSettings({ skin: s }), skin);
  await expect(page.locator('[data-dep="deno"]')).toHaveAttribute('data-state', 'error');
  await expect(page.locator('[data-dep="ffmpeg"]')).toHaveAttribute('data-state', 'done', { timeout: 15_000 });
  await page.evaluate(() => {
    const app = (window as any).__dlp.store.app;
    const { deps } = app.getState();
    const total = 94_371_840;
    app.setState({ deps: { ...deps, ffmpeg: { status: null, tile: { kind: 'downloading', tag: 'latest', downloaded: total * 0.61, total } } } });
  });
  await expect(page.locator('[data-dep="ffmpeg"]')).toHaveAttribute('data-state', 'downloading');
  return errors;
}

/** Saves app, mock and a side-by-side image under e2e/visual/out for a human to judge. */
export async function sideBySide(page: Page, browser: Browser, mockHash: string, name: string, prepareMock?: (p: Page) => Promise<void>): Promise<void> {
  const OUT = 'e2e/visual/out';
  const app = await page.screenshot({ animations: 'disabled', path: `${OUT}/${name}-app.png` });
  const mockPage = await browser.newPage({ viewport: { width: 1000, height: 680 } });
  await mockPage.goto(`${MOCK_URL}#${mockHash}`);
  await prepareMock?.(mockPage);
  const mock = await mockPage.locator('.win').screenshot({ animations: 'disabled', path: `${OUT}/${name}-mock.png` });
  const side = await browser.newPage({ viewport: { width: 2024, height: 720 } });
  const img = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;
  await side.setContent(
    `<body style="margin:0;display:flex;gap:24px;background:#888;font:14px sans-serif">
      <figure style="margin:0"><figcaption>app</figcaption><img src="${img(app)}"></figure>
      <figure style="margin:0"><figcaption>mock #${mockHash}</figcaption><img src="${img(mock)}"></figure></body>`,
  );
  await side.screenshot({ path: `${OUT}/${name}-side.png`, fullPage: true });
}
