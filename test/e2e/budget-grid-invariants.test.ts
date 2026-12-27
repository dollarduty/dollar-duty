// The budget grid's typing, held to what new YNAB does (audit 2026-11-29). Each test names the YNAB behaviour it pins.
// Written fail-first: the first five fail on the build audited, and pass once their fix lands. The last is a guard that
// already passes and must keep passing. WebKit by default; E2E_BROWSER=chromium for Chromium. Same demo budget and
// setup as desktop.test.ts.
import { createServer, type ViteDevServer } from 'vite';
import { type Browser, chromium, type Page, webkit } from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';

/** A fixed day in the demo's November 2026, so the month the demo opens on doesn't follow the calendar. */
const DEMO_NOW = new Date('2026-11-15T12:00:00');

let server: ViteDevServer;
let browser: Browser;
let base = '';
let page: Page;
const errors: string[] = [];

beforeAll(async () => {
  server = await createServer({
    configFile: 'vite.config.ts',
    server: { port: 0, host: '127.0.0.1' },
    logLevel: 'error',
  });
  await server.listen();
  const address = server.httpServer?.address() as { port: number } | undefined;
  base = `http://127.0.0.1:${address?.port}`;
  const engine = process.env.E2E_BROWSER === 'chromium' ? chromium : webkit;
  browser = await engine.launch(process.env.E2E_EXECUTABLE ? { executablePath: process.env.E2E_EXECUTABLE } : {});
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
  errors.length = 0;
  page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  // The browser's word for a size settled a frame later: no page's fault.
  page.on('pageerror', (e) => /ResizeObserver loop/.test(String(e)) || errors.push(String(e)));
  // The demo opens on today's month; these checks are written against November 2026.
  await page.clock.setFixedTime(DEMO_NOW);
  await page.goto(`${base}/budget?demo`);
  await page.getByRole('button', { name: /Available to Budget, November/ }).waitFor({ timeout: 30_000 });
});

/** Whole cents from a figure as the screen draws it ("−$1,234.56", "$0.00"). */
const cents = (s: string) => {
  const t = s.replace(/−/g, '-').replace(/[^\d.-]/g, '');
  return t === '' || t === '-' ? 0 : Math.round(Number.parseFloat(t) * 100);
};
/** Ready to Assign, signed: the button is named "Overbudgeted" once the month gives out more than it had. */
const toBudget = async () =>
  cents(
    await page
      .getByRole('button', { name: /(Available to Budget|Overbudgeted), November/ })
      .locator('[data-atb-amount]')
      .innerText(),
  );
const row = (name: string) => page.locator('[data-budget-row]', { hasText: name }).first();
const cell = (name: string) => row(name).locator('[data-budget-cell]').first();
const assigned = async (name: string) => cents(await cell(name).innerText());
/** The category rows' names in order, so tests use whatever the demo holds rather than hard-coding it. */
const names = () =>
  page
    .locator('tr[data-category-row]')
    .evaluateAll((rows) =>
      rows.map((r) => r.querySelector('.dd-name-line [title]')?.getAttribute('title') ?? '').filter(Boolean),
    );
const field = () => page.locator('.dd-budget-field input');
const focusedLabel = () =>
  page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName ?? '');

it('P0: the first digit typed on a focused Assigned figure is kept (typing "57" assigns 57, not 7)', async () => {
  const [, name] = await names();
  await cell(name).focus();
  await page.keyboard.type('57');
  await expect.poll(async () => field().inputValue()).toBe('57');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
}, 60_000);

it('P0: a leading + adds to what is assigned and a leading minus sets a negative figure, as YNAB does (40, "+10" → 50; "-25" → −25)', async () => {
  const [, name] = await names();
  const before = await assigned(name);
  const atb = await toBudget();
  await cell(name).click();
  await page.keyboard.type('+10');
  await page.keyboard.press('Escape'); // cancel first: Escape must leave the figure as it was
  expect(await assigned(name)).toBe(before);
  await cell(name).click();
  await page.keyboard.type('+10');
  await page.keyboard.press('Enter');
  await expect.poll(() => assigned(name)).toBe(before + 1000);
  expect(await toBudget()).toBe(atb - 1000);
  await cell(name).click();
  await page.keyboard.type('-25');
  await page.keyboard.press('Enter');
  await expect.poll(() => assigned(name)).toBe(-2500);
  expect(await toBudget()).toBe(atb + before + 2500);
  expect(errors).toEqual([]);
}, 60_000);

it('P0: the field multiplies and divides before it adds, as YNAB does ("10+5*2" is 20, not 30)', async () => {
  const [, name] = await names();
  await cell(name).click();
  await page.keyboard.type('10+5*2');
  await page.keyboard.press('Enter');
  await expect.poll(() => assigned(name)).toBe(2000);
  expect(errors).toEqual([]);
}, 60_000);

it('P0: an amount past what the budget can hold exactly is refused, never rounded into a different number', async () => {
  const [, name] = await names();
  const before = await assigned(name);
  const atb = await toBudget();
  await cell(name).click();
  await page.keyboard.type('12345678901234567.89');
  await page.keyboard.press('Enter');
  // Refused: the field stays open and says so; nothing reaches the budget.
  await expect.poll(async () => field().getAttribute('aria-invalid')).toBe('true');
  await page.keyboard.press('Escape');
  expect(await assigned(name)).toBe(before);
  expect(await toBudget()).toBe(atb);
  // The largest figure YNAB takes still goes in, to the cent, and Ready to Assign moves by exactly that much.
  await cell(name).click();
  await page.keyboard.type('999999999.99');
  await page.keyboard.press('Enter');
  await expect.poll(() => assigned(name)).toBe(99_999_999_999);
  expect(await toBudget()).toBe(atb - (99_999_999_999 - before));
  expect(errors).toEqual([]);
}, 60_000);

it('P1: ← and → on a focused figure neither change the month nor lose the focus', async () => {
  const [, name] = await names();
  const month = () =>
    page
      .getByRole('button', { name: /(Available to Budget|Overbudgeted), / })
      .first()
      .getAttribute('aria-label');
  const before = await month();
  await cell(name).focus();
  const label = await focusedLabel();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  expect(await month()).toBe(before);
  expect(await focusedLabel()).toBe(label);
  expect(errors).toEqual([]);
}, 60_000);

it('P1: clicking away from a field with a sum it can’t read leaves no field open behind, and changes nothing', async () => {
  const [, first, second] = await names();
  const before = await assigned(first);
  await cell(first).click();
  await page.keyboard.type('abc');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await cell(second).click();
  // One field at most, and it is the one just opened.
  await expect.poll(() => field().count()).toBe(1);
  expect(await field().getAttribute('aria-label')).toMatch(
    new RegExp(`^${second.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')},`),
  );
  await page.keyboard.press('Escape');
  expect(await assigned(first)).toBe(before);
  expect(errors).toEqual([]);
}, 60_000);

it('guard: five figures typed down the column with Tab land where typed; group totals and Ready to Assign reconcile', async () => {
  const all = await names();
  const five = all.slice(1, 6);
  const before = await Promise.all(five.map(assigned));
  const atb = await toBudget();
  await cell(five[0]).click();
  for (const v of ['11', '22', '33', '44', '55']) {
    await page.keyboard.type(v);
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Escape');
  await expect.poll(() => Promise.all(five.map(assigned))).toEqual([1100, 2200, 3300, 4400, 5500]);
  const moved = [1100, 2200, 3300, 4400, 5500].reduce((s, v, i) => s + v - before[i], 0);
  expect(await toBudget()).toBe(atb - moved);
  // Every group's three figures are the sums of its categories'.
  const mismatches = await page.locator('table.dd-budget').evaluate((table) => {
    const c = (s: string) => {
      const t = s.replace(/−/g, '-').replace(/[^\d.-]/g, '');
      return t === '' || t === '-' ? 0 : Math.round(Number.parseFloat(t) * 100);
    };
    const out: string[] = [];
    let group: { name: string; shown: number[]; sum: number[] } | null = null;
    const close = () => {
      if (group?.shown.some((v, i) => v !== group?.sum[i])) out.push(`${group.name}: ${group.shown} ≠ ${group.sum}`);
    };
    for (const tr of table.querySelectorAll('tbody tr')) {
      const figures = [...(tr as HTMLTableRowElement).cells].slice(1).map((td) => c((td as HTMLElement).innerText));
      if (tr.matches('.dd-group')) {
        close();
        group = { name: (tr as HTMLElement).innerText.split('\n')[0], shown: figures, sum: [0, 0, 0] };
      } else if (tr.matches('[data-category-row]') && group)
        figures.forEach((v, i) => {
          if (group) group.sum[i] += v;
        });
    }
    close();
    return out;
  });
  expect(mismatches).toEqual([]);
  expect(errors).toEqual([]);
}, 60_000);
