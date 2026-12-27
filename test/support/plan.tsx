// The Budget tab on a page, the way the app puts it there, with a budget made of whatever a test gives it.
import { act, render } from './render';
import { currencyOf } from '../../src/engine/core/currency';
import type { Category, CategoryMonth, Month } from '../../src/engine/budget/model';
import type { Change } from '../../src/engine/budget/changes';
import { BudgetTab } from '../../src/ui/tabs/budget/budget-tab';
import { phoneTabChoices, withBudget } from './provider';
import { thisDay } from './clock';

export const MONTH = '2026-10';
export const currency = currencyOf('en_US', null, 'en_US');
/** An amount as the screen writes it. */
export const money = (cents: number) => currency.format(cents / 100);

/** A month as the view gives it. Amounts are in cents. */
export function monthOf(
  month: string,
  rows: { [categoryId: string]: [number, number, number, CategoryMonth[3]?] },
  extra: Partial<Month> = {},
): Month {
  return {
    month,
    hasData: true,
    scheduled: {},
    upcoming: {},
    notBudgetedLastMonth: 0,
    overspentLastMonth: 0,
    income: 0,
    budgeted: Object.values(rows).reduce((sum, v) => sum + v[0], 0) / 100,
    outflows: Object.values(rows).reduce((sum, v) => sum + v[1], 0) / 100,
    remaining: Object.values(rows).reduce((sum, v) => sum + v[2], 0) / 100,
    availableToBudget: 0,
    categories: Object.fromEntries(
      Object.entries(rows).map(([id, [b, a, av, over]]) => [
        id,
        (over ? [b / 100, a / 100, av / 100, over] : [b / 100, a / 100, av / 100]) as CategoryMonth,
      ]),
    ),
    note: '',
    notes: {},
    waiting: [],
    ...extra,
  };
}

export const category = (id: string, group: string, name = `Category ${id}`): Category => ({
  id,
  name,
  group,
  income: false,
});

interface Options {
  categories: Category[];
  months: Month[];
  /** Categories desktop hid, shown in their own group (default none). */
  hiddenCategories?: Category[];
  /** What the phone remembers of the screen: progress bars, hidden amounts, the filter, the groups folded away. */
  prefs?: { bars?: boolean; hideAmounts?: boolean; filter?: string };
  collapsed?: string[];
  loaded?: boolean;
}

let mounted = 0;

/** The tab mounted on a page, and what it asked the app to do. */
export function mountPlan({ categories, months, hiddenCategories = [], prefs, collapsed, loaded = true }: Options) {
  const choices = phoneTabChoices();
  if (prefs)
    choices.set({
      ...choices.get(),
      bars: prefs.bars ?? false,
      hideAmounts: prefs.hideAmounts ?? false,
      filter: prefs.filter ?? 'all',
    });
  if (collapsed) choices.set({ ...choices.get(), collapsed });
  const asked = { changes: [] as Change[] };
  // Each tab has a budget of its own, as in the app, so what one remembers is not what the next shows.
  // The master categories, in the order their first category appears; their ids are made up from the names.
  const groups = [...new Set(categories.map((c) => c.group))].map((name) => ({
    id: `M-${name}`,
    name,
    debt: name === 'Pre-YNAB Debt',
    categories: categories.filter((c) => c.group === name),
  }));
  const view = {
    path: `/test/${++mounted}`,
    loaded,
    name: 'Test budget',
    status: { kind: 'ok' },
    months,
    categories,
    hiddenCategories,
    groups,
    currency,
    today: thisDay(),
  };
  function Host({ shown }: { shown: boolean }) {
    return shown ? (
      <BudgetTab
        view={view as never}
        onChange={(c) => {
          asked.changes.push(c);
          return undefined;
        }}
        onSettings={() => {}}
      />
    ) : null;
  }
  const root = document.createElement('div');
  document.body.append(root);
  render(withBudget(<Host shown />), root);
  return {
    root,
    /** The tab shown or put away while the page stays, as the app's tab bar does. */
    show: (shown: boolean) => act(() => render(withBudget(<Host shown={shown} />), root)),
    ...asked,
    /** The group headings and, under each, the names of the rows drawn. */
    groups: () =>
      [...root.querySelectorAll('.budget-page:not([inert]) section')].map(
        (s) =>
          [
            s.querySelector('.cat-group-title')!.textContent!,
            [...s.querySelectorAll('.cat-name')].map((n) => n.textContent!),
          ] as const,
      ),
    /** The month on show, and the months laid out beside it for a swipe. */
    shown: () => root.querySelector('.budget-pager')?.getAttribute('data-month') ?? null,
    pages: () =>
      [...root.querySelectorAll('.budget-page')].map((p) =>
        p.classList.contains('before') ? 'before' : p.classList.contains('after') ? 'after' : 'shown',
      ),
    unmount() {
      render(null, root);
      root.remove();
    },
  };
}
