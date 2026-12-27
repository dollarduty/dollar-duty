// The title bar's controls hold still and land on whole pixels (2026-12-05): a control whose width
// was its text's (the months button's digit, the strip's year) moved itself or its neighbours by a pixel or
// two each time the text changed, and put the icon buttons beside it on fractions of a pixel. WebKit by default;
// E2E_BROWSER=chromium runs it in Chromium.
import { createServer, type ViteDevServer } from 'vite';
import { type Browser, chromium, type Page, webkit } from 'playwright';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

let server: ViteDevServer;
let browser: Browser;
let base = '';
let page: Page;

beforeAll(async () => {
  server = await createServer({ configFile: 'vite.config.ts', server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  await server.listen();
  const address = server.httpServer?.address() as { port: number } | undefined;
  base = `http://127.0.0.1:${address?.port}`;
  const engine = process.env.E2E_BROWSER === 'chromium' ? chromium : webkit;
  browser = await engine.launch(process.env.E2E_EXECUTABLE ? { executablePath: process.env.E2E_EXECUTABLE } : {});
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

beforeEach(async () => {
  page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.goto(`${base}/budget?demo`);
  await page.getByRole('button', { name: /^Months shown: / }).waitFor({ timeout: 30_000 });
});

type Box = { x: number; y: number; w: number; h: number };
const box = (name: RegExp) =>
  page.getByRole('button', { name }).first().evaluate((e): Box => {
    const r = e.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
const whole = (n: number) => Math.abs(n - Math.round(n)) < 0.01;

it('the months button keeps its box through one, two and three', async () => {
  const button = page.getByRole('button', { name: /^Months shown: / });
  const first = await box(/^Months shown: /);
  for (let i = 0; i < 3; i++) {
    await button.click();
    expect(await box(/^Months shown: /)).toEqual(first);
  }
  expect(whole(first.w)).toBe(true);
}, 60_000);

it("the title bar's end lands on whole pixels", async () => {
  const lefts = await page.locator('.dd-titlebar-end button').evaluateAll((all) => all.map((b) => [b.getAttribute('aria-label'), b.getBoundingClientRect().left, b.getBoundingClientRect().width] as const));
  expect(lefts.length).toBeGreaterThan(2);
  for (const [name, left, width] of lefts) expect({ name, left: whole(left), width: whole(width) }).toEqual({ name, left: true, width: true });
}, 60_000);

it('the month strip stays put when its year turns', async () => {
  const year = () => page.getByRole('button', { name: /: choose a month$/ }).getAttribute('aria-label');
  const before = await year();
  // A cold first load can measure the strip before it is laid out: wait for its arrow to have a box.
  await expect.poll(async () => (await box(/^Previous month$/)).w).toBeGreaterThan(0);
  const prev = await box(/^Previous month$/);
  const next = page.getByRole('button', { name: /^Next month$/ });
  for (let i = 0; i < 13 && (await year()) === before; i++) await next.click();
  expect(await year()).not.toBe(before);
  expect(await box(/^Previous month$/)).toEqual(prev);
}, 60_000);

it("the filter chips and a chip's count sit on whole pixels", async () => {
  const tops = await page.locator('.dd-corner-line .k-chip, .dd-corner-line .k-chip-count').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().top));
  expect(tops.length).toBeGreaterThan(1);
  for (const top of tops) expect(whole(top)).toBe(true);
}, 60_000);
