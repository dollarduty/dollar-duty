// The desktop view (/budget, /accounts, …) in a browser, on the demo budget: the main things a person does there, each checked by
// the numbers the screens then show. WebKit by default, as the other browser checks; E2E_BROWSER=chromium runs them in
// Chromium. On the app's one dev server (vite.config.ts), which serves the desktop at its own paths.
import { createServer, type ViteDevServer } from 'vite';
import { type Browser, chromium, type Page, webkit } from 'playwright';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';

/** A fixed day in the demo's November 2026, so the month the demo opens on doesn't follow the calendar. */
const DEMO_NOW = new Date('2026-11-15T12:00:00');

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

// Each test opens a page of its own; left open, they fill the memory of a small machine.
afterEach(async () => {
  for (const context of browser?.contexts() ?? []) await context.close();
});

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

const errors: string[] = [];
beforeEach(async () => {
  errors.length = 0;
  page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  // WebKit reports a ResizeObserver that settles over two frames as an error; it is harmless and no page's fault.
  page.on('pageerror', (e) => !/ResizeObserver loop/.test(String(e)) && errors.push(String(e)));
  // The demo opens on today's month; these checks are written against November 2026.
  await page.clock.setFixedTime(DEMO_NOW);
  await page.goto(`${base}/budget?demo`);
  await page.getByRole('button', { name: /Available to Budget, November/ }).waitFor({ timeout: 30_000 });
});

/** Another page in place, as a link does: the path changes with the demo's query kept, and the page hears it. */
const go = (path: string) =>
  page.evaluate((to) => {
    history.pushState(null, '', `${to}${location.search}`);
    dispatchEvent(new PopStateEvent('popstate'));
  }, path);

const sidebar = async (name: string) => (await page.locator('a[href^="/accounts"]', { hasText: name }).first().innerText()).replace(/\s+/g, ' ');
const available = () => page.getByRole('button', { name: /Available to Budget, November/ }).locator('[data-atb-amount]').innerText();
const groceries = () => page.locator('[data-budget-row]', { hasText: 'Groceries' }).first();

it('a budgeted cell typed in moves Available to Budget by the same amount, and Cmd-Z takes it back', async () => {
  expect(await available()).toBe('$1,151.40');
  await groceries().locator('[data-budget-cell]').first().click();
  await page.keyboard.type('400');
  await page.keyboard.press('Enter');
  await expect.poll(available).toBe('$1,101.40');
  // Undo over the categories is named for the change, with its key.
  await expect.poll(() => page.getByRole('button', { name: /^Undo .+/ }).isDisabled()).toBe(false);
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Meta+z');
  await expect.poll(available).toBe('$1,151.40');
  expect(errors).toEqual([]);
}, 60_000);

const toBudget = () => page.getByRole('button', { name: /(Available to Budget|Overbudgeted), / });
const foldSidebar = (name: 'Collapse sidebar' | 'Expand sidebar') => page.getByRole('button', { name, exact: true }).click();
// The title bar's months button steps 1 → 2 → 3 → 1; pressed until it says the choice.
const showUpTo = async (n: number) => {
  const button = page.getByRole('button', { name: /^Months shown: / });
  for (let i = 0; i < 3 && (await button.getAttribute('aria-label')) !== `Months shown: ${n}`; i++) await button.click();
};

it('shows the months chosen whatever the width, and keeps the choice', async () => {
  // One until more are chosen; the choice holds on a narrow window, which scrolls sideways (budget-grid.ts shownMonths).
  await page.setViewportSize({ width: 1600, height: 900 });
  await expect.poll(() => toBudget().count()).toBe(1);
  expect(await groceries().locator('.dd-avail').innerText()).toBe('$239.35');
  await showUpTo(3);
  await expect.poll(() => toBudget().count()).toBe(3);
  await page.setViewportSize({ width: 1100, height: 900 });
  await expect.poll(() => toBudget().count()).toBe(3);
  await page.setViewportSize({ width: 1600, height: 900 });
  await showUpTo(2);
  await expect.poll(() => toBudget().count()).toBe(2);
  await page.reload();
  await page.getByRole('button', { name: /Available to Budget, November/ }).waitFor({ timeout: 30_000 });
  expect(await toBudget().count()).toBe(2);
  expect(errors).toEqual([]);
}, 60_000);

it("a month's figure opens the sums it is made of, and Escape puts them away", async () => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await showUpTo(3);
  await expect.poll(() => toBudget().count()).toBe(3);
  const figure = page.getByRole('button', { name: /Available to Budget, November 2026/ });
  expect(await figure.getAttribute('aria-expanded')).toBe('false');
  await figure.click();
  await expect.poll(() => figure.getAttribute('aria-expanded')).toBe('true');
  const sums = page.getByRole('region', { name: 'Available to Budget, November 2026' });
  await sums.getByText('Income for Nov').waitFor();
  await page.keyboard.press('Escape');
  await expect.poll(() => figure.getAttribute('aria-expanded')).toBe('false');
  expect(errors).toEqual([]);
}, 60_000);

it('progress bars, one choice with the phone, show what a category has spent of what it had', async () => {
  // One month, so the caption is Groceries' November (with more, the bars follow the chosen month).
  await showUpTo(1);
  // On by default now, as the phone's are; Progress Bars turns them off and on again.
  await expect.poll(() => groceries().locator('.dd-bar[role=img]').count()).toBe(1);
  // The rows' switch at the end of the names' head: Rows gives plain rows, Progress bars brings them back.
  const rows = page.getByRole('group', { name: 'Rows' });
  await rows.getByRole('button', { name: 'Rows', exact: true }).click();
  await expect.poll(() => groceries().locator('.dd-bar').count()).toBe(0);
  await rows.getByRole('button', { name: 'Progress bars' }).click();
  await expect.poll(() => groceries().locator('.dd-bar[role=img]').count()).toBe(1);
  expect(await groceries().locator('.dd-bar-caption').innerText()).toBe('Spent $148.25 of $387.60');
  // Kept in the settings the phone's Budget tab reads (the demo's are in memory): the page drawn again still has them.
  await page.locator('a', { hasText: 'Checking' }).first().click();
  await page.locator('a', { hasText: 'Budget' }).first().click();
  await expect.poll(() => groceries().locator('.dd-bar[role=img]').count()).toBe(1);
  expect(errors).toEqual([]);
}, 60_000);

it('a transaction added in the register changes its account and the category’s activity', async () => {
  await page.locator('a', { hasText: 'Checking' }).first().click();
  expect(await sidebar('Checking')).toBe('Checking $2,167.67');
  await page.getByRole('button', { name: 'Add Transaction' }).click();
  // Tab goes across in the order the columns are drawn: Date, Payee, Category, Memo, Outflow.
  await page.keyboard.press('Tab');
  await page.keyboard.type('Corner Shop');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Groceries');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.type('12.34');
  await page.keyboard.press('Enter');
  await expect.poll(() => sidebar('Checking')).toBe('Checking $2,155.33');
  await page.locator('a', { hasText: 'Budget' }).first().click();
    // The row's figures, past the bar's caption under the name.
  await expect.poll(async () => (await groceries().innerText()).split('\n').map((t) => t.trim()).filter((t) => t && !/^(Spent|Overspent|Funded|Needs) /.test(t)).slice(0, 4).join(' ')).toBe('🛒 Groceries $350.00 −$160.59 $227.01');
  expect(errors).toEqual([]);
}, 60_000);

/** One of the register header's figures, by its caption. */
const figure = (caption: string) => page.locator('.dd-balances .fig').filter({ has: page.locator('.cap').getByText(caption, { exact: true }) }).locator('strong').innerText();
const money = (text: string) => Math.round(Number(text.replace(/[^0-9.-]/g, '')) * 100);

it('a register opens on Cleared + Uncleared = Working, the sidebar’s balance, over YNAB’s columns', async () => {
  await page.locator('a', { hasText: 'Checking' }).first().click();
  expect(await figure('Working Balance')).toBe('$2,167.67');
  expect(money(await figure('Cleared')) + money(await figure('Uncleared'))).toBe(216767);
  expect((await page.locator('thead th').allInnerTexts()).map((t) => t.trim().toUpperCase())).toEqual(['', 'NEEDS REVIEW', 'FLAG', 'DATE', 'PAYEE', 'CATEGORY', 'MEMO', 'OUTFLOW', 'INFLOW', 'C']);
  expect(await page.locator('tbody tr', { hasText: 'Landlord' }).first().locator('td[data-field="category"]').innerText()).toBe('Bills: 🏠 Rent/Mortgage');
  // The C marker clears and unclears, moving the amount between the two and leaving Working as it was.
  const before = money(await figure('Cleared'));
  const row = page.locator('tbody tr:has(button.dd-cleared)').first();
  const marker = row.getByRole('button', { name: 'Cleared' });
  const was = (await marker.getAttribute('aria-pressed')) === 'true';
  const [out, inflow] = [await row.locator('td[data-field="outflow"]').innerText(), await row.locator('td[data-field="inflow"]').innerText()];
  const amount = out.trim() ? -money(out) : money(inflow);
  await marker.click();
  await expect.poll(async () => money(await figure('Cleared'))).toBe(was ? before - amount : before + amount);
  expect(await marker.getAttribute('aria-pressed')).toBe(String(!was));
  expect(await figure('Working Balance')).toBe('$2,167.67');
  await page.locator('a', { hasText: 'All accounts' }).first().click();
  // All accounts is a page with no balance of its own in the sidebar (2026-11-28): it is the sum of the accounts' rows.
  const rows = await page.locator('.dd-side a[href^="/accounts/"] .money').allInnerTexts();
  const all = rows.reduce((sum, t) => sum + money(t.replace('−', '-')), 0);
  // Polled: the page changes after the click, and reading at once can still find Checking's figure (Chromium does).
  await expect.poll(async () => money(await figure('Working Balance'))).toBe(all);
  // Account comes first after the marks' columns (select, Needs Review, Flag), as new YNAB's All accounts sets it.
  expect((await page.locator('thead th').allInnerTexts())[3].trim().toUpperCase()).toBe('ACCOUNT');
  expect(errors).toEqual([]);
}, 60_000);

// A narrow window drops Memo first, so Payee and Category keep their room and Tab skips it.
for (const width of [768, 1100]) {
  it(`the largest amount desktop takes is shown whole, and a ${width}px window keeps every other column`, async () => {
    await page.setViewportSize({ width, height: 800 });
    await page.locator('a', { hasText: 'All accounts' }).first().click();
    // A narrow window with the sidebar folded, as someone working in one keeps it (it never folds on its own).
    await foldSidebar('Collapse sidebar');
    // Read once the sidebar has stopped sliding.
    await expect.poll(() => page.locator('.dd-titlebar').evaluate((e) => e.getBoundingClientRect().left)).toBe(RAIL);
    const widths = await page.locator('thead th').evaluateAll((ths) => ths.map((th) => [th.textContent?.trim().toUpperCase(), th.clientWidth, th.getBoundingClientRect().right] as const));
    expect(widths.map(([n]) => n)).not.toContain('MEMO');
    // At 768px All accounts' Account column, the Needs Review and Flag columns (2026-12) and the money columns, wide
    // enough for the largest amount, leave Payee and Category about 76px each; a single account's register gives them more.
    for (const [name, w] of widths.filter(([n]) => n === 'CATEGORY' || n === 'PAYEE')) expect(w, name).toBeGreaterThan(72);
    // The money columns are on screen, not past a sideways scroll.
    for (const [name, , right] of widths.filter(([n]) => n === 'OUTFLOW' || n === 'INFLOW')) expect(right, name).toBeLessThanOrEqual(width);
    await page.getByRole('button', { name: 'Add Transaction' }).click();
    await page.keyboard.press('Tab');
    await page.keyboard.type('Big Spender');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Groceries');
    await page.keyboard.press('Tab');
  await page.keyboard.type('9999999999.99');
  await page.keyboard.press('Enter');
  const cell = page.locator('tbody tr:not([data-new-row])', { hasText: 'Big Spender' }).first().locator('td[data-field="outflow"]');
    await expect.poll(() => cell.innerText()).toBe('$9,999,999,999.99');
    expect(await cell.evaluate((td) => td.scrollWidth <= td.clientWidth)).toBe(true);
    await foldSidebar('Expand sidebar');
    expect(errors).toEqual([]);
  }, 60_000);
}

it('a window a pixel wider than narrow keeps Memo, and Tab stops there', async () => {
  await page.setViewportSize({ width: 1101, height: 800 });
  await page.locator('a', { hasText: 'All accounts' }).first().click();
  await expect.poll(() => page.locator('thead th', { hasText: 'Memo' }).count()).toBe(1);
  await page.getByRole('button', { name: 'Add Transaction' }).click();
  await page.keyboard.press('Tab');
  await page.keyboard.type('Big Spender');
  await page.keyboard.press('Tab');
  await page.keyboard.type('Groceries');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Memo');
  expect(errors).toEqual([]);
});

// The sidebar folds only when asked (its button, ⌘\\, or its edge dragged past the fold): a narrower window never
// folds it on its own. Folded it is a rail of the pages' icons beside the page.
const RAIL = 56;
const sideWide = () => page.locator('.dd-side').evaluate((e) => Math.round(e.getBoundingClientRect().width));
const pageAt = () => page.locator('.dd-titlebar').evaluate((e) => Math.round(e.getBoundingClientRect().left));

it('Collapse sidebar leaves a rail of the pages’ icons, which still go to them, and the pointer on it moves nothing', async () => {
  await page.setViewportSize({ width: 900, height: 800 });
  await foldSidebar('Collapse sidebar');
  await expect.poll(sideWide).toBe(RAIL);
  await expect.poll(pageAt).toBe(RAIL);
  const side = page.locator('.dd-side');
  // Its accounts have no icon of their own, so they wait for the open sidebar.
  expect(await side.getByRole('link', { name: /Checking/ }).count()).toBe(0);
  // Every control left on it is whole on it, the account's menu too.
  const boxes = await side.locator('a, button').evaluateAll((els) => els.filter((e) => e.getClientRects().length).map((e) => [e.textContent, e.getBoundingClientRect().left, e.getBoundingClientRect().right] as const));
  expect(boxes.length).toBeGreaterThanOrEqual(7);
  for (const [name, left, right] of boxes) {
    expect(left, name ?? '').toBeGreaterThanOrEqual(0);
    expect(right, name ?? '').toBeLessThanOrEqual(RAIL);
  }
  await page.mouse.move(20, 300);
  await page.waitForTimeout(400);
  expect([await sideWide(), await pageAt()]).toEqual([RAIL, RAIL]);
  await side.getByRole('link', { name: 'All accounts' }).click();
  await page.getByRole('heading', { name: 'All accounts' }).waitFor();
  expect(await sideWide()).toBe(RAIL);
  expect(errors).toEqual([]);
}, 60_000);

it('one button folds the sidebar and opens it again, at one place, and ⌘\\ does the same', async () => {
  const toggle = (name: string) => page.getByRole('button', { name, exact: true });
  const drawn = (name: string) => toggle(name).evaluate((e) => ({ x: e.getBoundingClientRect().x, y: e.getBoundingClientRect().y }));
  const was = await drawn('Collapse sidebar');
  await foldSidebar('Collapse sidebar');
  await expect.poll(pageAt).toBe(RAIL);
  expect(await drawn('Expand sidebar')).toEqual(was);
  expect(await toggle('Expand sidebar').count()).toBe(1);
  expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Expand sidebar');
  await toggle('Expand sidebar').click();
  await expect.poll(pageAt).toBeGreaterThanOrEqual(260);
  expect(await drawn('Collapse sidebar')).toEqual(was);
  await page.keyboard.press('ControlOrMeta+Backslash');
  await expect.poll(pageAt).toBe(RAIL);
  await page.keyboard.press('ControlOrMeta+Backslash');
  await expect.poll(pageAt).toBeGreaterThanOrEqual(260);
  expect(errors).toEqual([]);
}, 60_000);

it('on the rail the button is our icon, and the sidebar’s under the pointer', async () => {
  await foldSidebar('Collapse sidebar');
  await expect.poll(sideWide).toBe(RAIL);
  const button = page.getByRole('button', { name: 'Expand sidebar', exact: true });
  const seen = () => button.evaluate((b) => [b.querySelector('img'), b.querySelector('svg')].map((e) => Number(getComputedStyle(e as Element).opacity)));
  await page.mouse.move(700, 500);
  await page.locator('body').click({ position: { x: 700, y: 20 } });
  await expect.poll(seen).toEqual([1, 0]);
  await button.hover();
  await expect.poll(seen).toEqual([0, 1]);
  // Its own drawing in dark, as everywhere the icon is.
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  expect(await button.locator('img').evaluate((i) => getComputedStyle(i).content)).toMatch(/icon-dark/);
  expect(errors).toEqual([]);
}, 60_000);

it('Search finds a page, an account, a category and a payee by name, and goes there from the keyboard', async () => {
  const mod = (await page.evaluate(() => /Mac/.test(navigator.platform))) ? 'Meta' : 'Control';
  const search = page.getByRole('dialog', { name: 'Search' });
  const top = () => search.getByRole('option', { selected: true }).innerText();
  // What a screen reader is sent to is the option drawn as chosen.
  const told = () => search.getByRole('combobox').evaluate((i) => document.getElementById(i.getAttribute('aria-activedescendant') ?? '')?.getAttribute('aria-selected'));
  await page.keyboard.press(`${mod}+k`);
  await search.waitFor();
  await page.keyboard.type('sched');
  await expect.poll(top).toBe('Schedules');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('all acc');
  await expect.poll(top).toBe('All accounts');
  expect(await search.getByRole('option', { selected: true }).getAttribute('id')).not.toMatch(/\s/);
  expect(await told()).toBe('true');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('sched');
  await expect.poll(top).toBe('Schedules');
  await page.keyboard.press('Enter');
  await search.waitFor({ state: 'detached' });
  await expect.poll(() => new URL(page.url()).pathname).toBe('/schedules');
  // From the sidebar's row, folded too; a category opens its transactions.
  await foldSidebar('Collapse sidebar');
  await page.locator('.dd-side').getByRole('button', { name: /^Search/ }).click();
  await search.waitFor();
  await page.keyboard.type('groceries');
  await expect.poll(top).toMatch(/Groceries · /);
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'All accounts' }).waitFor();
  await expect.poll(() => page.locator('.dd-register tbody tr', { hasText: 'Groceries' }).count()).toBeGreaterThan(0);
  // Nothing like it: it says so, and offers the words as a search of the transactions.
  await page.keyboard.press(`${mod}+k`);
  await search.waitFor();
  await page.keyboard.type('zzqx');
  await expect.poll(() => search.getByRole('option').allInnerTexts()).toEqual(['Search transactions for “zzqx”']);
  await page.keyboard.press('Escape');
  await search.waitFor({ state: 'detached' });
  expect(errors).toEqual([]);
}, 60_000);

it('the open budget’s menu is at the title bar’s start, folded too, and not in the sidebar', async () => {
  const name = page.locator('.dd-budget-name');
  const items = async () => {
    await name.click();
    await page.getByRole('menuitem', { name: 'Switch budget…' }).waitFor();
    return page.getByRole('menuitem').allInnerTexts();
  };
  expect(await name.innerText()).not.toBe('');
  expect(await name.evaluate((e) => Boolean(e.closest('.dd-titlebar-start')))).toBe(true);
  const whole = await items();
  await page.keyboard.press('Escape');
  await page.getByRole('menu').waitFor({ state: 'detached' });
  await foldSidebar('Collapse sidebar');
  await expect.poll(pageAt).toBe(RAIL);
  // Folded, the sidebar's button comes before the name, neither over the other.
  const button = (await page.getByRole('button', { name: 'Expand sidebar', exact: true }).boundingBox())!;
  expect(button.x + button.width).toBeLessThanOrEqual((await name.boundingBox())!.x);
  expect(await items()).toEqual(whole);
  await page.keyboard.press('Escape');
  await page.getByRole('menu').waitFor({ state: 'detached' });
  expect(errors).toEqual([]);
}, 60_000);

it('folded, the keyboard goes through the rail’s icons', async () => {
  await foldSidebar('Collapse sidebar');
  await expect.poll(sideWide).toBe(RAIL);
  // Focused by hand: WebKit's Tab passes links by, as Safari's does until its setting is changed.
  await page.locator('.dd-side').getByRole('link', { name: 'Budget' }).focus();
  const at = () => page.evaluate(() => (document.activeElement?.closest('.dd-side') ? (document.activeElement.textContent ?? '') : null));
  expect(await at()).toBe('Budget');
  await page.keyboard.press('ArrowDown');
  expect(await at()).toBe('Reports');
  await page.keyboard.press('End');
  expect(await at()).toBe('All accounts');
  expect(await sideWide()).toBe(RAIL);
  expect(errors).toEqual([]);
}, 60_000);

it('a memo typed in a wide window shows as a note by the payee in a narrow one', async () => {
  await page.locator('a', { hasText: 'Checking' }).first().click();
  const landlord = () => page.locator('tbody tr', { hasText: 'Landlord' }).first();
  await landlord().locator('td[data-field="memo"]').click();
  await page.keyboard.type('November rent');
  await page.keyboard.press('Enter');
  await expect.poll(() => landlord().locator('td[data-field="memo"]').innerText()).toBe('November rent');
  await page.setViewportSize({ width: 900, height: 800 });
  await landlord().getByRole('img', { name: 'Memo: November rent' }).waitFor();
  expect(errors).toEqual([]);
});

it('a transaction split in two keeps its account’s balance, and a category picked makes it plain again', async () => {
  await page.locator('a', { hasText: 'Checking' }).first().click();
  const rent = page.locator('tbody tr', { hasText: 'Landlord' }).first();
  // A cold first load opens editors slowly, so each typed run waits for its field to have focus first.
  const typing = () => expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('INPUT');
  await rent.locator('td[data-field="category"]').click();
  await typing();
  await page.keyboard.type('split');
  await page.keyboard.press('Enter');
  await page.locator('tr.line').first().waitFor();
  await typing();
  await page.keyboard.type('1000');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  // The last line's amount, leaving some to assign, adds the next line itself, as YNAB 4's does (register.ts lineEdit).
  await page.locator('tr.line').nth(1).locator('td[data-field="category"]').click();
  await typing();
  await page.keyboard.type('Groceries');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Distribute' }).click();
  await expect.poll(() => page.locator('tr.line').count()).toBe(2);
  await expect.poll(() => page.locator('[data-split-error]').count()).toBe(0);
  expect(await sidebar('Checking')).toBe('Checking $2,167.67');
  await rent.locator('td[data-field="category"]').click();
  await page.keyboard.type('Rent');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.locator('tr.line').count()).toBe(0);
  expect(await sidebar('Checking')).toBe('Checking $2,167.67');
  expect(errors).toEqual([]);
}, 60_000);

it('reconciling to a matching statement locks the cleared transactions', async () => {
  await page.locator('a', { hasText: 'Checking' }).first().click();
  expect(await page.locator('tbody [aria-label="Reconciled"]').count()).toBe(0);
  await page.getByRole('button', { name: 'Reconcile', exact: true }).click();
  // New YNAB's first question: Yes, the cleared balance is the bank's, reconciles there and then.
  await page.locator('[role=dialog] button', { hasText: 'Yes' }).click();
  await expect.poll(() => page.locator('tbody [aria-label="Reconciled"]').count()).toBeGreaterThan(0);
  expect(await sidebar('Checking')).toBe('Checking $2,167.67');
  expect(errors).toEqual([]);
}, 60_000);

it('the sidebar gives every balance its symbol, a negative one in red, and marks the page you are on', async () => {
  // All accounts is a page, as new YNAB's is: no balance of its own (the groups carry the totals).
  expect(await sidebar('All accounts')).toBe('All accounts');
  expect(await sidebar('Visa')).toBe('Visa −$648.15');
  const red = await page.evaluate(() => {
    const probe = document.createElement('span');
    // An overdrawn account's pill: YNAB's red figures on white (pale on red in dark). A loan below zero is not red (only money missing is).
    probe.style.color = 'var(--d-side-neg-pill-fg)';
    document.querySelector('nav[aria-label="Sidebar"]')?.append(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    return c;
  });
  const color = (name: string) => page.locator('a[href^="/accounts"]', { hasText: name }).first().locator('.money').evaluate((e) => getComputedStyle(e).color);
  expect(await color('Visa')).toBe(red);
  expect(await color('Checking')).not.toBe(red);
  const nav = page.getByRole('navigation', { name: 'Sidebar' });
  expect(await nav.getByRole('link', { name: 'Budget' }).getAttribute('aria-current')).toBe('page');
  await nav.getByRole('link', { name: /^Checking/ }).click();
  await expect.poll(() => nav.getByRole('link', { name: /^Checking/ }).getAttribute('aria-current')).toBe('page');
  expect(await nav.getByRole('link', { name: 'Budget' }).getAttribute('aria-current')).toBe(null);
  expect(errors).toEqual([]);
}, 60_000);

it('every page opens', async () => {
  for (const [hash, text] of [['/schedules', 'Add new schedule'], ['/payees', 'Show hidden payees'], ['/reports', 'Spending Trends'], ['/settings', 'Earlier versions']]) {
    await go(hash);
    await page.getByText(text).first().waitFor({ timeout: 15_000 });
  }
  expect(errors).toEqual([]);
}, 60_000);

it('Settings: every setting is in a section, whole, on a window too short for them all', async () => {
  await page.setViewportSize({ width: 1440, height: 500 });
  await go('/settings');
  const sections = page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button');
  await sections.first().waitFor({ timeout: 15_000 });
  const cards = page.locator('[data-settings-card]');
  const seen = new Set<string | null>();
  for (const section of await sections.all()) {
    await section.click();
    const shown = cards.filter({ visible: true });
    expect(await shown.count()).toBeGreaterThan(0);
    for (const card of await shown.all()) seen.add(await card.getAttribute('data-settings-card'));
    // A card squeezed by the scrolling column draws its controls over the next card.
    expect(await shown.evaluateAll((all) => all.filter((c) => c.scrollHeight > c.clientHeight + 1).map((c) => c.firstElementChild?.textContent))).toEqual([]);
  }
  expect(seen.size).toBe(await cards.count());
  expect(errors).toEqual([]);
}, 60_000);

it('every date in the register is shown whole while a transaction is added, in Chromium too', async () => {
  // Chromium draws digits wider than WebKit: a column that fits in one can cut "10/06/2026" short in the other.
  const other = await chromium.launch();
  try {
    const p = await (await other.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await p.goto(`${base}/accounts?demo`);
    const dates = p.locator('table.dd-register td[data-field="date"]');
    await dates.first().waitFor({ timeout: 30_000 });
    // A new transaction's row open above them, as when one is being added.
    await p.getByRole('button', { name: 'Add Transaction' }).click();
    const clipped = await dates.evaluateAll((all) => all.filter((td) => td.scrollWidth > td.clientWidth).map((td) => td.textContent));
    expect(clipped).toEqual([]);
    // Not only the demo's dates: the widest a date can be ("00/00/0000", every digit its widest) fits the column too.
    const room = await dates.first().evaluate((td) => {
      const probe = document.createElement('span');
      probe.textContent = '00/00/0000';
      td.append(probe);
      const need = probe.getBoundingClientRect().width;
      probe.remove();
      const style = getComputedStyle(td);
      return td.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight) - need;
    });
    expect(room).toBeGreaterThan(0);
  } finally {
    await other.close();
  }
}, 60_000);

it('a dialog is a rounded card over a dimmed page', async () => {
  await go('/schedules');
  // The toolbar's, first; an empty list offers one more under its words.
  await page.getByRole('button', { name: /Add new schedule/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New schedule' });
  await dialog.waitFor({ timeout: 15_000 });
  const look = await dialog.evaluate((d) => {
    // The dialog is the card; the modal holds it, and the overlay the modal.
    const overlay = d.parentElement?.parentElement;
    return { radius: getComputedStyle(d).borderRadius, dim: overlay ? getComputedStyle(overlay).backgroundColor : '' };
  });
  expect(look.radius).toBe('14px');
  expect(look.dim).not.toBe('rgba(0, 0, 0, 0.25)');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
}, 60_000);

it("Schedules' main action sits above its table, as the register's does", async () => {
  await go('/schedules');
  const add = page.getByRole('button', { name: /Add new schedule/ }).first();
  await add.waitFor({ timeout: 15_000 });
  const button = await add.boundingBox();
  const table = await page.locator('table').first().boundingBox();
  expect(button && table && button.y + button.height <= table.y).toBe(true);
  expect(errors).toEqual([]);
}, 60_000);

it('the months sit side by side as one card, each ended by the card’s solid line, in dark too', async () => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await showUpTo(3);
  await expect.poll(() => toBudget().count()).toBe(3);
  const look = await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
    const colour = (v: string) => {
      const probe = document.createElement('span');
      probe.style.color = `var(${v})`;
      document.body.append(probe);
      const c = getComputedStyle(probe).color;
      probe.remove();
      return c;
    };
    const row = document.querySelector('[data-budget-row]') as HTMLTableRowElement;
    // The names, then three figures a month: the first month ends at cell 3, the second starts at cell 4.
    const end = getComputedStyle(row.cells[3]);
    const start = getComputedStyle(row.cells[4]);
    return { line: colour('--d-card-line'), card: colour('--d-card'), endWidth: end.borderRightWidth, end: end.borderRightColor, gap: start.borderLeftWidth, fill: start.backgroundColor };
  });
  expect(look.gap).toBe('0px');
  expect(look.endWidth).toBe('1px');
  expect(look.end).toBe(look.line);
  expect(look.fill).toBe(look.card);
  expect(errors).toEqual([]);
}, 60_000);

it('on a wide window every category in All accounts is shown whole', async () => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await go('/accounts');
  const cells = page.locator('table.dd-register td[data-field="category"]');
  await cells.first().waitFor({ timeout: 15_000 });
  const clipped = await cells.evaluateAll((all) => all.filter((td) => td.scrollWidth > td.clientWidth).map((td) => td.textContent));
  expect(clipped).toEqual([]);
  expect(errors).toEqual([]);
}, 60_000);

// The desktop as an installed app.
it('in a browser tab the title bar is the page’s own: no drag strip; the frame’s words don’t select, figures do, and what can be pressed shows the hand', async () => {
  expect(await page.evaluate(() => 'overlay' in document.documentElement.dataset)).toBe(false);
  expect(await page.locator('.dd-titlebar').evaluate((t) => t.getBoundingClientRect().height)).toBe(37);
  // A tab has the browser's own Back and Forward; the title bar draws them only in the installed window (installed.ts).
  expect(await page.locator('.dd-titlebar').getByRole('button', { name: 'Back', exact: true }).count()).toBe(0);
  const select = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).webkitUserSelect || getComputedStyle(e).userSelect);
  expect(await select('.dd-side')).toBe('none');
  expect(await select('.dd-titlebar')).toBe('none');
  expect(await select('.dd-side .money')).toBe('none');
  expect(await select('[data-atb-amount]')).not.toBe('none');
  const cursor = (sel: string) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).cursor);
  // Everything pressable shows the hand, as YNAB's does (chrome.css, 2026-12-04); the title bar's buttons keep the arrow.
  expect(await cursor('.dd-nav a')).toBe('pointer');
  expect(await cursor('.dd-titlebar button')).toBe('pointer');
  expect(await page.locator('.dd-nav a').first().evaluate((a) => getComputedStyle(a).textDecorationLine)).toBe('none');
  await page.locator('.dd-nav a').first().hover();
  expect(await page.locator('.dd-nav a').first().evaluate((a) => getComputedStyle(a).textDecorationLine)).toBe('none');
  expect(errors).toEqual([]);
}, 60_000);

/** A window with its title bar overlaid, as Chrome gives an installed app: the controls' area, in CSS pixels. */
async function overlaid(area: { x: number; width: number; height: number }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript((a) => {
    const wco = Object.assign(new EventTarget(), { visible: true, getTitlebarAreaRect: () => ({ ...a, y: 0 }) });
    Object.defineProperty(navigator, 'windowControlsOverlay', { value: wco });
  }, area);
  const p = await context.newPage();
  p.on('pageerror', (e) => errors.push(String(e)));
  // The demo opens on today's month; these checks are written against November 2026.
  await p.clock.setFixedTime(DEMO_NOW);
  await p.goto(`${base}/budget?demo`);
  await p.getByRole('button', { name: /Available to Budget, November/ }).waitFor({ timeout: 30_000 });
  return p;
}
const box = (p: Page, sel: string) => p.locator(sel).first().evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);
const region = (p: Page, sel: string) => p.locator(sel).first().evaluate((e) => getComputedStyle(e).getPropertyValue('-webkit-app-region'));

it('in a Mac window with the title bar overlaid, the empty title bar drags the window, and Back starts after its controls', async () => {
  const p = await overlaid({ x: 78, width: 1362, height: 33 });
  expect(await p.evaluate(() => 'overlay' in document.documentElement.dataset)).toBe(true);
  // The title bar runs the window's width: Back sits beside the traffic lights, not under them, and the sidebar below.
  expect((await box(p, '.dd-titlebar')).height).toBeGreaterThanOrEqual(33);
  expect((await p.locator('.dd-titlebar').getByRole('button', { name: 'Back', exact: true }).evaluate((b) => b.getBoundingClientRect().left))).toBeGreaterThanOrEqual(78);
  expect((await box(p, '.dd-side')).top).toBeGreaterThanOrEqual(33);
  if (process.env.E2E_BROWSER === 'chromium') {
    expect(await region(p, '.dd-titlebar')).toBe('drag');
    for (const name of ['Back', 'Undo', 'Redo']) expect(await p.locator('.dd-titlebar').getByRole('button', { name, exact: true }).evaluate((b) => getComputedStyle(b).getPropertyValue('-webkit-app-region'))).toBe('no-drag');
  }
  await p.context().close();
  expect(errors).toEqual([]);
}, 60_000);

it('in a narrow Mac window with the title bar overlaid, the title bar and its Expand sidebar button clear the traffic lights', async () => {
  const p = await overlaid({ x: 78, width: 900 - 78, height: 33 });
  await p.setViewportSize({ width: 900, height: 800 });
  await p.keyboard.press('ControlOrMeta+Backslash');
  const expand = p.getByRole('button', { name: 'Expand sidebar', exact: true });
  await expand.waitFor();
  expect(await expand.evaluate((b) => b.getBoundingClientRect().left)).toBeGreaterThanOrEqual(78);
  // It slides in under the title bar, which runs the window's width.
  expect((await box(p, '.dd-side')).top).toBeGreaterThanOrEqual(33);
  const bar = await p.locator('.dd-titlebar').evaluate((e) => e.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(e).paddingLeft));
  expect(bar).toBeGreaterThanOrEqual(78);
  await p.context().close();
  expect(errors).toEqual([]);
}, 60_000);

it('in a Windows window with the title bar overlaid, the title bar’s last control clears the window’s buttons', async () => {
  const p = await overlaid({ x: 0, width: 1440 - 138, height: 32 });
  expect((await p.locator('.dd-titlebar-end button').last().evaluate((b) => b.getBoundingClientRect().right))).toBeLessThanOrEqual(1440 - 138);
  await p.context().close();
  expect(errors).toEqual([]);
}, 60_000);

// 2026-12-22: a letter typed in All accounts' search drew all 5,456 rows it found, and held the page 6 to 12 seconds.
it('a search that finds thousands draws only the first rows, and Select all still takes everything found', async () => {
  await page.goto(`${base}/accounts?demo&rows=3000`);
  await page.getByRole('checkbox', { name: 'Select all' }).waitFor({ timeout: 30_000 });
  await page.getByPlaceholder('Search').fill('Shop');
  const found = page.locator('.dd-reg-found');
  await found.waitFor();
  const matched = Number((await found.innerText()).match(/^([\d,]+) transactions/)?.[1].replace(',', ''));
  expect(matched).toBeGreaterThan(1000);
  expect(await page.locator('.dd-register tbody tr[data-split-of]').count()).toBeLessThanOrEqual(200);
  await page.getByRole('checkbox', { name: 'Select all' }).click();
  await expect.poll(() => page.locator('.dd-selection-count').innerText()).toBe(`${matched} selected`);
  expect(errors).toEqual([]);
}, 60_000);

// The account menu's "Phone view" keeps the phone as this device's choice, so the main page,
// which sends a Mac on to the desktop, opens the phone instead. Kept in the browser even from the demo, as it leaves it.
it('“Phone view” keeps the phone as this computer’s choice', async () => {
  await page.route((u) => u.pathname === '/', (r) => r.fulfill({ body: '<!doctype html><title>phone</title>', contentType: 'text/html' }));
  await page.getByRole('button', { name: /account menu$/ }).click();
  await page.getByRole('menuitem', { name: 'Phone view' }).click();
  await page.waitForURL((u) => u.pathname === '/');
  expect(await page.evaluate(() => localStorage.getItem('dd.view'))).toBe('phone');
  expect(errors).toEqual([]);
});

// Browser zoom shrinks the window in CSS pixels: a 1512×772 laptop window at 200% is 756×386. There the budget's whole
// header (month strip, card, column names) stayed pinned and left about two rows to scroll. On a short window the strip
// and the card scroll away with the rows, and the search and filter beside the card with them; the column names, with
// Add group beside them, stay at the top.
const pinned = (p: Page) =>
  p.evaluate(() => {
    const scroller = document.querySelector('.dd-budget-page') as HTMLElement;
    scroller.scrollTop = scroller.scrollHeight;
    const top = scroller.getBoundingClientRect().top;
    const bottom = (e: Element | undefined) => (e as HTMLElement).getBoundingClientRect().bottom - top;
    const lines = document.querySelectorAll('.dd-corner-box > .dd-corner-line');
    return {
      card: bottom(document.querySelector('.dd-month-card') ?? undefined),
      totals: bottom(document.querySelector('.dd-head-names') ?? undefined),
      filter: bottom(lines[lines.length - 1]),
      add: bottom(document.querySelector('.dd-corner-add') ?? undefined),
    };
  });

it('on a short window (200% zoom) only the column names stay pinned as the rows scroll', async () => {
  await page.setViewportSize({ width: 756, height: 386 });
  // Scrolled away, give or take the sub-pixel a zoomed layout rounds to.
  await expect.poll(async () => (await pinned(page)).card).toBeLessThanOrEqual(1);
  const { totals, filter, add } = await pinned(page);
  expect(totals).toBeGreaterThan(0);
  expect(totals).toBeLessThan(80);
  expect(filter).toBeLessThanOrEqual(0);
  // Add group sits in the corner with the filter, so it scrolls away too.
  expect(add).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
}, 60_000);

it('on a tall window the month card stays pinned with the column names as the rows scroll', async () => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { card, totals } = await pinned(page);
  expect(card).toBeGreaterThan(0);
  expect(totals).toBeGreaterThan(card);
  expect(errors).toEqual([]);
}, 60_000);

// Half of a 1512px MacBook's screen, with the sidebar and the inspector closed: the whole budget shows, its title bar too.
it('a half-width window with the sidebar collapsed shows the whole budget, with nothing to scroll sideways', async () => {
  await page.setViewportSize({ width: 756, height: 772 });
  await foldSidebar('Collapse sidebar');
  const spill = () =>
    page.evaluate(() => ['.dd-frame-scroll', '.dd-budget-page'].map((s) => document.querySelector(s) as HTMLElement).map((e) => e.scrollWidth - e.clientWidth));
  await expect.poll(spill).toEqual([0, 0]);
  // Every part of the bar is in the window, and none runs under another.
  const parts = await page.locator('.dd-titlebar-start > *, .dd-strip, .dd-titlebar-end > *').evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).filter((r) => r.width).map((r) => [r.left, r.right]));
  expect(parts.length).toBeGreaterThan(3);
  expect(parts.at(-1)![1]).toBeLessThanOrEqual(756);
  parts.slice(1).forEach(([left], i) => {
    expect(left).toBeGreaterThanOrEqual(parts[i][1] - 0.5);
  });
  // All twelve months are there, whole, and one off this month still fits: Today's room is given up here.
  const strip = page.locator('.dd-strip');
  expect(await strip.locator('.dd-strip-month').count()).toBe(12);
  const cut = await strip.evaluate((e) => {
    const box = e.getBoundingClientRect();
    const shown = [...e.querySelectorAll('button')].filter((b) => getComputedStyle(b).visibility === 'visible').map((b) => b.getBoundingClientRect());
    return shown.filter((r) => r.left < box.left - 0.5 || r.right > box.right + 0.5).length;
  });
  expect(cut).toBe(0);
  await strip.getByRole('button', { name: /^Oct 2026/ }).click();
  await page.getByRole('button', { name: /Available to Budget, October/ }).waitFor();
  expect(await page.getByRole('button', { name: 'Today', exact: true }).count()).toBe(0);
  expect(await spill()).toEqual([0, 0]);
  // Widened, the strip has its room and Today back; narrowed again, it fits again.
  await page.setViewportSize({ width: 1440, height: 772 });
  await page.getByRole('button', { name: 'Today', exact: true }).waitFor();
  await page.setViewportSize({ width: 756, height: 772 });
  await expect.poll(spill).toEqual([0, 0]);
  expect(errors).toEqual([]);
}, 60_000);

it('in a wide window the month strip sits in the middle of its title bar', async () => {
  const off = await page.evaluate(() => {
    const middle = (s: string) => { const r = document.querySelector(s)!.getBoundingClientRect(); return (r.left + r.right) / 2; };
    return Math.abs(middle('.dd-strip') - middle('.dd-titlebar'));
  });
  expect(off).toBeLessThanOrEqual(6); // the scrollbar's room at the bar's end
});

it('the Reports tabs keep to one line in a narrow window: the page scrolls sideways to the last of them', async () => {
  await page.setViewportSize({ width: 756, height: 772 });
  await page.goto(`${base}/reports?demo`);
  const tabs = page.locator('.dd-tab');
  await tabs.first().waitFor({ timeout: 30_000 });
  const tops = await tabs.evaluateAll((all) => all.map((t) => Math.round(t.getBoundingClientRect().top)));
  expect(tops.length).toBeGreaterThan(1);
  expect(new Set(tops).size).toBe(1);
  await expect.poll(() => page.evaluate(() => {
    const frame = document.querySelector('.dd-frame-scroll') as HTMLElement;
    frame.scrollLeft = frame.scrollWidth;
    return [...document.querySelectorAll('.dd-tab')].at(-1)!.getBoundingClientRect().right <= frame.getBoundingClientRect().right;
  })).toBe(true);
  expect(errors).toEqual([]);
}, 60_000);
