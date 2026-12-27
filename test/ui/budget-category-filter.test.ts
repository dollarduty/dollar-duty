// @vitest-environment happy-dom
// The Budget tab's category filter (Toolkit for YNAB's Add Category Filter): typing filters rows by name, a master
// group stays when one of its children matches, a shut group opens while searching, Escape clears, and the words and
// way back match desktop's Budget search. Search only chooses rows, never a group's totals.
import { act } from '../support/render';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { category, mountPlan, monthOf } from '../support/plan';
import { clearPhone } from '../support/provider';
import { currencyOf } from '../../src/engine/core/currency';
import { visibleGroups } from '../../src/ui/tabs/budget/budget-view';

const data = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  },
});

let open: ReturnType<typeof mountPlan>[] = [];
const mount = (...args: Parameters<typeof mountPlan>) => open[open.push(mountPlan(...args)) - 1];
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 18) }));
afterEach(() => {
  for (const m of open) m.unmount();
  open = [];
  data.clear();
  clearPhone();
  vi.useRealTimers();
});

/** Typing one value into the search field, as the browser does. */
async function type(input: HTMLInputElement, value: string) {
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const categories = [
  category('A1', 'Bills', 'Rent'),
  category('A2', 'Bills', 'Power'),
  category('A3', 'Fun', 'Movies'),
  category('A4', 'Fun', 'Books'),
];
const rows = { A1: [0, 0, 0], A2: [0, 0, 0], A3: [0, 0, 0], A4: [0, 0, 0] } as {
  [id: string]: [number, number, number];
};
const searchField = (root: HTMLElement) => root.querySelector<HTMLInputElement>('.budget-search input[type="search"]')!;

describe('the phone Budget category filter', () => {
  it('filters categories by name and keeps the master group of a matching child', async () => {
    const plan = mount({ categories, months: [monthOf('2026-10', rows)] });
    const input = searchField(plan.root);
    await type(input, 'rent');
    expect(plan.groups()).toEqual([['Bills', ['Rent']]]);

    // A group's own name finds all of its categories.
    await type(input, 'fun');
    expect(plan.groups()).toEqual([['Fun', ['Movies', 'Books']]]);

    await type(input, 'zzq');
    expect(plan.groups()).toEqual([]);
  });

  it('opens a shut group while searching, then puts it back as it was', async () => {
    const plan = mount({ categories, months: [monthOf('2026-10', rows)], collapsed: ['Bills'] });
    const group = () => plan.root.querySelector('.budget-page:not([inert]) section .cat-group')!;
    expect(group().getAttribute('aria-expanded')).toBe('false');
    await type(searchField(plan.root), 'rent');
    expect(plan.groups()).toEqual([['Bills', ['Rent']]]);
    expect(group().getAttribute('aria-expanded')).toBe('true');
    await type(searchField(plan.root), '');
    expect(group().getAttribute('aria-expanded')).toBe('false');
  });

  it('Escape clears what is typed and brings every category back', async () => {
    const plan = mount({ categories, months: [monthOf('2026-10', rows)] });
    const input = searchField(plan.root);
    await type(input, 'rent');
    expect(plan.groups()).toEqual([['Bills', ['Rent']]]);
    await act(
      () => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })),
    );
    expect(input.value).toBe('');
    expect(plan.groups()).toEqual([
      ['Bills', ['Rent', 'Power']],
      ['Fun', ['Movies', 'Books']],
    ]);
  });

  it('says what it shows and offers the way back; with no match it says why', async () => {
    const plan = mount({ categories, months: [monthOf('2026-10', rows)] });
    const input = searchField(plan.root);
    await type(input, 'rent');
    const note = plan.root.querySelector('.filter-note')!;
    expect(note.textContent).toContain('Showing 1 category matching “rent”.');
    await act(() => (note.querySelector('button') as HTMLButtonElement).click());
    expect(input.value).toBe('');
    expect(plan.groups()).toHaveLength(2);

    await type(input, 'zzq');
    const empty = plan.root.querySelector('.ios-empty')!;
    expect(empty.textContent).toContain('No categories match.');
    expect(empty.textContent).toContain('Nothing in the budget matches “zzq”.');
    await act(() => (empty.querySelector('button') as HTMLButtonElement).click());
    expect(plan.groups()).toHaveLength(2);
  });

  it('never changes a group’s totals', async () => {
    const plan = mount({ categories, months: [monthOf('2026-10', rows)] });
    const totals = () =>
      [...plan.root.querySelectorAll('.budget-page:not([inert]) .cat-group')].map((h) => h.textContent);
    const before = totals();
    await type(searchField(plan.root), 'rent');
    expect(plan.groups()).toEqual([['Bills', ['Rent']]]);
    expect(totals()).toEqual([before[0]]);
  });
});

describe('visibleGroups with a search', () => {
  it('keeps matching children and their group, with the group’s whole totals', () => {
    const usd = currencyOf('en_US', 'USD', 'en_US');
    const shown = visibleGroups(
      [
        [
          'Bills',
          [
            { id: 'rent', name: 'Rent' },
            { id: 'power', name: 'Power' },
          ],
        ],
        ['Fun', [{ id: 'games', name: 'Games' }]],
      ],
      { rent: [10, 0, 10], power: [20, 0, 20], games: [5, 0, 5] },
      'all',
      usd,
      undefined,
      {},
      undefined,
      'rent',
    );
    expect(shown.map((g) => [g.group, g.rows.map((r) => r.c.id)])).toEqual([['Bills', ['rent']]]);
    expect(shown[0].available).toBe(30);
  });
});
