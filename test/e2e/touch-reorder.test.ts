// A category dragged by touch (a tablet, or Chrome's responsive mode) in the desktop budget (2026-12-05): the browser's
// own drag and drop never starts from a finger, so the drag scrolled the months sideways and the row stayed put. Now a
// finger held on a name lifts the row, and the drag moves it, not the table. A finger that moves at once still scrolls.
// Chromium only: the touches are real ones, sent through the DevTools protocol.
import { createServer, type ViteDevServer } from 'vite';
import { type Browser, type CDPSession, chromium, type Page } from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';

let server: ViteDevServer;
let browser: Browser;
let base = '';
let page: Page;
let cdp: CDPSession;

beforeAll(async () => {
  server = await createServer({
    configFile: 'vite.config.ts',
    server: { port: 0, host: '127.0.0.1' },
    logLevel: 'error',
  });
  await server.listen();
  const address = server.httpServer?.address() as { port: number } | undefined;
  base = `http://127.0.0.1:${address?.port}`;
  browser = await chromium.launch(process.env.E2E_EXECUTABLE ? { executablePath: process.env.E2E_EXECUTABLE } : {});
}, 60_000);

// Each test opens a page of its own; left open, they fill the memory of a small machine.
afterEach(async () => {
  for (const context of browser?.contexts() ?? []) await context.close();
});

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

beforeEach(async () => {
  const context = await browser.newContext({ viewport: { width: 1015, height: 692 }, hasTouch: true });
  // Three months, so the months scroll sideways at this width.
  await context.addInitScript(() => localStorage.setItem('dd.desktop.budgetMonths', '3'));
  page = await context.newPage();
  await page.goto(`${base}/budget?demo`);
  await page.locator('tr.dd-cat [data-name-row]').first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(500);
  cdp = await context.newCDPSession(page);
}, 60_000);

const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
const sideways = () => page.evaluate(() => (document.querySelector('.dd-budget-page') as HTMLElement).scrollLeft);
/** The first master category's categories, in order. */
const firstGroup = () =>
  page.evaluate(() =>
    [...(document.querySelector('tbody:has(tr.dd-cat)') as HTMLElement).querySelectorAll('tr.dd-cat')].map((r) =>
      r.getAttribute('data-category-row'),
    ),
  );

/** A finger on the first category's name: held `hold` ms, then moved by (dx, dy) in small steps, and lifted. */
async function fingerDrag(hold: number, dx: number, dy: number) {
  const name = await page.locator('tr.dd-cat [data-name-row]').first().boundingBox();
  if (!name) throw new Error('no category name');
  const [x, y] = [name.x + name.width / 2, name.y + name.height / 2];
  await touch('touchStart', x, y);
  await page.waitForTimeout(hold);
  for (let i = 1; i <= 15; i++) {
    await touch('touchMove', x + (dx * i) / 15, y + (dy * i) / 15);
    await page.waitForTimeout(30);
  }
  await touch('touchEnd');
  await page.waitForTimeout(400);
}

it('a held category dragged down moves down, and the months stay where they were', async () => {
  const before = await firstGroup();
  expect(before.length).toBeGreaterThan(2);
  const rowH = (await page.locator('tr.dd-cat').first().boundingBox())?.height ?? 30;
  // Part way across, so a sideways scroll either way would show.
  await page.evaluate(() => {
    (document.querySelector('.dd-budget-page') as HTMLElement).scrollLeft = 150;
  });
  const left = await sideways();
  expect(left).toBeGreaterThan(0);
  // Down past the next two rows' middles, drifting sideways as a finger does.
  await fingerDrag(700, -60, rowH * 2.2);
  expect(await sideways()).toBe(left);
  const after = await firstGroup();
  expect(after.slice(0, 3)).toEqual([before[1], before[2], before[0]]);
});

it('a held category taken to the bottom edge scrolls the budget down, and drops where the finger is then', async () => {
  // A short window, so the demo's few categories have somewhere to scroll.
  await page.setViewportSize({ width: 1015, height: 420 });
  await page.waitForTimeout(300);
  const before = await firstGroup();
  const down = () => page.evaluate(() => (document.querySelector('.dd-budget-page') as HTMLElement).scrollTop);
  expect(await down()).toBe(0);
  const name = await page.locator('tr.dd-cat [data-name-row]').first().boundingBox();
  if (!name) throw new Error('no category name');
  const [x, y] = [name.x + name.width / 2, name.y + name.height / 2];
  const bottom = await page.evaluate(
    () => (document.querySelector('.dd-budget-page') as HTMLElement).getBoundingClientRect().bottom - 10,
  );
  await touch('touchStart', x, y);
  await page.waitForTimeout(700);
  for (let i = 1; i <= 10; i++) {
    await touch('touchMove', x, y + ((bottom - y) * i) / 10);
    await page.waitForTimeout(30);
  }
  // Held at the edge, the page keeps scrolling.
  await page.waitForTimeout(800);
  const scrolled = await down();
  expect(scrolled).toBeGreaterThan(100);
  // Back off the edge, so it stops, then let go.
  await touch('touchMove', x, bottom - 150);
  await page.waitForTimeout(200);
  expect(await down()).toBe(scrolled);
  await touch('touchEnd');
  await page.waitForTimeout(400);
  expect(await sideways()).toBe(0);
  // It went further down than the first master category's first rows.
  expect((await firstGroup()).slice(0, 2)).toEqual([before[1], before[2]]);
});

it('a finger that moves at once scrolls the months, and moves nothing', async () => {
  const before = await firstGroup();
  await fingerDrag(0, -120, 4);
  expect(await sideways()).toBeGreaterThan(0);
  expect(await firstGroup()).toEqual(before);
});

it('a held account in the sidebar dragged down moves down, and its register does not open', async () => {
  const names = () => page.locator('a.dd-acct[draggable]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  const before = await names();
  expect(before.length).toBeGreaterThan(2);
  const first = await page.locator('a.dd-acct[draggable]').first().boundingBox();
  if (!first) throw new Error('no account');
  const [x, y] = [first.x + first.width / 2, first.y + first.height / 2];
  const url = page.url();
  await touch('touchStart', x, y);
  await page.waitForTimeout(700);
  for (let i = 1; i <= 15; i++) {
    await touch('touchMove', x, y + (first.height * 2.3 * i) / 15);
    await page.waitForTimeout(30);
  }
  await touch('touchEnd');
  await page.waitForTimeout(400);
  expect((await names()).slice(0, 3)).toEqual([before[1], before[2], before[0]]);
  expect(page.url()).toBe(url);
});

it('a finger held and let go without moving opens the name’s card, as a right-click does', async () => {
  const name = await page.locator('tr.dd-cat [data-name-row]').first().boundingBox();
  if (!name) throw new Error('no category name');
  await touch('touchStart', name.x + name.width / 2, name.y + name.height / 2);
  await page.waitForTimeout(800);
  await touch('touchEnd');
  await page.getByRole('dialog').getByLabel('Category name').waitFor({ timeout: 5000 });
});
