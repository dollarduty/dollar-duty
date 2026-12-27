// @vitest-environment happy-dom
// Tapping Age of Money in the phone's Assign Money sheet shows its Date of Money: today less the age, in the budget's date format.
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

const tap = (el: Element | null | undefined) => act(() => (el as HTMLElement).click());

describe('Date of Money on the phone', () => {
  it('shows today less Age of Money when the Age of Money row is tapped', async () => {
    const plan = mountPlan({
      categories: [category('A1', 'Bills', 'Rent')],
      months: [monthOf('2026-10', { A1: [10_000, 0, 10_000] }, { availableToBudget: 540, ageOfMoney: 17 })],
    });
    open.push(plan);
    await tap(plan.root.querySelector('.budget-page:not([inert]) .atb'));
    const row = [...document.querySelectorAll('.assign-summary button.ios-row')].find((r) =>
      r.textContent?.includes('Age of Money'),
    ) as HTMLButtonElement;
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('.assign-summary')!.textContent).not.toContain('Date of Money');
    await tap(row);
    expect(row.getAttribute('aria-expanded')).toBe('true');
    const dateRow = [...document.querySelectorAll('.assign-summary .summary-row')].find((r) =>
      r.textContent?.includes('Date of Money'),
    );
    expect(dateRow?.textContent).toBe('Date of Money10/01/2026');
    await tap(row);
    expect(document.querySelector('.assign-summary')!.textContent).not.toContain('Date of Money');
  });
});
