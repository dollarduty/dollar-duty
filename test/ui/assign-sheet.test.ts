// @vitest-environment happy-dom
// The Available to Budget pill opens Assign Money: the month's figure, every category's budgeted amount, and a number
// pad that sends the same `budget` change the inline pad did.
import { act } from '../support/render';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { category, mountPlan, monthOf } from '../support/plan';
import { clearPhone } from '../support/provider';

// Node 26 has a localStorage global of its own that refuses to work without a file; the app only needs the web API.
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
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 18) }));
afterEach(() => {
  for (const m of open) m.unmount();
  open = [];
  data.clear();
  clearPhone();
  vi.useRealTimers();
});

function mount() {
  const plan = mountPlan({
    categories: [category('A1', 'Bills', 'Rent'), category('A2', 'Bills', 'Phone')],
    months: [monthOf('2026-10', { A1: [10_000, 0, 10_000], A2: [0, 0, 0] }, { availableToBudget: 540 })],
  });
  open.push(plan);
  return plan;
}
const tap = (el: Element | null | undefined) => act(() => (el as HTMLElement).click());

describe('Assign Money sheet', () => {
  it('opens from the pill, with the figure and every category', async () => {
    const plan = mount();
    expect(document.querySelector('.assign-sheet')).toBeNull();
    await tap(plan.root.querySelector('.atb'));
    const sheet = document.querySelector('.assign-sheet')!;
    expect(sheet).not.toBeNull();
    expect(sheet.querySelector('.assign-hero-amount')!.textContent).toBe('$540.00');
    expect([...sheet.querySelectorAll('.assign-row-name')].map((n) => n.textContent)).toEqual(['Rent', 'Phone']);
    expect(plan.root.querySelector('.atb-arrow')).not.toBeNull();
  });

  it('sends the typed amount as a budget change and puts the pad away', async () => {
    const plan = mount();
    await tap(plan.root.querySelector('.atb'));
    expect(document.querySelector('.assign-pad')).toBeNull();
    await tap([...document.querySelectorAll('.assign-row')].find((r) => r.textContent?.includes('Phone')));
    expect(document.querySelector('.assign-pad .key.done')!.textContent).toBe('Done');
    for (const key of ['1', '2', '5', '0', '0'])
      await tap(document.querySelector(`.assign-pad .key[aria-label="${key}"]`));
    expect(document.querySelector('.assign-row.on .assign-row-budget')!.textContent).toBe('$125.00');
    await tap(document.querySelector('.assign-pad .key.done'));
    expect(plan.changes).toEqual([{ budget: 125, month: '2026-10', categoryId: 'A2' }]);
    expect(document.querySelector('.assign-pad')).toBeNull();
  });

  it('fills last month’s assignment from the pad', async () => {
    const plan = mountPlan({
      categories: [category('A1', 'Bills', 'Rent')],
      months: [monthOf('2026-09', { A1: [40_000, -36_000, 4_000] }), monthOf('2026-10', { A1: [0, 0, 0] })],
    });
    open.push(plan);
    // The month beside it is laid out too, but only the shown one answers a tap.
    await tap(plan.root.querySelector('.budget-page:not([inert]) .atb'));
    await tap(document.querySelector('.assign-row'));
    await tap(document.querySelector('.assign-fill'));
    await tap(document.querySelector('.assign-pad .key.done'));
    expect(plan.changes).toEqual([{ budget: 400, month: '2026-10', categoryId: 'A1' }]);
  });

  it('draws card overspending in the amber pill and says it is owed on the card, as the Budget tab does', async () => {
    const plan = mountPlan({
      categories: [category('A1', 'Fun', 'Cinema'), category('A2', 'Fun', 'Books')],
      months: [monthOf('2026-10', { A1: [0, -2_000, -2_000, 'credit'], A2: [0, -500, -500] })],
    });
    open.push(plan);
    // The Budget tab's bar under each row, in the same colours as the pills.
    const bar = (name: string) =>
      [...plan.root.querySelectorAll('.cat-row')]
        .find((r) => r.textContent?.includes(name))!
        .querySelector('.cat-bar')!;
    expect(bar('Cinema').className).toContain('over credit');
    expect(bar('Books').className).not.toContain('credit');
    await tap(plan.root.querySelector('.atb'));
    const pill = (name: string) =>
      [...document.querySelectorAll('.assign-row')]
        .find((r) => r.textContent?.includes(name))!
        .querySelector('.avail')!;
    expect(pill('Cinema').classList.contains('credit')).toBe(true);
    expect(pill('Cinema').getAttribute('aria-label')).toBe('−$20.00, overspent on a credit card, owed on the card');
    expect(pill('Books').classList.contains('credit')).toBe(false);
    expect(pill('Books').getAttribute('aria-label')).toBeNull();
  });
});
