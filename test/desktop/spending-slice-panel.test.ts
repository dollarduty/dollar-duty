// @vitest-environment happy-dom
// The Spending Breakdown's selected slice lists its transactions in the ranked list's panel beside the ring, with the
// slice's figure and total line, category only where it is not implied, and a way back to the list. Its rows open the
// transaction in its account's register, selected.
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
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';
import { DESKTOP } from '../support/fixture';
import { desktopVersion, GROCERIES, sampleBudget } from '../support/sample-budget';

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

async function renderSpending(initial: ReportState = {}, io = sampleBudget()) {
  const { budget, device, choices, view, open } = await openBudget(io);
  function Host() {
    const [state, setState] = useState<ReportState>(initial);
    const go = (next: Partial<ReportState>) => setState((s) => ({ ...s, ...next }));
    return createElement(SpendingReport, { state, choices, filter: FILTER, filters: null, exporter: null, go });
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
    expect(panel()).toBeNull();

    const click = () => new MouseEvent('click', { bubbles: true });
    const groceries = open
      .report('income-expense', FILTER)!
      .rows.flatMap((r) => r.children)
      .find((r) => r.key === GROCERIES)!;
    const flow = page.querySelector(`.dd-ib-link[data-link$="->${node('Groceries').dataset.node}"]`)!;
    await act(() => flow.dispatchEvent(click()));
    expect(panel()!.querySelector('h2')?.textContent).toBe('Groceries');
    expect(panel()!.querySelector('.dd-spend-tx-total')?.textContent).toBe(view.currency.format(-groceries.total));
    expect(panel()!.querySelectorAll('.dd-spend-tx-row')).toHaveLength(3);
    expect(node('Groceries').getAttribute('aria-pressed')).toBe('true');
    await act(() => flow.dispatchEvent(click()));
    expect(panel()).toBeNull();

    await act(() => node('Groceries').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(panel()).not.toBeNull();
    await act(() => panel()!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click());
    expect(panel()).toBeNull();

    await act(() => node('Groceries').dispatchEvent(click()));
    await act(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(panel()).toBeNull();

    // Budget is every flow at once: it lists nothing.
    expect(node('Budget').getAttribute('role')).toBeNull();
    await act(() => node('Budget').dispatchEvent(click()));
    expect(panel()).toBeNull();
  });
});
