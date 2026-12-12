import { expect, test } from '@playwright/test';
import { MOCK_URL, SKINS, openApp } from './app';

const OUT = 'e2e/visual/out';

// Side-by-side images for a human to judge; the mock has random content, so this never asserts pixels.
for (const skin of SKINS) {
  test(`shell vs mock · ${skin}`, async ({ page, browser }) => {
    const errors = await openApp(page, skin);
    const app = await page.screenshot({ animations: 'disabled', path: `${OUT}/${skin}-app.png` });

    const mockPage = await browser.newPage({ viewport: { width: 1000, height: 680 } });
    await mockPage.goto(`${MOCK_URL}#queue-${skin}`);
    const mock = await mockPage.locator('.win').screenshot({ animations: 'disabled', path: `${OUT}/${skin}-mock.png` });

    const side = await browser.newPage({ viewport: { width: 2024, height: 720 } });
    const img = (b: typeof app) => `data:image/png;base64,${b.toString('base64')}`;
    await side.setContent(
      `<body style="margin:0;display:flex;gap:24px;background:#888;font:14px sans-serif">
        <figure style="margin:0"><figcaption>app</figcaption><img src="${img(app)}"></figure>
        <figure style="margin:0"><figcaption>mock #queue-${skin}</figcaption><img src="${img(mock)}"></figure></body>`,
    );
    await side.screenshot({ path: `${OUT}/${skin}-side.png`, fullPage: true });
    expect(errors).toEqual([]);
  });
}
