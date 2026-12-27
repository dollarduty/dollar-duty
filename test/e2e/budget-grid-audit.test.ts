// The budget grid's keyboard and money invariants, from the pre-launch audit against new YNAB (2026-11-29, second pass).
// Each test names the YNAB behaviour it pins. The first four were seen failing on the build audited (by hand, in Chromium
// and WebKit); the last is a guard that must keep passing. WebKit by default; E2E_BROWSER=chromium for Chromium. Same demo
// budget and setup as budget-grid-invariants.test.ts.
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
/** The category rows' names in DOM order (the name's own title, not a progress bar's). */
const names = () =>
  page
    .locator('tr[data-category-row]')
    .evaluateAll((rows) =>
      rows.map((r) => r.querySelector('.dd-name-line [title]')?.getAttribute('title') ?? '').filter(Boolean),
    );
const field = () => page.locator('.dd-budget-field input');
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The month the grid's first Assigned figure belongs to ("2026-11"). */
const shownMonth = () => page.locator('[data-budget-cell]').first().getAttribute('data-month');

/** Every group's Assigned / Activity / Available are the sums of its categories'. Returns the groups that don't add up. */
const groupMismatches = () =>
  page.locator('table.dd-budget').evaluate((table) => {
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
      } else if (tr.matches('[data-category-row]') && group) {
        for (const [i, v] of figures.entries()) group.sum[i] += v;
      }
    }
    close();
    return out;
  });

it('P0: ← and → on a focused Assigned figure keep the month and the focus, so the next digit edits the month in view', async () => {
  // YNAB: → / ← on a focused figure do nothing to the month. Ours (audit): the page-wide month keys took them, the month
  // stepped to December, the focused figure unmounted and focus fell to <body>; the next digit typed opened December's field.
  const [, name] = await names();
  const month = await shownMonth();
  const before = await assigned(name);
  await cell(name).focus();
  const label = await cell(name).getAttribute('aria-label');
  for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowRight']) await page.keyboard.press(k);
  expect(await shownMonth()).toBe(month);
  expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe(label);
  await page.keyboard.type('5');
  await expect.poll(() => field().getAttribute('aria-label')).toMatch(new RegExp(`^${escapeRe(name)},`));
  expect(await field().inputValue()).toBe('5');
  await page.keyboard.press('Escape');
  expect(await assigned(name)).toBe(before);
  expect(errors).toEqual([]);
}, 60_000);

it('P1: ↓ and ↑ in an open Assigned field keep what was typed and move to the next / previous row’s figure, selected', async () => {
  // YNAB: ↓ from a figure lands in the next row's figure with its text selected, ↑ in the previous one's. Ours (audit): the
  // arrows only moved the caret inside the field.
  const [, first, second] = await names();
  await cell(first).click();
  await page.keyboard.type('31');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => field().getAttribute('aria-label')).toMatch(new RegExp(`^${escapeRe(second)},`));
  const selected = await field().evaluate((el) => {
    const i = el as HTMLInputElement;
    return i.selectionStart === 0 && i.selectionEnd === i.value.length;
  });
  expect(selected).toBe(true);
  await page.keyboard.press('ArrowUp');
  await expect.poll(() => field().getAttribute('aria-label')).toMatch(new RegExp(`^${escapeRe(first)},`));
  await page.keyboard.press('Escape');
  expect(await assigned(first)).toBe(3100);
  expect(errors).toEqual([]);
}, 60_000);

it('P1: a pasted, formatted figure ("$1,234.56") is read as 1234.56, as YNAB reads it, and the money moves by exactly that', async () => {
  // YNAB: "$1,234.56" assigns $1,234.56. Ours (audit): refused as unreadable (aria-invalid), so a figure copied from a bank
  // statement or a spreadsheet can't be pasted.
  const [, name] = await names();
  const before = await assigned(name);
  const atb = await toBudget();
  await cell(name).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText('$1,234.56'); // what a paste puts in the field
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape'); // Enter opened the next row's field; leave it
  await expect.poll(() => assigned(name)).toBe(123_456);
  expect(await toBudget()).toBe(atb - (123_456 - before));
  expect(await groupMismatches()).toEqual([]);
  expect(errors).toEqual([]);
}, 60_000);

it('P1: Shift-click on a category’s box picks every category from the last one picked to it, as YNAB does', async () => {
  // YNAB: tick Pet Care, Shift-click G10 → the five categories between are picked (and a group whose every category is
  // picked is ticked). Ours (audit): only the two clicked were picked.
  const all = await names();
  const range = all.slice(1, 6);
  await page.getByRole('checkbox', { name: `Select ${range[0]}`, exact: true }).click();
  await page.getByRole('checkbox', { name: `Select ${range[4]}`, exact: true }).click({ modifiers: ['Shift'] });
  for (const n of range)
    await expect.poll(() => page.getByRole('checkbox', { name: `Select ${n}`, exact: true }).isChecked()).toBe(true);
  // Nothing outside the range.
  for (const n of [all[0], all[6]].filter(Boolean))
    expect(await page.getByRole('checkbox', { name: `Select ${n}`, exact: true }).isChecked()).toBe(false);
  await page.keyboard.press('Escape');
  for (const n of range)
    expect(await page.getByRole('checkbox', { name: `Select ${n}`, exact: true }).isChecked()).toBe(false);
  expect(errors).toEqual([]);
}, 60_000);

it('guard: a mixed run of keyboard edits reconciles after every step, and undoing each one puts every figure back exactly', async () => {
  const [, a, b, c, d] = await names();
  const four = [a, b, c, d];
  const start = await Promise.all(four.map(assigned));
  const atb0 = await toBudget();
  /** Ready to Assign has moved by exactly what the four figures moved, and every group adds up. */
  const reconciles = async () => {
    const now = await Promise.all(four.map(assigned));
    const moved = now.reduce((s, v, i) => s + v - start[i], 0);
    expect(await toBudget()).toBe(atb0 - moved);
    expect(await groupMismatches()).toEqual([]);
    return now;
  };
  const bBefore = start[1];
  // 1. a = 12, Enter → b's field
  await cell(a).click();
  await page.keyboard.type('12');
  await page.keyboard.press('Enter');
  // 2. b += 5, Tab → c's field
  await expect.poll(() => field().getAttribute('aria-label')).toMatch(new RegExp(`^${escapeRe(b)},`));
  await page.keyboard.type('+5');
  await page.keyboard.press('Tab');
  // 3. c = 7, Shift+Tab → back to b
  await expect.poll(() => field().getAttribute('aria-label')).toMatch(new RegExp(`^${escapeRe(c)},`));
  await page.keyboard.type('7');
  await page.keyboard.press('Shift+Tab');
  // 4. b = 3*4, Enter → c; Escape leaves c as it is
  await expect.poll(() => field().getAttribute('aria-label')).toMatch(new RegExp(`^${escapeRe(b)},`));
  await page.keyboard.type('3*4');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  // 5. d = −1, committed by clicking away
  await cell(d).click();
  await page.keyboard.type('-1');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await expect.poll(() => field().count()).toBe(0);
  expect(await reconciles()).toEqual([1200, 1200, 700, -100]);
  // Five changes, five undos: each one reconciles, and the last puts every figure and Ready to Assign back to the cent.
  const steps: number[][] = [];
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Meta+z');
    await page.waitForTimeout(150);
    steps.push(await reconciles());
  }
  expect(steps[2]).toEqual([1200, bBefore + 500, start[2], start[3]]); // after undoing d, b's 3*4 and c's 7: b is back to +5
  expect(steps[4]).toEqual(start);
  expect(await toBudget()).toBe(atb0);
  expect(errors).toEqual([]);
}, 90_000);

it('P1: a screen reader hears each figure’s own column and row: four column heads, and every row headed by its name alone', async () => {
  // YNAB: role=treegrid, aria-level and aria-colindex per row. Ours (audit): the strip and month cards sat in <thead>
  // as column heads, so the names column's head read "Categories Nothing to undo Nothing to redo Recent Moves …", and
  // no cell was a row head.
  const table = page.locator('table.dd-budget');
  const heads = await table
    .getByRole('columnheader')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent?.trim() ?? ''));
  expect(heads).toHaveLength(4);
  expect(heads[0]).toBe('Category');
  expect(heads[1]).toMatch(/^(Assigned|Budgeted)$/);
  expect(heads.slice(2)).toEqual(['Activity', 'Available']);
  const all = await names();
  for (const n of all.slice(0, 5)) {
    const head = table.getByRole('rowheader', { name: n, exact: true });
    await expect.poll(() => head.count()).toBe(1);
    // Its figures sit in the same row as its head.
    expect(await head.locator('xpath=..').locator('[data-budget-cell]').count()).toBeGreaterThan(0);
  }
  const groups = await page.locator('tr.dd-group').count();
  expect(await page.locator('tr.dd-group > th[scope="row"][aria-label]').count()).toBe(groups);
  expect(errors).toEqual([]);
}, 60_000);

it('P2: the table logs no warning, and every target in it is 24px or spaced as WCAG 2.5.8 asks', async () => {
  // Audit: 14 react-aria label warnings a load (the filter chips' measuring copy had label=""), a group's arrow was
  // 20×10, its box and the Assigned menu's chevron (16×30) sat too close to their neighbours to hit.
  const warnings: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'warning' || m.type() === 'error') warnings.push(m.text());
  });
  await page.reload();
  await page.getByRole('button', { name: /(Available to Budget|Overbudgeted), November/ }).waitFor();
  const [, name] = await names();
  await row(name).hover();
  await cell(name).click();
  await page.keyboard.press('Escape');
  const tooSmall = await page.locator('table.dd-budget').evaluate((table) => {
    const targets = [...table.querySelectorAll<HTMLElement>('button, a, input:not(.dd-pick), label.dd-pick-hit')]
      .map((e) => ({ e, b: e.getBoundingClientRect() }))
      .filter(
        ({ e, b }) =>
          b.width > 0 &&
          b.height > 0 &&
          b.top < innerHeight &&
          b.bottom > 0 &&
          getComputedStyle(e).visibility !== 'hidden',
      );
    return targets
      .filter(({ e, b }) => {
        if (b.width >= 24 && b.height >= 24) return false;
        // The spacing exception: a 24px circle on the target's centre touches no other target.
        const [cx, cy] = [b.x + b.width / 2, b.y + b.height / 2];
        return targets.some(
          ({ e: o, b: r }) =>
            o !== e &&
            !o.contains(e) &&
            !e.contains(o) &&
            Math.max(r.left - cx, 0, cx - r.right) ** 2 + Math.max(r.top - cy, 0, cy - r.bottom) ** 2 < 144,
        );
      })
      .map(
        ({ e, b }) =>
          `${e.getAttribute('aria-label') ?? e.textContent?.trim()} ${Math.round(b.width)}×${Math.round(b.height)}`,
      );
  });
  expect(tooSmall).toEqual([]);
  expect(warnings).toEqual([]);
  expect(errors).toEqual([]);
}, 60_000);

it('P2-7: a wide Assigned figure widens its column rather than sit under its cell’s chevron and Recent Moves clock', async () => {
  // Audit: "$1,234.50" in a 126px column drew its "$1" under the clock (and the chevron on hover), the column measured
  // for the figure alone. Every category's figure now starts at least 2px past the glyphs those two draw.
  const [, name] = await names();
  await cell(name).click();
  await field().fill('999999999.99');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect.poll(() => assigned(name)).toBe(99_999_999_999);
  const clashes = await page.locator('table.dd-budget').evaluate((table) =>
    [...table.querySelectorAll<HTMLElement>('[data-budgeted]')]
      .map((wrap) => {
        // The figure's own text, not its box: the box fills the cell so a cut figure can fade on its edge. A figure wider
        // than its column (2026-12-16, cut-figure.ts) keeps its end on the column's edge and is clipped at its box's
        // start, so what shows starts at the later of the two.
        const money = wrap.querySelector('[data-budget-cell] .money');
        const range = document.createRange();
        if (money) range.selectNodeContents(money);
        const text = money ? range.getBoundingClientRect() : undefined;
        const figure =
          text && money
            ? {
                left: money.hasAttribute('data-cut')
                  ? Math.max(text.left, money.getBoundingClientRect().left)
                  : text.left,
              }
            : undefined;
        // The chevron's and clock's own glyphs, not their buttons: since 2026-12-16 the figure keeps clear of what they
        // draw (budget.css [data-budget-cell]), and their buttons' room runs on under it.
        const lead = Math.max(
          ...[...wrap.querySelectorAll(':scope > button:not([data-budget-cell]) svg')]
            .filter((b) => getComputedStyle(b.parentElement!).opacity !== '0')
            .map((b) => b.getBoundingClientRect().right + 2),
          wrap.getBoundingClientRect().left + 25,
        );
        return figure && figure.left < lead
          ? `${wrap.textContent?.trim()} starts ${Math.round(lead - figure.left)}px under`
          : '';
      })
      .filter(Boolean),
  );
  expect(clashes).toEqual([]);
  expect(errors).toEqual([]);
}, 60_000);

it('P2-5: a sum the field can’t read says why under the field on Enter, and a click away puts the figure back and says so', async () => {
  // Audit: "abc" and Enter only reddened the field's edge (aria-invalid, nothing to read or hear); a click away left it open.
  const [, name] = await names();
  const before = await assigned(name);
  const atb = await toBudget();
  await cell(name).click();
  await field().fill('12+abc');
  await page.keyboard.press('Enter');
  const why = page.getByRole('alert');
  await expect.poll(() => why.innerText()).toMatch(/Can’t read that/);
  expect(await field().getAttribute('aria-invalid')).toBe('true');
  expect(await field().getAttribute('aria-describedby')).toBe(await why.getAttribute('id'));
  // The message is seen: inside the window, not clipped by its cell or covered by the next row.
  const seen = await why.evaluate((e) => {
    const b = e.getBoundingClientRect();
    const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return b.width > 0 && b.bottom <= innerHeight && !!top && e.contains(top);
  });
  expect(seen).toBe(true);
  // A figure it can read clears it.
  await field().fill('7');
  await expect.poll(() => why.count()).toBe(0);
  // A click away from an unreadable sum: the field closes, nothing changes, and the status region says so.
  await field().fill('abc');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await expect.poll(() => field().count()).toBe(0);
  expect(await assigned(name)).toBe(before);
  expect(await toBudget()).toBe(atb);
  await expect
    .poll(() => page.locator('#dd-budget-say').innerText())
    .toMatch(new RegExp(`Couldn’t read “abc” as a sum\\. ${escapeRe(name)} left at`));
  expect(errors).toEqual([]);
}, 60_000);

it('UX win: a typed figure is said back with its row’s Available and what is left to assign', async () => {
  // YNAB's page has no live region but its cookie banner's; a screen reader hears nothing after an edit there.
  const [, first, second] = await names();
  await cell(first).click();
  await field().fill('25');
  await page.keyboard.press('Tab');
  const say = page.locator('#dd-budget-say');
  expect(await say.getAttribute('role')).toBe('status');
  const atb = () =>
    page
      .getByRole('button', { name: /(Available to Budget|Overbudgeted), November/ })
      .locator('[data-atb-amount]')
      .innerText();
  const avail = (n: string) => row(n).locator('td.num').nth(2).innerText();
  await expect.poll(() => say.innerText()).toMatch(new RegExp(`^${escapeRe(first)}: \\w+ \\$25\\.00, Available `));
  // Every figure it says is the one on screen.
  const said = await say.innerText();
  expect(said).toContain(`Available ${(await avail(first)).replace(/\s+/g, '')}.`);
  expect(said).toContain((await atb()).trim());
  // The next figure typed says its own row, not the last one's.
  await field().fill('5');
  await page.keyboard.press('Enter');
  await expect.poll(() => say.innerText()).toMatch(new RegExp(`^${escapeRe(second)}: \\w+ \\$5\\.00`));
  // Escape, and a figure left as it was, say nothing new.
  await page.keyboard.press('Escape');
  await expect.poll(() => say.innerText()).toMatch(new RegExp(`^${escapeRe(second)}:`));
  expect(errors).toEqual([]);
}, 60_000);

it('P2-2: Enter on a figure left as it was only closes the field, as YNAB’s does; Enter after a change, and Tab, go on down', async () => {
  // Audit: Enter always opened the next row's field, its figure selected, so a stray key after a field opened by mistake
  // typed over the next row's figure. YNAB's Enter only leaves the field.
  const [, first, second, third] = await names();
  const before = await Promise.all([first, second].map(assigned));
  const focusedLabel = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
  await cell(first).click();
  await page.keyboard.press('Enter');
  await expect.poll(() => field().count()).toBe(0);
  // Focus stays on the same figure, so the keyboard keeps its place, and a stray key opens only that row's field.
  expect(await focusedLabel()).toMatch(new RegExp(`^${escapeRe(first)},`));
  expect(await Promise.all([first, second].map(assigned))).toEqual(before);
  // Enter after a change goes on to the next row's field.
  await page.keyboard.press('Enter');
  await field().fill('31');
  await page.keyboard.press('Enter');
  await expect.poll(() => field().getAttribute('aria-label')).toMatch(new RegExp(`^${escapeRe(second)},`));
  expect(await assigned(first)).toBe(3100);
  // Tab moves on whether or not the figure changed.
  await page.keyboard.press('Tab');
  await expect.poll(() => field().getAttribute('aria-label')).toMatch(new RegExp(`^${escapeRe(third)},`));
  expect(await assigned(second)).toBe(before[1]);
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
}, 60_000);
