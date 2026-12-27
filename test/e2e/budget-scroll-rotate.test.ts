// The Budget list must stay a scroller whatever fits on screen. With every group collapsed the list can fit in portrait
// and not in landscape. If it stops overflowing, iOS stops giving drags to it: no bounce, no pull to refresh, and the
// drag falls through to the locked page, so scrolling turns glitchy after a turn to landscape and back. This runs the
// demo on the dev server in WebKit, the engine behind iOS Safari, at an iPhone's size in both orientations.
import { createServer, type ViteDevServer } from 'vite';
import { devices, webkit, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, expect, it } from 'vitest';

let server: ViteDevServer;
let browser: Browser;
let base = '';

beforeAll(async () => {
  server = await createServer({ logLevel: 'silent', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  base = server.resolvedUrls!.local[0];
  browser = await webkit.launch();
}, 120_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

const PORTRAIT = { width: 393, height: 659 };
const LANDSCAPE = { width: 852, height: 300 };

/** The Budget scroller's size, the bottom padding it keeps for the bar, and whether the tab bar is tucked away. */
const measure = (page: Page) =>
  page.evaluate(() => {
    const s = document.querySelector<HTMLElement>('.tab-scroller')!;
    return {
      scrollHeight: s.scrollHeight,
      clientHeight: s.clientHeight,
      padding: Number.parseFloat(getComputedStyle(s).paddingBottom),
      away: !!document.querySelector('.dock.away'),
    };
  });

it('with every group collapsed, the list can still scroll in portrait, in landscape and back in portrait, and the bar stays', async () => {
  const context = await browser.newContext({ ...devices['iPhone 15'], viewport: PORTRAIT, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(`${base}?demo`);
  await page.getByRole('button', { name: 'More' }).click({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Collapse All/ }).click();
  await page.waitForFunction(() => {
    const groups = [...document.querySelectorAll('.budget-page:not(.before):not(.after) .cat-group')];
    return groups.length > 0 && groups.every((g) => g.getAttribute('aria-expanded') === 'false');
  });

  for (const viewport of [PORTRAIT, LANDSCAPE, PORTRAIT]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(150);
    const m = await measure(page);
    const at = `${viewport.width}x${viewport.height}: ${JSON.stringify(m)}`;
    // Something to scroll, so iOS always gives a drag to the list...
    expect(m.scrollHeight, at).toBeGreaterThan(m.clientHeight);
    // ...but the bar doesn't take that for content to scroll to, and stays put.
    expect(m.away, at).toBe(false);
  }
  await context.close();
}, 60_000);
