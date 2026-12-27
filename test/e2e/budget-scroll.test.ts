// The budget page's scrollbar runs as Actual's does: beside the category rows alone, from under the column names to the
// foot of the window, while the header (the month strip, the month cards and the columns' names with their totals) stays
// pinned. Checked by what is drawn: the scrollbar's strip of pixels is the page's colour beside the header and has the
// thumb just under the column names. WebKit by default, as the other browser checks; E2E_BROWSER=chromium runs them in Chromium.
import { createServer, type ViteDevServer } from 'vite';
import { type Browser, chromium, type Page, webkit } from 'playwright';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';

/** A fixed day in the demo's November 2026, so the month the demo opens on doesn't follow the calendar. */
const DEMO_NOW = new Date('2026-11-15T12:00:00');

let server: ViteDevServer;
let browser: Browser;
let base = '';

beforeAll(async () => {
  server = await createServer({ configFile: 'vite.config.ts', server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  await server.listen();
  const address = server.httpServer?.address() as { port: number } | undefined;
  base = `http://127.0.0.1:${address?.port}`;
  const engine = process.env.E2E_BROWSER === 'chromium' ? chromium : webkit;
  // Playwright starts Chromium with --hide-scrollbars, which leaves the very thing checked here out of its screenshots.
  browser = await engine.launch({ ...(process.env.E2E_EXECUTABLE ? { executablePath: process.env.E2E_EXECUTABLE } : {}), ignoreDefaultArgs: ['--hide-scrollbars'] });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

async function open(width: number, height: number, dir: 'ltr' | 'rtl' = 'ltr'): Promise<{ page: Page; errors: string[] }> {
  const errors: string[] = [];
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
  // Not an error: the browser says so when a size it reports changes another, and reports the rest a frame later.
  page.on('pageerror', (e) => /ResizeObserver loop completed/.test(String(e)) || errors.push(String(e)));
  // The demo opens on today's month; these checks are written against November 2026.
  await page.clock.setFixedTime(DEMO_NOW);
  await page.goto(`${base}/budget?demo`);
  await page.getByRole('button', { name: /Available to Budget, November/ }).waitFor({ timeout: 30_000 });
  if (dir === 'rtl')
    await page.evaluate(() => {
      document.documentElement.dir = 'rtl';
    });
  return { page, errors };
}

/** The page's scroll area, its scrollbar's width, and where the column names end, in the window. */
const layout = (page: Page) =>
  page.evaluate(async () => {
    // Painted first: WebKit can screenshot a frame before a scroll's.
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const scroller = document.querySelector('.dd-budget-page') as HTMLElement;
    const box = scroller.getBoundingClientRect();
    const bar = scroller.offsetWidth - scroller.clientWidth;
    return {
      // The scrollbar is on one side or the other (right to left, WebKit and Chromium put it at the left).
      sides: [box.left, box.right - bar],
      bar,
      top: box.top,
      bottom: box.bottom - (scroller.offsetHeight - scroller.clientHeight),
      totals: (document.querySelector('.dd-head-names') as HTMLElement).getBoundingClientRect().bottom,
      card: (document.querySelector('.dd-month-card') as HTMLElement).getBoundingClientRect().top,
      scrolls: scroller.scrollHeight > scroller.clientHeight,
      rtl: getComputedStyle(scroller).direction === 'rtl',
    };
  });

/** The scrollbar's strip, line by line: whether its thumb (anything but the page's colour) is drawn there. */
async function barLines(page: Page, l: Awaited<ReturnType<typeof layout>>): Promise<boolean[]> {
  // The scrollbar's side is the direction's end: right to left, WebKit and Chromium put it at the left. Guessing it from
  // what is drawn beside the rows picked the names column's own edge once its rows were drawn to it. The other side isn't
  // drawn: with the frame scrolled across, it is out of the window, where no screenshot can be taken.
  return drawnLines(page, l.sides[l.rtl ? 0 : 1], l.bar, l.top, l.bottom);
}

/** For each line of the scrollbar's strip, whether anything but the page's own colour is drawn there. */
async function drawnLines(page: Page, x: number, bar: number, top: number, bottom: number): Promise<boolean[]> {
  const png = await page.screenshot({ clip: { x, y: top, width: bar, height: bottom - top } });
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const at = (px: number, py: number) => [...data.subarray((py * info.width + px) * info.channels, (py * info.width + px) * info.channels + 3)];
  // The strip's edge columns are left out: its inline-start edge is the 1px line the track and, above it, the header's
  // plug carry from top to bottom (budget.css .dd-scroll-plug), the table's last line, not the scrollbar.
  const ground = at(1, 0);
  const lines: boolean[] = [];
  for (let y = 0; y < info.height; y++) {
    let drawn = false;
    for (let px = 1; px < info.width - 1; px++) if (at(px, y).some((c, i) => Math.abs(c - ground[i]) > 6)) drawn = true;
    lines.push(drawn);
  }
  return lines;
}

async function expectBarBesideRowsOnly(page: Page) {
  const l = await layout(page);
  expect(l.scrolls).toBe(true);
  expect(l.bar).toBeGreaterThan(0);
  const lines = await barLines(page, l);
  const pinned = Math.round(l.totals - l.top);
  // Nothing beside the header: the strip, the cards and the column names.
  expect(lines.slice(0, pinned - 1).some(Boolean)).toBe(false);
  // At the top of the rows, the thumb starts just under the column names.
  expect(lines.slice(pinned, pinned + 12).some(Boolean)).toBe(true);
}

it('the scrollbar starts under the column names and nothing of it shows beside the header', async () => {
  const { page, errors } = await open(1440, 700);
  await expectBarBesideRowsOnly(page);
  expect(errors).toEqual([]);
  await page.context().close();
}, 60_000);

it('as the rows scroll, the header stays where it is and the scrollbar still clears it', async () => {
  const { page, errors } = await open(1440, 700);
  const before = await layout(page);
  await page.evaluate(() => {
    const s = document.querySelector('.dd-budget-page') as HTMLElement;
    s.scrollTop = s.scrollHeight;
  });
  const after = await layout(page);
  expect(after.card).toBe(before.card);
  expect(after.totals).toBe(before.totals);
  const lines = await barLines(page, after);
  expect(lines.slice(0, Math.round(after.totals - after.top) - 1).some(Boolean)).toBe(false);
  // At the end of the rows, the thumb has reached the foot.
  expect(lines.slice(-12).some(Boolean)).toBe(true);
  expect(errors).toEqual([]);
  await page.context().close();
}, 60_000);

it('on a short window (200% zoom), the scrollbar starts under the column names once the strip and the card have scrolled away', async () => {
  const { page, errors } = await open(756, 386);
  // A window this narrow offers the phone view in a bar over the page; turn it down, as a person reading on would.
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.evaluate(() => {
    const s = document.querySelector('.dd-budget-page') as HTMLElement;
    s.scrollTop = s.scrollHeight;
    // Narrower than the budget's least width, the frame right of the sidebar scrolls sideways: bring
    // the page's far edge, and its scrollbar, into the window.
    for (let e = s.parentElement; e; e = e.parentElement) if (e.scrollWidth > e.clientWidth) e.scrollLeft = e.scrollWidth;
  });
  const l = await layout(page);
  const lines = await barLines(page, l);
  expect(lines.slice(0, Math.round(l.totals - l.top) - 1).some(Boolean)).toBe(false);
  expect(lines.slice(-12).some(Boolean)).toBe(true);
  expect(errors).toEqual([]);
  await page.context().close();
}, 60_000);

it('right to left, wherever the browser puts the scrollbar, it clears the header the same way', async () => {
  const { page, errors } = await open(1440, 700, 'rtl');
  await expectBarBesideRowsOnly(page);
  expect(errors).toEqual([]);
  await page.context().close();
}, 60_000);
