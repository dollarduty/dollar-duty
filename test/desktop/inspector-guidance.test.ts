// @vitest-environment happy-dom
// The inspector's guidance on new YNAB's rules: percent funded beside a short target's figures, the button that assigns
// what Auto-Assign's Underfunded would, Available after upcoming, and later months' assignments with nothing picked. And
// its target editor's questions, in order, and the sentence that says what they make.
// Made-up fixture figures only.
import '../support/dom';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '../support/render';
import { Inspector } from '../../src/desktop/budget/Inspector';
import { DesktopProvider } from '../../src/desktop/data/context';
import type { Budgets, BudgetView } from '../../src/engine/budget/session';
import type { Month } from '../../src/engine/budget/model';
import { currencyOf } from '../../src/engine/core/currency';
import type { Device } from '../../src/engine/prefs/device';

const usd = currencyOf('en_US', 'USD', 'en_US');
const category = { id: 'food', name: 'Food', group: 'Everyday', income: false };
const month = (name: string, budgeted: number, more: Partial<Month> = {}) =>
  ({
    month: name,
    budgeted,
    outflows: 0,
    remaining: 0,
    categories: { food: [budgeted, 0, 0] },
    scheduled: {},
    upcoming: {},
    ...more,
  }) as unknown as Month;
const now = month('2026-12', 27, {
  categories: { food: [27, -0.5, 26.5] },
  upcoming: { food: -40 },
  bills: { food: { due: 40, short: 13.5 } },
  targets: {
    food: {
      state: 'underfunded',
      percent: 60,
      need: 45,
      asks: 45,
      over: 0,
      funded: 27,
      left: 18,
      underfunded: 18,
      due: 'month',
      day: null,
    },
  },
});

let host: HTMLElement | undefined;
afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
});

async function show(
  picked: string[],
  options: {
    shown?: Month;
    months?: Month[];
    rules?: string;
    accounts?: unknown[];
    cat?: typeof category;
    targets?: object;
  } = {},
) {
  const shown = options.shown ?? options.months?.[0] ?? now;
  const { months = [shown], rules = 'nynab', accounts = [], cat = category } = options;
  const { targets = { food: { type: 'NEED', amount: 45, every: 'month' } } } = options;
  const view = {
    rules,
    currency: usd,
    today: '2026-12-10',
    months,
    groups: [{ id: 'g', name: 'Everyday', categories: [cat] }],
    hiddenCategories: [],
    categories: [cat],
    accounts,
    hiddenAccounts: [],
    targets,
  } as unknown as BudgetView;
  const change = vi.fn();
  const setTarget = vi.fn();
  const open = { view: () => view, change, setTarget };
  const budgets = { watch: () => () => {}, opened: () => open } as unknown as Budgets;
  host = document.createElement('div');
  document.body.append(host);
  const inspector = createElement(Inspector, { month: shown, picked, asked: 0, onPick: () => {}, onClose: () => {} });
  await act(() =>
    render(createElement(DesktopProvider, { budgets, device: {} as Device, children: inspector }), host!),
  );
  return { change, setTarget, text: () => host!.textContent ?? '' };
}

const buttonSaying = (words: string) => [...host!.querySelectorAll('button')].find((b) => b.textContent === words);

describe('a short target', () => {
  it('says how far funded it is, and assigns exactly the underfunded amount', async () => {
    const { change, text } = await show(['food']);
    expect(text()).toContain('60% funded');
    const assign = buttonSaying('Assign $18.00 more this month');
    expect(assign).toBeDefined();
    await act(() => assign!.click());
    expect(change).toHaveBeenCalledTimes(1);
    expect(change.mock.calls[0][0]).toEqual({ autoAssign: 'underfunded', month: '2026-12', assign: { food: 45 } });
  });
  it('is left as it was on YNAB4’s rules', async () => {
    const { text } = await show(['food'], { rules: 'ynab4' });
    expect(text()).not.toContain('60% funded');
    expect(text()).not.toContain('more this month');
    expect(text()).not.toContain('Available after upcoming');
  });
});

describe('the target editor', () => {
  it('asks how often on a switch, then how much, by when and what next, and says the target it saves', async () => {
    const { setTarget } = await show(['food'], { shown: month('2026-12', 27), targets: {} });
    await act(() => buttonSaying('Create target')!.click());
    const form = host!.querySelector<HTMLFormElement>('form')!;
    const often = () =>
      [...form.querySelectorAll('[aria-label="How often"] button')].map(
        (b) => `${b.textContent} ${b.getAttribute('aria-pressed')}`,
      );
    const asked = () => [...form.querySelectorAll('.dd-insp-field > span')].map((s) => s.textContent);
    const sum = () => form.querySelector('.dd-target-sum')?.textContent;
    expect(often()).toEqual(['Weekly false', 'Monthly true', 'Yearly false', 'Custom false']);
    expect(asked()).toEqual(['I need', 'By', 'Due month', 'Next month I want to']);
    expect(sum()).toBeUndefined();
    const field = form.querySelector<HTMLInputElement>('input[aria-label="Amount"]')!;
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '150');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(sum()).toBe('Set aside another $150.00 each month');
    // The rarer kinds are under Custom, whose first still needs its due month: nothing to save yet, so nothing said.
    await act(() => buttonSaying('Custom')!.click());
    expect(often()).toEqual(['Weekly false', 'Monthly false', 'Yearly false', 'Custom true']);
    expect(asked()).toEqual(['Kind of target', 'I need', 'Every', 'By', 'Next due', 'Next time I want to']);
    expect(sum()).toBeUndefined();
    await act(() => buttonSaying('Weekly')!.click());
    expect(sum()).toBe('Set aside another $150.00 each week, by Sunday');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(setTarget).toHaveBeenCalledWith('food', expect.objectContaining({ type: 'NEED', amount: 150, cadence: 2 }));
  });
});

describe('scheduled bills', () => {
  it('says what Available will be after them', async () => {
    await show(['food']);
    expect(host!.textContent).toContain('Available after upcoming−$13.50');
  });
  it('says nothing with nothing upcoming', async () => {
    const { text } = await show(['food'], { shown: month('2026-12', 27) });
    expect(text()).not.toContain('Available after upcoming');
  });
});

describe('overspent', () => {
  const over = (kind: 'cash' | 'credit') => month('2026-12', 10, { categories: { food: [10, -15, -5, kind] } });
  it('says what cash overspending does', async () => {
    const { text } = await show(['food'], { shown: over('cash') });
    expect(text()).toContain('comes off next month’s Ready to Assign');
  });
  it('says credit overspending becomes card debt', async () => {
    const { text } = await show(['food'], { shown: over('credit') });
    expect(text()).toContain('it becomes card debt');
    expect(text()).not.toContain('Ready to Assign.');
  });
});

describe('assigned in future months', () => {
  const later = [now, month('2027-01', 100), month('2027-02', 0), month('2027-03', 25.5)];
  it('lists the later months that have something, and their total', async () => {
    const { text } = await show([], { months: later });
    expect(text()).toContain('Assigned in Future Months');
    expect(text()).toContain('January 2027$100.00');
    expect(text()).toContain('March 2027$25.50');
    expect(text()).not.toContain('February 2027');
    expect(text()).toContain('Total$125.50');
  });
  it('is not shown with nothing assigned later', async () => {
    const { text } = await show([], { months: [now, month('2027-01', 0)] });
    expect(text()).not.toContain('Assigned in Future Months');
  });
});

describe('a card’s payment category', () => {
  it('is offered what was assigned and paid last month and on average, in YNAB’s words', async () => {
    const id = 'Category/PreYNABDebt/visa';
    const cell = (name: string, budgeted: number, more: Partial<Month> = {}) =>
      month(name, budgeted, { categories: { [id]: [budgeted, 0, 0] }, ...more } as Partial<Month>);
    const months = [cell('2026-11', 30, { paid: { [id]: 25 } } as Partial<Month>), cell('2026-12', 0)];
    const { text } = await show([id], {
      shown: months[1],
      months,
      cat: { id, name: 'Visa', group: 'Credit Card Payments', income: false },
      accounts: [
        { id: 'visa', name: 'Visa', type: 'CreditCard', onBudget: true, balance: -80, transactions: [], more: false },
      ],
    });
    for (const words of [
      'Assigned Last Month$30.00',
      'Paid Last Month$25.00',
      'Average Assigned$30.00',
      'Average Paid$25.00',
    ])
      expect(text()).toContain(words);
    expect(text()).not.toContain('Spent Last Month');
  });
});
