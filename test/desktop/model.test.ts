// The desktop's model (src/desktop/model): what each action sends the engine, the master category totals, which entry
// Cmd-Z takes, and the pages in the URL. These are the desktop's only own arithmetic and choices; the numbers are the engine's.
import { describe, expect, test } from 'vitest';
import type { CategoryGroup, Month } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import { budgetChange as budgetCell, budgetTo, cellFills, coverChange as cover, coverOverbudget, editText, fromAvailable, moveChange, overspendingChange as overspending, toAvailable } from '../../src/engine/edit';
import { cellOf, clampFirstMonth, FIGURE_MIN, figureWidth, groupTotals, inspectedMonth, keptFirstMonth, shownMonths, tableMinWidth, visibleMonths } from '../../src/desktop/model/budget-grid';
import { quickBudgetFills } from '../../src/desktop/model/quick-budget';
import { DESKTOP_PAGES, hrefOf, isDesktopPath, parseRoute } from '../../src/desktop/model/routes';
import { redoTarget, undoTarget } from '../../src/desktop/model/undo';

const usd = currencyOf('en_US', 'USD', 'en_US');
const yen = currencyOf('ja_JP', 'JPY', 'ja_JP');
const dinar = currencyOf('ar_KW', 'KWD', 'en_US');

const month = (m: string, categories: Month['categories'] = {}): Month => ({
  month: m,
  notBudgetedLastMonth: 0,
  overspentLastMonth: 0,
  income: 0,
  budgeted: 0,
  outflows: 0,
  remaining: 0,
  availableToBudget: 0,
  categories,
  note: '',
  notes: {},
  waiting: [],
  hasData: false,
  scheduled: {},
  upcoming: {},
});

describe('a budgeted cell typed in', () => {
  test('sets the amount, as the calculator works it out', () => {
    expect(budgetCell('120', 0, '2026-11', 'c', usd)).toEqual({ budget: 120, month: '2026-11', categoryId: 'c' });
    expect(budgetCell('100+20.5', 0, '2026-11', 'c', usd)).toEqual({ budget: 120.5, month: '2026-11', categoryId: 'c' });
    expect(budgetCell('30*4', 0, '2026-11', 'c', usd)).toEqual({ budget: 120, month: '2026-11', categoryId: 'c' });
    expect(budgetCell('100/3', 0, '2026-11', 'c', usd)).toEqual({ budget: 33.33, month: '2026-11', categoryId: 'c' });
    expect(budgetCell('1,200', 0, '2026-11', 'c', usd)).toEqual({ budget: 1200, month: '2026-11', categoryId: 'c' });
  });

  test('rounds to the currency, so no budget gets a fraction desktop would not keep', () => {
    expect(budgetCell('10.005', 0, 'm', 'c', usd)).toMatchObject({ budget: 10.01 });
    expect(budgetCell('99.6', 0, 'm', 'c', yen)).toMatchObject({ budget: 100 });
    expect(budgetCell('1.2345', 0, 'm', 'c', dinar)).toMatchObject({ budget: 1.235 });
  });

  test('an emptied cell budgets nothing', () => {
    expect(budgetCell('', 50, 'm', 'c', usd)).toEqual({ budget: 0, month: 'm', categoryId: 'c' });
  });

  test('sends nothing when the amount is unchanged or not a sum', () => {
    expect(budgetCell('50.00', 50, 'm', 'c', usd)).toBeNull();
    expect(budgetCell('', 0, 'm', 'c', usd)).toBeNull();
    expect(budgetCell('abc', 50, 'm', 'c', usd)).toBe('invalid');
    expect(budgetCell('5/0', 50, 'm', 'c', usd)).toBe('invalid');
  });

  test("the editor's text reads back as the same amount", () => {
    for (const [amount, currency] of [[1234.5, usd], [-0.01, usd], [1500, yen], [2.125, dinar]] as const) {
      expect(budgetCell(editText(amount, currency), amount, 'm', 'c', currency)).toBeNull();
    }
    expect(editText(0, usd)).toBe('');
    expect(editText(1234.5, usd)).toBe('1234.50');
  });
});

describe('the balance menu', () => {
  test('transfer moves budgeted money between two categories', () => {
    expect(moveChange(39.35, 'm', 'a', 100, 'b', usd)).toEqual({ move: 39.35, month: 'm', from: 'a', to: 'b' });
    expect(moveChange(0, 'm', 'a', 100, 'b', usd)).toBeNull();
    expect(moveChange(-5, 'm', 'a', 100, 'b', usd)).toBeNull();
    expect(moveChange(5, 'm', 'a', 100, 'a', usd)).toBeNull();
  });

  test('to Available to Budget takes the amount off the budgeted, rounded', () => {
    expect(toAvailable(0.1, [0.3, 0, 0.3], 'm', 'c', usd)).toEqual({ budget: 0.2, month: 'm', categoryId: 'c' });
    expect(toAvailable(0, [10, 0, 10], 'm', 'c', usd)).toBeNull();
  });

  test("Available to Budget's menu: move to a category adds to its budgeted; cover overbudgeting takes exactly the overbudgeted off one", () => {
    expect(fromAvailable(0.2, [0.1, 0, 0.1], 'm', 'c', usd)).toEqual({ budget: 0.3, month: 'm', categoryId: 'c' });
    expect(fromAvailable(0, [10, 0, 10], 'm', 'c', usd)).toBeNull();
    expect(coverOverbudget(-12.34, [100, 0, 100], 'm', 'c', usd)).toEqual({ budget: 87.66, month: 'm', categoryId: 'c' });
    expect(coverOverbudget(0, [100, 0, 100], 'm', 'c', usd)).toBeNull();
  });

  test('cover moves exactly the overspending in', () => {
    expect(cover([10, -12.34, -2.34], 'm', 'from', 'to', usd)).toEqual({ move: 2.34, month: 'm', from: 'from', to: 'to' });
    expect(cover([10, -10, 0], 'm', 'from', 'to', usd)).toBeNull();
    expect(cover([10, -10.004, -0.004], 'm', 'from', 'to', usd)).toBeNull();
  });

  test("overspending is desktop's choice for the category", () => {
    expect(overspending(true, 'm', 'c')).toEqual({ overspending: 'Confined', month: 'm', categoryId: 'c' });
    expect(overspending(false, 'm', 'c')).toEqual({ overspending: 'AffectsBuffer', month: 'm', categoryId: 'c' });
  });
});

describe("the budgeted cell's menu", () => {
  const months = [
    { ...month('2026-08', { c: [90, -60, 30] }), hasData: true },
    { ...month('2026-09', { c: [100, -80, 50] }), hasData: true },
    { ...month('2026-10', { c: [120, -100.01, 69.99] }), hasData: true },
    month('2026-11', { c: [50, -20, 99.99] }),
  ];

  test("offers desktop's quick budget for the one category, then zero", () => {
    expect(cellFills(months, '2026-11', 'c', '2026-11-05', usd)).toEqual([
      { kind: 'budgeted-last-month', label: 'Budgeted last month', amount: 120 },
      { kind: 'outflows-last-month', label: 'Outflows last month', amount: 100.01 },
      { kind: 'average', label: 'Average outflows, last 3 months', amount: 80 },
      { kind: 'balance-to-zero', label: 'Balance to 0.00', amount: -49.99 },
      { kind: 'zero', label: 'Set budget to zero', amount: 0 },
    ]);
  });

  test('leaves out what the cell already holds; a fill sets the budgeted', () => {
    const nov = [...months.slice(0, 3), month('2026-11', { c: [120, -20, 169.99] })];
    expect(cellFills(nov, '2026-11', 'c', '2026-11-05', usd).map((f) => f.kind)).toEqual(['outflows-last-month', 'average', 'balance-to-zero', 'zero']);
    expect(cellFills([month('2026-11')], '2026-11', 'c', '2026-11-05', usd)).toEqual([]);
    expect(budgetTo(80.004, 0, '2026-11', 'c', usd)).toEqual({ budget: 80, month: '2026-11', categoryId: 'c' });
  });
});

describe('the budget grid', () => {
  const group: CategoryGroup = { id: 'g', name: 'Bills', debt: false, categories: ['a', 'b', 'c'].map((id) => ({ id, name: id, group: 'Bills', income: false })) };

  test("a master category's totals add its categories without float drift", () => {
    const m = month('2026-11', { a: [0.1, -0.2, 0.3], b: [0.2, -0.1, 0.6] });
    expect(groupTotals(m, group, usd)).toEqual({ budgeted: 0.3, activity: -0.3, available: 0.9 });
  });

  test('a category a month does not list counts as zeros', () => {
    expect(cellOf(month('2026-11'), 'x')).toEqual([0, 0, 0]);
    expect(groupTotals(month('2026-11'), group, usd)).toEqual({ budgeted: 0, activity: 0, available: 0 });
  });

  test('the months shown stay within the budget', () => {
    const months = ['2026-09', '2026-10', '2026-11', '2026-12'].map((m) => month(m));
    expect(clampFirstMonth(months, '2026-11', 2)).toBe('2026-11');
    expect(clampFirstMonth(months, '2026-12', 2)).toBe('2026-11');
    expect(clampFirstMonth(months, '2027-05', 3)).toBe('2026-10');
    expect(clampFirstMonth(months, '2020-01', 3)).toBe('2026-09');
    expect(clampFirstMonth([], '2026-11', 2)).toBeUndefined();
    expect(visibleMonths(months, '2026-10', 2).map((m) => m.month)).toEqual(['2026-10', '2026-11']);
  });

  test('changing how many months show keeps the selected month in view, and selected', () => {
    const months = ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02'].map((m) => month(m));
    const changed = (first: string, selected: string, count: number) => {
      const shown = visibleMonths(months, keptFirstMonth(months, first, selected, count), count);
      return { shown: shown.map((m) => m.month), selected: inspectedMonth(shown, selected, '2026-12')?.month };
    };
    // Three to one with the last of the three selected: that month alone, not the first.
    expect(changed('2026-12', '2027-02', 1)).toEqual({ shown: ['2027-02'], selected: '2027-02' });
    // Three to two: the page moves only as far as it must.
    expect(changed('2026-12', '2027-02', 2)).toEqual({ shown: ['2027-01', '2027-02'], selected: '2027-02' });
    // Still in view: the first month stays.
    expect(changed('2026-12', '2027-01', 2)).toEqual({ shown: ['2026-12', '2027-01'], selected: '2027-01' });
    // One to three at the budget's end: the selected month stays selected though the months start earlier.
    expect(changed('2027-02', '2027-02', 3)).toEqual({ shown: ['2026-12', '2027-01', '2027-02'], selected: '2027-02' });
    expect(changed('2026-10', '2026-10', 3)).toEqual({ shown: ['2026-10', '2026-11', '2026-12'], selected: '2026-10' });
  });

  test('the months chosen, one to three, whatever the width', () => {
    expect(3 * FIGURE_MIN).toBe(360);
    for (const chosen of [1, 2, 3]) expect(shownMonths(chosen)).toBe(chosen);
    expect(shownMonths(0)).toBe(1);
    expect(shownMonths(7)).toBe(3);
  });

  test('a figure column never goes under the narrowest whole figure: where the months don\'t fit, the table is wider than the page and scrolls', () => {
    for (const width of [768, 1100, 1440, 1920])
      for (let n = 1; n <= 3; n++) {
        const figure = figureWidth(width, n);
        expect(figure).toBeGreaterThanOrEqual(FIGURE_MIN);
        // Where they fit, the months and the names' least fit across the width; where not, the table keeps its least.
        if (200 + n * 3 * FIGURE_MIN <= width) expect(200 + n * 3 * figure).toBeLessThanOrEqual(width);
        else expect(tableMinWidth(n, figure)).toBeGreaterThan(width);
      }
    expect(figureWidth(1920, 1)).toBe(288);
  });

  test("Quick Budget offers the averages only with the months to work them out", () => {
    const kinds = quickBudgetFills([month('2026-11')], '2026-11', '2026-11-05', usd).map((f) => f.kind);
    expect(kinds).toEqual(['budgeted-last-month', 'outflows-last-month', 'scheduled', 'balance-to-zero', 'zero']);
  });
});

describe('undo and redo', () => {
  const row = (id: string, undone = false, blocked = false) => ({ id, undone, ...(blocked && { blocked: 'desktop changed it' }) });

  test('undo takes the newest change in effect; redo the change undone last', () => {
    const history = [row('c', true), row('b', true), row('a')];
    expect(undoTarget(history)).toBe('a');
    expect(redoTarget(history)).toBe('b');
  });

  test('nothing to take, or a change desktop changed since, is no target', () => {
    expect(undoTarget([])).toBeNull();
    expect(redoTarget([row('a')])).toBeNull();
    expect(undoTarget([row('a', false, true)])).toBeNull();
    expect(redoTarget([row('a', true, true)])).toBeNull();
  });

  test('a blocked change is stepped past, so the ones before it can still be undone and redone', () => {
    expect(undoTarget([row('c', false, true), row('b'), row('a')])).toBe('b');
    expect(redoTarget([row('c', false, true), row('b', true), row('a')])).toBe('b');
    expect(redoTarget([row('c', true), row('b', true, true), row('a')])).toBe('c');
  });
});

describe('the pages in the URL', () => {
  /** The route an address names: its path and query. */
  const at = (href: string) => {
    const [path, query = ''] = href.split('?');
    return parseRoute(path, query);
  };

  test('read back what they write', () => {
    for (const route of [{ page: 'budget' }, { page: 'accounts', accountId: 'all' }, { page: 'accounts', accountId: 'A1/x y' }, { page: 'reports' }, { page: 'settings' }, { page: 'settings', section: 'export' }] as const) {
      expect(at(hrefOf(route))).toEqual(route);
    }
    const filtered = { page: 'accounts', accountId: 'all', search: 'Category: Bills: Rent, ', months: { from: '2026-10', to: '2026-11' } } as const;
    expect(at(hrefOf(filtered))).toEqual(filtered);
    expect(at('/accounts?from=2026-13&to=2026-11')).toEqual({ page: 'accounts', accountId: 'all' });
    expect(at('/accounts?from=2026-11&to=2026-10')).toEqual({ page: 'accounts', accountId: 'all' });
    expect(at('/')).toEqual({ page: 'budget' });
    expect(at('/nonsense')).toEqual({ page: 'budget' });
    expect(at('/settings/nonsense')).toEqual({ page: 'settings' });
  });

  test('are paths, one per page', () => {
    expect(hrefOf({ page: 'budget' })).toBe('/budget');
    expect(hrefOf({ page: 'accounts', accountId: 'all' })).toBe('/accounts');
    expect(hrefOf({ page: 'accounts', accountId: 'A1/x y' })).toBe('/accounts/A1%2Fx%20y');
    expect(hrefOf({ page: 'accounts', accountId: 'all', search: 'x', months: { from: '2026-10', to: '2026-11' } })).toBe('/accounts?q=x&from=2026-10&to=2026-11');
  });

  test("carry the page's own query (the demo) to every page, and drop the last page's filter", () => {
    expect(hrefOf({ page: 'reports' }, '?demo')).toBe('/reports?demo=');
    expect(hrefOf({ page: 'reports' }, '?demo=local&rows=100')).toBe('/reports?demo=local&rows=100');
    expect(hrefOf({ page: 'budget' }, '?demo&q=Rent&from=2026-10&to=2026-10')).toBe('/budget?demo=');
    expect(hrefOf({ page: 'accounts', accountId: 'A1', search: 'new' }, '?demo&q=old')).toBe('/accounts/A1?demo=&q=new');
    // ?demo= still reads as the demo (src/adapters/browser/config.ts reads it with has('demo')).
    expect(new URLSearchParams('demo=').has('demo')).toBe(true);
  });

  test('every path that starts with a page is the desktop, and nothing else', () => {
    for (const page of DESKTOP_PAGES) {
      expect(isDesktopPath(`/${page}`)).toBe(true);
      expect(isDesktopPath(`/${page}/x`)).toBe(true);
    }
    for (const path of ['/', '/index.html', '/budgets', '/desktop/', '/assets/budget.js', '/feedback', '']) expect(isDesktopPath(path)).toBe(false);
  });

  test("in the demo are the same pages under /demo; /demo alone is the phone's demo", () => {
    for (const page of DESKTOP_PAGES) expect(isDesktopPath(`/demo/${page}`)).toBe(true);
    for (const path of ['/demo', '/demo/', '/demos/budget', '/demo-budget']) expect(isDesktopPath(path)).toBe(false);
    expect(parseRoute('/demo/accounts/A1', 'q=Rent')).toEqual({ page: 'accounts', accountId: 'A1', search: 'Rent' });
    expect(parseRoute('/demo/reports')).toEqual({ page: 'reports' });
  });

  test('from a page in the demo, every link stays in the demo', () => {
    const routes: Parameters<typeof hrefOf>[0][] = [
      { page: 'budget' },
      { page: 'accounts', accountId: 'all' },
      { page: 'accounts', accountId: 'A1/x y', search: 'x', months: { from: '2026-10', to: '2026-11' } },
      { page: 'reports' },
      { page: 'schedules' },
      { page: 'payees' },
      { page: 'settings' },
    ];
    for (const from of ['/demo/budget', '/demo/accounts/A1', '/demo/settings']) {
      for (const route of routes) {
        const href = hrefOf(route, '?rows=100', from);
        expect(href.startsWith('/demo/'), href).toBe(true);
        const [path, query] = href.split('?');
        expect(parseRoute(path, query)).toEqual(route);
      }
    }
    // And a link from the app never goes into the demo.
    for (const route of routes) expect(hrefOf(route, '', '/budget').startsWith('/demo')).toBe(false);
    expect(hrefOf({ page: 'budget' }, '', '/demos/x')).toBe('/budget');
  });
});

describe('register dates', () => {
  test("read as Actual's numeric dates in the budget's locale", async () => {
    const { numericDate } = await import('../../src/desktop/model/months');
    expect(numericDate('2026-11-05', 'en_US')).toBe('11/05/2026');
    expect(numericDate('2026-11-05', 'en_GB')).toBe('05/11/2026');
  });

  test('a typed day is read in the budget\'s locale, the order the register shows it in', async () => {
    const { typedDay, dayPlaceholder } = await import('../../src/desktop/model/months');
    // The bug: the date box was the browser's own (dd/mm in en-IN), so 11/10 meant 11 Oct there but 10 Nov in the register.
    expect(typedDay('11/05/2026', 'en_US')).toBe('2026-11-05');
    expect(typedDay('11/05/2026', 'en_GB')).toBe('2026-05-11');
    expect(typedDay('11/05/26', 'en_US')).toBe('2026-11-05');
    expect(typedDay('2026-11-05', 'en_GB')).toBe('2026-11-05');
    expect(typedDay('31/02/2026', 'en_GB')).toBeNull();
    expect(typedDay('11/05', 'en_US')).toBeNull();
    expect(dayPlaceholder('en_US')).toBe('mm/dd/yyyy');
    expect(dayPlaceholder('en_GB')).toBe('dd/mm/yyyy');
  });

  test('the date filter lists every month of the register, newest first, across a year', async () => {
    const { monthsBetween } = await import('../../src/desktop/model/months');
    expect(monthsBetween('2025-11', '2026-02')).toEqual(['2026-02', '2026-01', '2025-12', '2025-11']);
    expect(monthsBetween('2026-11', '2026-11')).toEqual(['2026-11']);
  });
});
