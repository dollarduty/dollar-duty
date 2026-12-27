// @vitest-environment happy-dom
// The Cover bar under Available to Budget: shown for a month with overspent categories (hidden ones too), its count and
// list, and picking one to cover in Move Money, from Ready to Assign as far as it goes.
import '../support/dom';
import { act } from '../support/render';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { overspentCategories } from '../../src/ui/tabs/budget/budget-view';
import { category, money, mountPlan, monthOf } from '../support/plan';
import { clearPhone } from '../support/provider';

let open: ReturnType<typeof mountPlan>[] = [];
const mount = (...args: Parameters<typeof mountPlan>) => open[open.push(mountPlan(...args)) - 1];
beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 9, 18) }));
afterEach(() => {
  for (const m of open) m.unmount();
  open = [];
  clearPhone();
  vi.useRealTimers();
});

const text = (el: Element | null | undefined) => el?.textContent?.replace(/[\u2066-\u2069\s]+/g, ' ').trim();
const frames = () => act(() => new Promise((r) => setTimeout(r, 80)));
const page = (plan: ReturnType<typeof mountPlan>) => plan.root.querySelector<HTMLElement>('.budget-page:not([inert])')!;
const cover = (plan: ReturnType<typeof mountPlan>) => page(plan).querySelector<HTMLElement>('.cover-bar');

const food = category('A', 'Fun', 'Food');
const fuel = category('B', 'Fun', 'Fuel');
const old = category('H', 'Hidden Categories', 'Old');

function october(rows: Parameters<typeof monthOf>[1], extra?: Parameters<typeof monthOf>[2]) {
  return monthOf('2026-10', rows, { availableToBudget: 9252, ...extra });
}

describe('overspentCategories', () => {
  it('lists the month’s overspent categories in budget order, hidden ones last, marking credit overspending', () => {
    const income = { ...category('I', 'Income', 'Inflow'), income: true };
    const books = category('C', 'Fun', 'Books');
    const month = october({
      A: [0, -4000, -4000, 'credit'],
      B: [0, 0, 0],
      C: [0, -500, -500],
      I: [0, 5000, 5000],
      H: [0, -100, -100],
    });
    const rows = overspentCategories([income, food, fuel, books], month.categories, [old]);
    expect(rows.map(({ c, credit }) => [c.name, credit])).toEqual([
      ['Food', true],
      ['Books', false],
      ['Old', false],
    ]);
  });
});

describe('the Cover bar', () => {
  it('sits right under Available to Budget with the count, and opens the overspent categories', async () => {
    const plan = mount({
      categories: [food, fuel],
      months: [october({ A: [0, -4000, -4000, 'credit'], B: [0, -2800, -2800] })],
    });
    const atb = page(plan).querySelector('.atb')!;
    const bar = cover(plan)!;
    expect(atb.nextElementSibling).toBe(bar);
    expect(text(bar.querySelector('.cover-count'))).toBe('2');
    expect(text(bar.querySelector('.cover-label'))).toBe('Overspent categories');
    expect(text(bar.querySelector('.cover-action'))).toBe('Cover');

    await act(() => bar.click());
    const sheet = document.querySelector('.cover-sheet')!;
    expect(sheet).not.toBeNull();
    expect(text(sheet.querySelector('.cover-sheet-title'))).toBe('Overspent Categories');
    expect(text(sheet.querySelector('.cover-sheet-sub'))).toBe('Select a category to cover its overspending');
    expect(
      [...sheet.querySelectorAll('.cover-row')].map((r) => [
        text(r.querySelector('.ios-row-label')),
        text(r.querySelector('.pick-amount')),
        r.querySelector('.pick-amount')!.className,
      ]),
    ).toEqual([
      ['Food', money(-4000), 'pick-amount neg credit'],
      ['Fuel', money(-2800), 'pick-amount neg'],
    ]);
    // Each figure has .money, so Hide Amounts blurs it as it blurs every other figure in the app.
    expect([...sheet.querySelectorAll('.cover-row .pick-amount .money')].map(text)).toEqual([
      money(-4000),
      money(-2800),
    ]);
  });

  it('is left off a month shown beside the live one while paging', async () => {
    const plan = mount({
      categories: [food],
      months: [monthOf('2026-09', { A: [0, -4000, -4000] }), october({ A: [0, 0, 0] })],
    });
    await frames();
    expect(plan.shown()).toBe('2026-10');
    expect(plan.pages()).toEqual(['before', 'shown']);
    const before = plan.root.querySelector<HTMLElement>('.budget-page.before')!;
    expect(before).not.toBeNull();
    expect(before.querySelector('.cat-name')?.textContent).toBe('Food');
    expect(before.querySelector('.cover-bar')).toBeNull();
  });

  it('is left off a month with nothing overspent, and names one category in the singular', async () => {
    const none = mount({ categories: [food, fuel], months: [october({ A: [5000, 0, 5000], B: [0, 0, 0] })] });
    expect(cover(none)).toBeNull();

    const one = mount({ categories: [food, fuel], months: [october({ A: [0, -4000, -4000], B: [0, 0, 0] })] });
    expect(text(cover(one)!.querySelector('.cover-count'))).toBe('1');
    expect(text(cover(one)!.querySelector('.cover-label'))).toBe('Overspent category');
  });

  it('counts a hidden overspent category and lists it', async () => {
    const plan = mount({
      categories: [food],
      hiddenCategories: [old],
      months: [october({ A: [0, 0, 0], H: [0, -100, -100] })],
    });
    expect(text(cover(plan)!.querySelector('.cover-label'))).toBe('Overspent category');
    await act(() => cover(plan)!.click());
    const rows = [...document.querySelectorAll('.cover-row')].map((r) => text(r.querySelector('.ios-row-label')));
    expect(rows).toEqual(['Old']);
  });

  it('picks a category to cover in Move Money, sending what Ready to Assign covers', async () => {
    const plan = mount({ categories: [food, fuel], months: [october({ A: [0, -4000, -4000], B: [3000, 0, 3000] })] });
    await act(() => cover(plan)!.click());
    const row = document.querySelector<HTMLElement>('.cover-row')!;
    await act(() => row.click());

    expect(document.querySelector('.cover-sheet')).toBeNull();
    expect(text(document.querySelector('.move-hero-title'))).toBe('Cover Overspending In');
    expect(text(document.querySelector('.move-hero-name'))).toBe('Food');
    expect(document.querySelector('.move-picker')?.getAttribute('aria-label')).toBe('Take from');

    const fromBudget = document.querySelector<HTMLElement>('.move-picker .ios-row');
    expect(text(fromBudget?.querySelector('.ios-row-label'))).toBe('Available to Budget');
    await act(() => fromBudget!.click());
    await act(() => document.querySelector<HTMLButtonElement>('.move-done')!.click());
    expect(plan.changes).toEqual([{ budget: 40, month: '2026-10', categoryId: 'A' }]);
  });
});
