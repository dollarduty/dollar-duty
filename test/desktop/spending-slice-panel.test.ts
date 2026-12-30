// @vitest-environment happy-dom
// The Spending Breakdown's selected slice lists its transactions in the ranked list's panel beside the ring, with the
// slice's figure and total line, category only where it is not implied, and a way back to the list. Its rows open the
// transaction in its account's register, selected. Then what the other reports do when pressed: a bar's transactions in
// the side panel, with what changed and any left out, Income Breakdown's groups opening, and what each report says.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BudgetReports, BudgetView } from '../../src/engine/budget/session';
import type { ReportChoices } from '../../src/engine/budget/reports';
import { byDay, figures, lensRows, type Period } from '../../src/engine/budget/reports/spending';
import type { Device } from '../../src/engine/prefs/device';
import { SITE } from '../../src/engine/prefs/site';
import { AccountPage } from '../../src/desktop/accounts/AccountPage';
import { DesktopProvider } from '../../src/desktop/data/context';
import type { ReportState } from '../../src/desktop/model/routes';
import { ReportsPage } from '../../src/desktop/reports/ReportsPage';
import { SpendingReport } from '../../src/desktop/reports/SpendingReport';
import { navigate } from '../../src/desktop/ui/router';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';
import { DESKTOP } from '../support/fixture';
import { desktopVersion, GROCERIES, RENT, sampleBudget } from '../support/sample-budget';

const FILTER = { from: '2026-08', to: '2026-10', accounts: null, categories: null, payees: null };

let host: HTMLElement | undefined;

afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
  history.replaceState(null, '', '/');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The sample budget with `count` more categories spent in, each less than the one before: 12, 11, 10… */
function manyCategories(count: number) {
  const io = sampleBudget();
  const from = desktopVersion();
  const items = Array.from({ length: count }, (_, i) => [
    {
      entityType: 'category',
      entityId: `MORE${i}`,
      entityVersion: `A-${from + 2 * i + 1}`,
      name: `More ${i}`,
      type: 'OUTFLOW',
      masterCategoryId: 'MasterCategory/MORE',
      sortableIndex: i,
    },
    {
      entityType: 'transaction',
      entityId: `M${i}`,
      entityVersion: `A-${from + 2 * i + 2}`,
      accountId: 'CHK',
      date: '2026-10-05',
      amount: i - 12,
      categoryId: `MORE${i}`,
      accepted: true,
    },
  ]).flat();
  const end = from + items.length + 1;
  const group = {
    entityType: 'masterCategory',
    entityId: 'MasterCategory/MORE',
    entityVersion: `A-${end}`,
    name: 'More',
    type: 'OUTFLOW',
    sortableIndex: 5,
  };
  io.files.set(
    `${DESKTOP}/A-${from}_A-${end}.ydiff`,
    JSON.stringify({ shortDeviceId: 'A', startVersion: `A-${from}`, endVersion: `A-${end}`, items: [group, ...items] }),
  );
  return io;
}

async function openBudget(io = sampleBudget()) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 20, 12) });
  const origin = new Origin(io);
  origin.now = new Date(2026, 11, 20, 12).getTime();
  const budget = createBudget(origin.tab());
  budget.open('/YNAB/Test~D293CE43.ynab4');
  await vi.waitFor(() => expect(budget.view().loaded).toBe(true));
  const device = {
    settings: origin.settings,
    builtInAppKey: false,
    storageKept: () => origin.kept,
    account: origin.account,
    view: origin.view,
    site: SITE,
  } as unknown as Device;
  const open = budget.opened();
  const choices = open.reportChoices()!;
  const view = budget.view();
  return { budget, device, open, choices, view };
}

async function renderSpending(initial: ReportState = {}, io = sampleBudget(), filter = FILTER) {
  const { budget, device, choices, view, open } = await openBudget(io);
  function Host() {
    const [state, setState] = useState<ReportState>(initial);
    const go = (next: Partial<ReportState>) => setState((s) => ({ ...s, ...next }));
    return createElement(SpendingReport, { state, choices, filter, filters: null, exporter: null, go });
  }
  host = document.body.appendChild(document.createElement('div'));
  await act(() =>
    render(createElement(DesktopProvider, { budgets: budget, device, children: createElement(Host) }), host!),
  );
  return { view, choices, open, host };
}

function sliceFigure(
  view: BudgetView,
  open: BudgetReports,
  choices: ReportChoices,
  kind: 'spending-by-category' | 'spending-by-payee',
  by: 'category' | 'group' | 'payee',
  key: string,
) {
  const history = open.report(kind, { ...FILTER, from: '2026-08' })!;
  const items = open.reportItems(kind, { ...FILTER, from: '2026-08' });
  const period: Period = {
    months: history.months,
    from: FILTER.from,
    to: FILTER.to,
    today: view.today,
    firstData: choices.firstData,
  };
  const rows = figures(
    lensRows(history, by),
    period,
    'typical',
    byDay(items, view.today, view.currency.digits),
    view.currency,
  ).rows;
  return rows.find((f) => f.row.key === key)!.spent;
}

describe('the Spending slice panel', () => {
  it('replaces the ranked list with the slice transactions and its total, hides the implied category, and Back and Escape restore the list', async () => {
    const { view, open, choices, host: page } = await renderSpending();
    expect(page.querySelector('.dd-spend-transactions')).toBeNull();
    expect(page.querySelector('.dd-spend-table[aria-label="Spending, ranked"]')).not.toBeNull();

    const row = page.querySelector<HTMLElement>(`#dd-spend-${encodeURIComponent(GROCERIES)}`)!;
    await act(() => row.click());

    const panel = page.querySelector<HTMLElement>('.dd-spend-grid .dd-spend-transactions')!;
    expect(panel).not.toBeNull();
    expect(page.querySelectorAll('.dd-spend-transactions')).toHaveLength(1);
    expect(page.querySelector('.dd-spend-table[aria-label="Spending, ranked"]')).toBeNull();
    const expected = view.currency.format(
      sliceFigure(view, open, choices, 'spending-by-category', 'category', GROCERIES),
    );
    expect(panel.querySelector('h2')?.textContent).toBe('Groceries');
    expect(panel.querySelector('.dd-spend-tx-total')?.textContent).toBe(expected);
    expect(panel.querySelector('.dd-spend-tx-foot')?.textContent).toContain('Total');
    expect(panel.querySelector('.dd-spend-tx-foot')?.textContent).toContain(expected);

    const rows = [...panel.querySelectorAll<HTMLAnchorElement>('.dd-spend-tx-row')];
    expect(rows.length).toBe(3);
    expect(rows[0].getAttribute('href')).toContain('/accounts/CHK?txn=T8');
    expect(rows[0].querySelector('.dd-spend-tx-detail')?.textContent).not.toContain('Groceries');
    expect(rows[1].getAttribute('href')).toContain('txn=T4');
    expect(rows[2].getAttribute('href')).toContain('txn=T2');
    expect(rows[0].textContent).toContain('(split)');

    const back = [...panel.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === 'All categories',
    )!;
    expect(back).toBeDefined();
    await act(() => back.click());
    expect(page.querySelector('.dd-spend-transactions')).toBeNull();
    expect(page.querySelector('.dd-spend-table[aria-label="Spending, ranked"]')).not.toBeNull();

    await act(() => page.querySelector<HTMLElement>(`#dd-spend-${encodeURIComponent(GROCERIES)}`)!.click());
    expect(page.querySelector('.dd-spend-transactions')).not.toBeNull();
    await act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(page.querySelector('.dd-spend-transactions')).toBeNull();
  });

  // Rent, Groceries and the five largest of the new ones have a colour; Dining (5) and the four smallest (7 to 4) are the rest.
  it.each([
    ['with nothing selected', undefined],
    ['with another slice selected', GROCERIES],
  ])(
    'lists every transaction behind Everything else %s, and a second press goes back to the list',
    async (_, selected) => {
      const { host: page, view } = await renderSpending({ selected }, manyCategories(9));
      const rest = () => page.querySelector<SVGGElement>('.dd-arc[data-rest]')!;
      const press = () => act(() => rest().dispatchEvent(new MouseEvent('click', { bubbles: true })));
      await press();
      const panel = page.querySelector<HTMLElement>('.dd-spend-transactions')!;
      expect(panel.querySelector('h2')?.textContent).toBe('Everything else');
      expect(rest().hasAttribute('data-chosen')).toBe(true);
      expect(panel.querySelector('.dd-spend-tx-foot')?.textContent).toContain(view.currency.format(27));
      const figures = [...panel.querySelectorAll('.dd-spend-tx-row .dd-spend-figure')].map((el) => el.textContent);
      expect(figures.sort()).toEqual([4, 5, 5, 6, 7].map((n) => view.currency.format(n)));
      const details = [...panel.querySelectorAll('.dd-spend-tx-detail')].map((el) => el.textContent);
      expect(details.some((d) => d?.includes('More 8'))).toBe(true);
      await press();
      expect(page.querySelector('.dd-spend-transactions')).toBeNull();
      expect(page.querySelector('.dd-spend-table[aria-label="Spending, ranked"]')).not.toBeNull();
    },
  );

  it('shows the category on each row in the Payees lens and keeps ?sel= working', async () => {
    const { host: page } = await renderSpending({ by: 'payee', selected: '' });
    const panel = page.querySelector<HTMLElement>('.dd-spend-transactions')!;
    expect(panel).not.toBeNull();
    expect([...panel.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'All payees')).toBe(true);
    const details = [...panel.querySelectorAll('.dd-spend-tx-detail')].map((d) => d.textContent ?? '');
    expect(details.length).toBeGreaterThan(0);
    expect(details.some((d) => d.includes('Groceries') || d.includes('Fuel') || d.includes('Dining'))).toBe(true);
  });

  it('opens a transaction link in its account register, selected', async () => {
    const { budget, device } = await openBudget();
    host = document.body.appendChild(document.createElement('div'));
    await act(() =>
      render(
        createElement(DesktopProvider, {
          budgets: budget,
          device,
          children: createElement(AccountPage, {
            scheduleEditor: () => null,
            loanChart: () => null,
            accountId: 'VISA',
            txn: 'T4',
          }),
        }),
        host!,
      ),
    );
    const row = host.querySelector<HTMLElement>('tr[data-split-of="T4"]')!;
    expect(row.classList.contains('selected')).toBe(true);
    expect(row.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(true);
  });

  it('lists what is behind an Income Breakdown flow under its chart, from the pointer or the keyboard, and Close, Escape and a second press let it go', async () => {
    const { budget, device, view, open } = await openBudget();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
    history.replaceState(null, '', '/reports/income-breakdown?from=2026-08&to=2026-10');
    host = document.body.appendChild(document.createElement('div'));
    await act(() =>
      render(createElement(DesktopProvider, { budgets: budget, device, children: createElement(ReportsPage) }), host!),
    );
    const page = host;
    const panel = () => page.querySelector<HTMLElement>('.dd-spend-transactions');
    const node = (name: string) =>
      [...page.querySelectorAll<SVGGElement>('.dd-ib-node')].find(
        (n) => n.querySelector('.dd-ib-node-name')?.textContent === name,
      )!;
    // Groups are drawn closed: pressing Everyday Expenses opens its categories, Groceries among them.
    const group = () =>
      [...page.querySelectorAll<SVGGElement>('.dd-ib-node')].find((n) =>
        n.getAttribute('aria-label')?.startsWith('Everyday Expenses '),
      )!;
    expect(panel()).toBeNull();

    const click = () => new MouseEvent('click', { bubbles: true });
    const groceries = open
      .report('income-expense', FILTER)!
      .rows.flatMap((r) => r.children)
      .find((r) => r.key === GROCERIES)!;
    const openGroup = () => act(() => group().dispatchEvent(click()));
    await openGroup();
    const flow = page.querySelector(`.dd-ib-link[data-link$="->${node('Groceries').dataset.node}"]`)!;
    await act(() => flow.dispatchEvent(click()));
    expect(panel()!.querySelector('h2')?.textContent).toBe('Groceries');
    expect(panel()!.querySelector('.dd-spend-tx-total')?.textContent).toBe(view.currency.format(-groceries.total));
    expect(panel()!.querySelectorAll('.dd-spend-tx-row')).toHaveLength(3);
    expect(node('Groceries').getAttribute('aria-pressed')).toBe('true');
    await act(() => flow.dispatchEvent(click()));
    expect(panel()).toBeNull();

    await openGroup();
    await act(() => node('Groceries').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(panel()).not.toBeNull();
    await act(() => panel()!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click());
    expect(panel()).toBeNull();

    await openGroup();
    await act(() => node('Groceries').dispatchEvent(click()));
    await act(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(panel()).toBeNull();

    // Budget is every flow at once: it lists nothing.
    expect(node('Budget').getAttribute('role')).toBeNull();
    await act(() => node('Budget').dispatchEvent(click()));
    expect(panel()).toBeNull();
  });
});

/** The Reports page at `path`, drawn 1000px wide. */
async function renderPage(path: string, io = sampleBudget()) {
  const { budget, device, view, open } = await openBudget(io);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
  history.replaceState(null, '', path);
  host = document.body.appendChild(document.createElement('div'));
  await act(() =>
    render(createElement(DesktopProvider, { budgets: budget, device, children: createElement(ReportsPage) }), host!),
  );
  return { view, open, page: host };
}

/** The sample budget with money moved from Checking to the House, which is off budget. */
function movedToTracking() {
  const io = sampleBudget();
  const from = desktopVersion();
  const moved = {
    entityType: 'transaction',
    entityId: 'MOVED',
    entityVersion: `A-${from + 1}`,
    accountId: 'CHK',
    targetAccountId: 'HOUSE',
    date: '2026-10-10',
    amount: -100,
    categoryId: GROCERIES,
    accepted: true,
  };
  io.files.set(
    `${DESKTOP}/A-${from}_A-${from + 1}.ydiff`,
    JSON.stringify({ shortDeviceId: 'A', startVersion: `A-${from}`, endVersion: `A-${from + 1}`, items: [moved] }),
  );
  return io;
}

const RANGE = 'from=2026-08&to=2026-10';
const press = (el: Element) => act(() => el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const pressEscape = () =>
  act(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));

describe('the Spending report', () => {
  it('lists the biggest spending first, with plain headings, whatever order an old address asks for', async () => {
    const { host: page } = await renderSpending({ sort: 'name' });
    const table = page.querySelector('.dd-spend-table')!;
    expect(table.querySelectorAll('thead button')).toHaveLength(0);
    const figures = [...table.querySelectorAll('tbody .dd-spend-figure')].map((el) =>
      Number(el.textContent!.replace(/[^\d.]/g, '')),
    );
    expect(figures.length).toBeGreaterThan(2);
    expect(figures).toEqual([...figures].sort((a, b) => b - a));
  });

  it('keeps its ring, findings and list in a month with nothing spent, the list saying why', async () => {
    const { host: page, view } = await renderSpending({}, sampleBudget(), {
      ...FILTER,
      from: '2026-11',
      to: '2026-11',
    });
    expect(page.querySelector('.dd-ring')).not.toBeNull();
    expect(page.querySelector('[aria-label="Findings"]')).not.toBeNull();
    const list = page.querySelector('[aria-label="Spending, ranked"]')!;
    expect(list.querySelector('tbody')?.textContent).toContain('No spending in these months.');
    expect(list.querySelector('tfoot .dd-spend-figure')?.textContent).toBe(view.currency.format(0));
  });

  it('has no button in the ring about money moved to tracking accounts', async () => {
    const { host: page, open } = await renderSpending({}, movedToTracking());
    expect(open.report('spending-by-category', FILTER)!.tracking).toHaveLength(1);
    expect(page.querySelector('.dd-ring')).not.toBeNull();
    expect(page.querySelector('[aria-label="What the total includes"]')).toBeNull();
  });
});

/** The sample budget with a refund of Groceries larger than what was spent on it: money back. */
function refunded() {
  const io = sampleBudget();
  const from = desktopVersion();
  const refund = {
    entityType: 'transaction',
    entityId: 'REFUND',
    entityVersion: `A-${from + 1}`,
    accountId: 'CHK',
    date: '2026-10-10',
    amount: 1000,
    categoryId: GROCERIES,
    accepted: true,
  };
  io.files.set(
    `${DESKTOP}/A-${from}_A-${from + 1}.ydiff`,
    JSON.stringify({ shortDeviceId: 'A', startVersion: `A-${from}`, endVersion: `A-${from + 1}`, items: [refund] }),
  );
  return io;
}

describe('the Reports page’s filters', () => {
  const query = () => new URLSearchParams(location.search);
  const button = (page: HTMLElement, words: string) =>
    [...page.querySelectorAll('button')].find((b) => b.textContent === words);

  it('are cleared by one button among them, the head saying the total alone', async () => {
    const { page } = await renderPage(`/reports?${RANGE}&xcat=${RENT}`, refunded());
    expect(page.querySelector('.dd-spend-hero')!.textContent).not.toMatch(/Excludes|money back/);
    await act(() => button(page, 'Clear filters')!.click());
    expect(query().get('xcat')).toBeNull();
    expect(query().get('from')).toBe('2026-08');
    expect(button(page, 'Clear filters')).toBeUndefined();
    expect(document.activeElement?.classList.contains('dd-filter-menu')).toBe(true);
  });

  it('stay from report to report, while each report keeps its own months', async () => {
    const { page } = await renderPage(`/reports/trends?from=2026-09&to=2026-09&xcat=${RENT}`);
    await act(() => navigate({ page: 'reports', months: FILTER, without: { categories: [RENT] } }));
    await act(() => button(page, 'Spending Trends')!.click());
    expect([query().get('from'), query().get('to'), query().get('xcat')]).toEqual(['2026-09', '2026-09', RENT]);
    await act(() => button(page, 'Spending Breakdown')!.click());
    expect([query().get('from'), query().get('to'), query().get('xcat')]).toEqual(['2026-08', '2026-10', RENT]);
  });
});

describe('what a report says under its chart', () => {
  it.each([
    ['trends', 'spending-trends'],
    ['income-expense', 'income-expense'],
  ] as const)('%s says nothing about money moved to tracking accounts', async (tab, kind) => {
    const { page, open } = await renderPage(`/reports/${tab}?${RANGE}`, movedToTracking());
    expect(open.report(kind, FILTER)!.tracking).toHaveLength(1);
    expect(page.querySelector('.dd-spend-page .dd-surface')).not.toBeNull();
    expect(page.textContent).not.toContain('moved to tracking accounts');
  });
});

describe('a Spending Trends bar’s side panel', () => {
  /** The address of Trends with Groceries' group pressed in `month`. */
  async function pressed(month: string) {
    const { open } = await openBudget();
    const group = open.reportItems('spending-by-category', FILTER).find((i) => i.key === GROCERIES)!.group!;
    return renderPage(`/reports/trends?${new URLSearchParams(`${RANGE}&sel=${month}:${group}`)}`);
  }
  const panel = (page: HTMLElement) => page.querySelector<HTMLElement>('aside.dd-slice-panel');

  it('says what changed since the month before, and shows the chart without what is left out', async () => {
    const { page, view } = await pressed('2026-10');
    const money = (n: number) => view.currency.format(n);
    const changed = panel(page)!.querySelector('[aria-label="What changed"]')!;
    expect(changed.querySelector('h2')?.textContent).toBe(`${money(105)} less than September`);
    const total = () => panel(page)!.querySelector('.dd-slice-sum .dd-spend-tx-total')?.textContent;
    const whatIf = () => page.querySelector('.dd-trends-what-if')?.textContent;
    expect(total()).toBe(money(15));
    expect(whatIf()).toBeUndefined();

    // The largest comes first: Groceries' 10.
    await press(panel(page)!.querySelector('button[aria-label^="Leave out"]')!);
    expect(total()).toBe(money(5));
    expect(whatIf()).toContain('What if, not your real spending');
    expect(whatIf()).toContain(`would be ${money(5)} instead of ${money(15)}`);
    expect(panel(page)!.querySelector('[role="status"]')?.textContent).toBe(`${money(115)} less than September`);

    const back = [...panel(page)!.querySelectorAll('button')].find((b) => b.textContent === 'Put all back')!;
    await act(() => back.click());
    expect(total()).toBe(money(15));
    expect(whatIf()).toBeUndefined();
    await pressEscape();
    expect(panel(page)).toBeNull();
  });

  it('names each row’s category only when the part holds several', async () => {
    const one = await pressed('2026-09');
    const details = (page: HTMLElement) =>
      [...panel(page)!.querySelectorAll('.dd-spend-tx-list .dd-spend-tx-detail')].map((d) => d.textContent);
    expect(details(one.page)).toHaveLength(1);
    expect(details(one.page)[0]).not.toContain('Groceries');
    await act(() => render(null, host!));
    host!.remove();
    const several = await pressed('2026-10');
    expect(details(several.page).some((d) => d?.includes('Groceries'))).toBe(true);
  });
});

describe('Income v. Expense', () => {
  const panel = (page: HTMLElement) => page.querySelector<HTMLElement>('aside.dd-slice-panel');

  it('lists a bar’s transactions in the side panel, and shows the chart without what is left out', async () => {
    const { page, view } = await renderPage(`/reports/income-expense?${RANGE}&sel=2026-08:expenses`);
    const money = (n: number) => view.currency.format(n);
    const total = () => panel(page)!.querySelector('.dd-slice-sum .dd-spend-tx-total')?.textContent;
    expect(panel(page)!.querySelector('h2')?.textContent).toBe('Spending');
    expect(total()).toBe(money(850));
    await press(panel(page)!.querySelector('button[aria-label^="Leave out"]')!);
    expect(total()).toBe(money(350));
    const whatIf = page.querySelector('.dd-trends-what-if')?.textContent;
    expect(whatIf).toContain('What if, not your real spending');
    expect(whatIf).toContain(`would be ${money(350)} instead of ${money(850)}`);
  });

  it('adds up an income bar’s transactions to it', async () => {
    const { page, view } = await renderPage(`/reports/income-expense?${RANGE}&sel=2026-08:income`);
    expect(panel(page)!.querySelector('h2')?.textContent).toBe('Income');
    expect(panel(page)!.querySelector('.dd-slice-sum .dd-spend-tx-total')?.textContent).toBe(
      view.currency.format(1000),
    );
  });

  it('puts income’s payees straight under Income, and folds a section away', async () => {
    const { page } = await renderPage(`/reports/income-expense?${RANGE}`);
    const names = () => [...page.querySelectorAll('.dd-report-table tbody td:first-child')].map((td) => td.textContent);
    expect(names()).not.toContain('All Income Sources');
    expect(names()).not.toContain('Total All Income Sources');
    expect(names().slice(0, 3)).toEqual(['Income', '[No Payee]', 'Total Income']);
    const fold = [...page.querySelectorAll<HTMLButtonElement>('.dd-report-fold')].find(
      (b) => b.textContent === 'Income',
    )!;
    await act(() => fold.click());
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(names().slice(0, 2)).toEqual(['Income', 'Total Income']);
  });
});

describe('Income Breakdown’s groups', () => {
  it('are closed until pressed, the smallest categories as one Other that opens in turn', async () => {
    const { page } = await renderPage(`/reports/income-breakdown?${RANGE}`, manyCategories(9));
    const subs = () => page.querySelectorAll('.dd-ib-node-bar[data-kind="sub"]').length;
    const named = (name: string) =>
      [...page.querySelectorAll<SVGGElement>('.dd-ib-node')].find(
        (n) => n.querySelector('.dd-ib-node-name')?.textContent === name,
      )!;
    expect(subs()).toBe(0);
    await press(named('More'));
    // The group's seven largest, and Other for the two left.
    expect(subs()).toBe(8);
    const other = named('Other (2)');
    other.focus();
    await act(() => other.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(subs()).toBe(9);
    expect(document.activeElement).toBe(named('More'));
    await pressEscape();
    expect(subs()).toBe(0);
  });
});
