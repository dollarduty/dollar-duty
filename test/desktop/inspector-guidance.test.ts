// @vitest-environment happy-dom
// The inspector's guidance on new YNAB's rules: percent funded beside a short target's figures, the button that assigns
// what Auto-Assign's Underfunded would, Available after upcoming, and later months' assignments with nothing picked. And
// its target editor's questions, in order.
// Made-up fixture figures only.
import '../support/dom';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '../support/render';
import { Inspector } from '../../src/desktop/budget/Inspector';
import { DesktopProvider } from '../../src/desktop/data/context';
import type { Budgets, BudgetView } from '../../src/engine/budget/session';
import type { Month, Target } from '../../src/engine/budget/model';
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
  // The cards folded are kept there.
  localStorage.clear();
});

async function show(
  picked: string[],
  options: {
    shown?: Month;
    months?: Month[];
    rules?: string;
    accounts?: unknown[];
    cat?: typeof category & { note?: string };
    cats?: (typeof category)[];
    targets?: object;
    inView?: { ids: string[]; name: string };
  } = {},
) {
  const shown = options.shown ?? options.months?.[0] ?? now;
  const { months = [shown], rules = 'nynab', accounts = [], cat = category, cats = [cat], inView } = options;
  const { targets = { food: { type: 'NEED', amount: 45, every: 'month' } } } = options;
  const view = {
    rules,
    currency: usd,
    today: '2026-12-10',
    months,
    groups: [{ id: 'g', name: 'Everyday', categories: cats }],
    hiddenCategories: [],
    categories: cats,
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
  const draw = (now: string[]) => {
    const props = { month: shown, picked: now, asked: 0, inView, onPick: () => {}, onClose: () => {} };
    const inspector = createElement(Inspector, props);
    return act(() =>
      render(createElement(DesktopProvider, { budgets, device: {} as Device, children: inspector }), host!),
    );
  };
  await draw(picked);
  return { change, setTarget, again: draw, text: () => host!.textContent ?? '' };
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

const card = (name: string) => host!.querySelector<HTMLElement>(`section[aria-label="${name}"]`);
const heading = (name: string) => card(name)?.querySelector<HTMLButtonElement>('h3 button');

/** Seven categories, each with a target short by its own amount: 1 to 7. */
const seven = Array.from({ length: 7 }, (_, i) => ({ ...category, id: `c${i}`, name: `Category ${i + 1}` }));
const allShort = month('2026-12', 0, {
  categories: Object.fromEntries(seven.map((c) => [c.id, [0, 0, 0]])),
  targets: Object.fromEntries(
    seven.map((c, i) => [c.id, { state: 'underfunded', asks: 10, underfunded: i + 1, percent: 0 }]),
  ),
} as unknown as Partial<Month>);

describe('with nothing picked', () => {
  it('has no line under the month’s name, which a picked category does', async () => {
    const under = () => [...host!.querySelectorAll('.dd-panel-head span')].map((s) => s.textContent);
    const { again } = await show([]);
    expect(under()).toEqual([]);
    await again(['food']);
    expect(under()).toEqual(['December 2026']);
  });
  it('lists the summary, Auto-Assign, the short categories, then future months', async () => {
    await show([], { months: [now, month('2027-01', 100)] });
    const cards = [...host!.querySelectorAll('.dd-insp-card')].map((c) => c.getAttribute('aria-label'));
    expect(cards).toEqual(['Summary', 'Auto-Assign', 'Categories still short', 'Assigned in Future Months']);
  });
  it('lists five short categories until Show all', async () => {
    await show([], { shown: allShort, cats: seven, targets: {} });
    const rows = () => card('Categories still short')!.querySelectorAll('.dd-insp-pick').length;
    expect(rows()).toBe(5);
    await act(() => buttonSaying('Show all 7')!.click());
    expect(rows()).toBe(7);
    await act(() => buttonSaying('Show fewer')!.click());
    expect(rows()).toBe(5);
  });
  it('puts what the targets ask in the summary', async () => {
    await show([], { shown: allShort, cats: seven, targets: {} });
    expect(card('Summary')!.textContent).toContain('Asked for by targets$70.00');
    expect(card('Summary')!.textContent).toContain('Still needed$28.00');
  });
  it('under a filter, counts and lists only what the filter does', async () => {
    await show([], { shown: allShort, cats: seven, targets: {}, inView: { ids: ['c1'], name: 'Snoozed' } });
    expect(card('Summary')!.textContent).toContain('Asked for by targets$10.00');
    expect(card('Summary')!.textContent).toContain('Still needed$2.00');
    expect(card('Categories still short')!.textContent).toContain('Category 2');
    expect(card('Categories still short')!.textContent).not.toContain('Category 1');
  });
});

describe('the cards', () => {
  it('say Total overspent only when something is', async () => {
    const { text } = await show(['food'], { shown: month('2026-12', 27) });
    expect(text()).not.toContain('Total overspent');
    await act(() => render(null, host!));
    host!.remove();
    const over = await show(['food'], { shown: month('2026-12', 10, { categories: { food: [10, -15, -5] } }) });
    expect(over.text()).toContain('Total overspent−$5.00');
  });
  it('show one category’s Available in its row’s pill, and a whole month’s plain', async () => {
    await show(['food']);
    expect(card('Summary')!.querySelector('.dd-avail')?.textContent).toBe('$26.50');
    await act(() => render(null, host!));
    host!.remove();
    await show([]);
    expect(heading('Summary')).toBeTruthy();
    expect(card('Summary')!.querySelector('.dd-avail')).toBeNull();
  });
  it('say a short amount once, above the main button', async () => {
    const short = { ...now.targets!.food, funded: 0, left: 45, underfunded: 45 };
    const { text } = await show(['food'], { shown: month('2026-12', 0, { targets: { food: short } }) });
    expect(text()).not.toContain('Needed this month');
    expect(text()).not.toContain('To go');
    expect(buttonSaying('Assign $45.00 more this month')!.className).toContain('k-btn-primary');
  });
  it('fold by their headings, a note’s too, and stay folded', async () => {
    const cat = { ...category, note: 'Ask about the discount' };
    await show(['food'], { cat });
    expect(heading('Note')!.getAttribute('aria-expanded')).toBe('true');
    // No state layer (kit.css): the heading never fills under the pointer or a press.
    expect(heading('Note')!.matches('.k-layer, .k-btn')).toBe(false);
    await act(() => heading('Note')!.click());
    expect(card('Note')!.textContent).toBe('Note');
    await act(() => render(null, host!));
    host!.remove();
    await show(['food'], { cat });
    expect(heading('Note')!.getAttribute('aria-expanded')).toBe('false');
    expect(card('Note')!.textContent).toBe('Note');
  });
  it('open a folded note card whose note is removed, so a note can still be added', async () => {
    const cat = { ...category, note: 'Ask about the discount' };
    const { again } = await show(['food'], { cat });
    await act(() => heading('Note')!.click());
    cat.note = '';
    await again(['food']);
    expect(card('Note')!.textContent).toBe('Add a note');
  });
  it('start from the top when something else is picked', async () => {
    const { again } = await show([]);
    const body = host!.querySelector<HTMLElement>('.dd-panel-body')!;
    body.scrollTop = 200;
    await again(['food']);
    expect(host!.querySelector('.dd-panel-body')).toBe(body);
    expect(body.scrollTop).toBe(0);
  });
});

describe('the target editor', () => {
  it('asks how often on a switch, then how much, by when and what next', async () => {
    const { setTarget } = await show(['food'], { shown: month('2026-12', 27), targets: {} });
    await act(() => buttonSaying('Create target')!.click());
    const form = host!.querySelector<HTMLFormElement>('form')!;
    const often = () =>
      [...form.querySelectorAll('[aria-label="How often"] button')].map(
        (b) => `${b.textContent} ${b.getAttribute('aria-pressed')}`,
      );
    const asked = () => [...form.querySelectorAll('.dd-insp-field > span')].map((s) => s.textContent);
    const sum = () => form.querySelector('.dd-target-sum')?.textContent;
    const words = () => form.textContent ?? '';
    expect(often()).toEqual(['Weekly false', 'Monthly true', 'Yearly false', 'Custom false']);
    expect(asked()).toEqual(['I need', 'By', 'Next month I want to']);
    expect(sum()).toBeUndefined();
    const field = form.querySelector<HTMLInputElement>('input[aria-label="Amount"]')!;
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '150');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(sum()).toBeUndefined();
    expect(words()).not.toContain('Set aside another $150.00 each month');
    // The rarer kinds are under Custom, whose first still needs its due month.
    await act(() => buttonSaying('Custom')!.click());
    expect(often()).toEqual(['Weekly false', 'Monthly false', 'Yearly false', 'Custom true']);
    expect(asked()).toEqual(['Kind of target', 'I need', 'Every', 'By', 'Next due', 'Next time I want to']);
    expect(sum()).toBeUndefined();
    await act(() => buttonSaying('Weekly')!.click());
    expect(sum()).toBeUndefined();
    expect(words()).not.toContain('Set aside another $150.00 each week');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(setTarget).toHaveBeenCalledWith('food', expect.objectContaining({ type: 'NEED', amount: 150, cadence: 2 }));
  });

  it('still shows a monthly target’s due month when it already has one', async () => {
    const monthlyDue: Target = {
      type: 'NEED',
      amount: 45,
      cadence: 1,
      cadenceFrequency: 1,
      day: null,
      wholeAmount: true,
      targetMonth: '2027-02',
      created: '2026-01-01',
      snoozed: null,
    };
    await show(['food'], { shown: month('2026-12', 27), targets: { food: monthlyDue } });
    await act(() => buttonSaying('Edit target')!.click());
    const form = host!.querySelector<HTMLFormElement>('form')!;
    expect([...form.querySelectorAll('.dd-insp-field > span')].map((s) => s.textContent)).toEqual([
      'I need',
      'By',
      'Due month',
      'Next month I want to',
    ]);
  });

  it('asks a yearly target only for its month, and saves no hidden month when switched to monthly', async () => {
    const yearly: Target = {
      type: 'NEED',
      amount: 45,
      cadence: 13,
      cadenceFrequency: 1,
      day: null,
      wholeAmount: true,
      targetMonth: '2027-03',
      created: '2026-01-01',
      snoozed: null,
    };
    const { setTarget } = await show(['food'], { shown: month('2026-12', 27), targets: { food: yearly } });
    await act(() => buttonSaying('Edit target')!.click());
    const asked = () =>
      [...host!.querySelector('form')!.querySelectorAll('.dd-insp-field > span')].map((s) => s.textContent);
    expect(asked()).toEqual(['I need', 'By', 'Due month', 'Next year I want to']);
    await act(() => buttonSaying('Monthly')!.click());
    expect(asked()).toEqual(['I need', 'By', 'Next month I want to']);
    const form = host!.querySelector<HTMLFormElement>('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(setTarget).toHaveBeenCalledWith('food', expect.objectContaining({ cadence: 1, targetMonth: null }));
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
