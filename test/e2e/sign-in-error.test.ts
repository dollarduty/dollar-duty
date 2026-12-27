// A failed Dropbox sign-in shows a readable sentence in a square red strip across the landing page, with a close
// button; the raw OAuth code and the rounded pink bar are gone.
import { createServer, type ViteDevServer } from 'vite';
import { webkit, type Browser, type Page } from 'playwright';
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

const measure = (page: Page) =>
  page.evaluate(() => {
    const banner = document.querySelector<HTMLElement>('.banner.error')!;
    const style = getComputedStyle(banner);
    return {
      text: banner.textContent ?? '',
      radius: style.borderTopLeftRadius,
      background: style.backgroundColor,
      width: banner.getBoundingClientRect().width,
      close: banner.querySelector<HTMLButtonElement>('.toast-close') !== null,
    };
  });

it('shows a plain-language, square red sign-in error banner that can be closed', async () => {
  const context = await browser.newContext({
    viewport: { width: 1512, height: 658 },
    deviceScaleFactor: 1,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await page.goto(`${base}?demo=connect&error=access_denied`);
  await page.locator('.banner.error').waitFor({ timeout: 30_000 });
  const m = await measure(page);
  expect(m.text).toBe('Dropbox sign-in was cancelled. Try again to connect.');
  expect(m.text).not.toContain('access_denied');
  expect(m.radius).toBe('0px');
  expect(m.width).toBe(1512);
  expect(m.close).toBe(true);
  // A real red: more red than blue, unlike the old pink #f883b0.
  const [r, g, b] = m.background.match(/\d+/g)!.map(Number);
  expect(r).toBeGreaterThan(g);
  expect(r).toBeGreaterThan(b);
  await page.locator('.banner.error .toast-close').click();
  await expect.poll(() => page.locator('.banner.error').count()).toBe(0);
  await context.close();
}, 60_000);
