import { test, expect } from '@playwright/test';

// The design lock: full-page screenshots of every key page, compared against the committed baseline.
// The ink, the decoding text and the clock all run on time, so the page clock is frozen at one moment (2pm UTC)
// and stepped forward a fixed amount before each capture. That keeps the canvas in the comparison instead of masking it.
test.use({ baseURL: process.env.URL, timezoneId: 'UTC' });
const T0 = new Date('2026-12-29T14:00:00Z');
const PAGES = ['/', '/blog/', '/blog/scroll-the-gita/', '/about/', '/projects/', '/stats/', '/foolish-enterprises/'];
const VIEWPORTS = [{ width: 390, height: 844 }, { width: 1440, height: 900 }];

for (const path of PAGES) for (const vp of VIEWPORTS) {
  test(`${path} @ ${vp.width}`, async ({ page }) => {
    // Vercel serves /_vercel/* only on its edge; locally it 404s, which would only add console noise.
    if (!process.env.URL?.includes('vinayshah.dev'))
      await page.route('**/_vercel/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
    await page.clock.install({ time: T0 });
    await page.clock.pauseAt(T0);
    await page.setViewportSize(vp);
    await page.goto(path, { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))));
    });
    // Let the text decode (at most 3s) and the ink settle, frame by frame.
    await page.clock.runFor(5000);
    await expect(page).toHaveScreenshot({ fullPage: true, animations: 'disabled', maxDiffPixelRatio: 0.001 });
  });
}
