// @vitest-environment happy-dom
// New YNAB's targets on the phone, in desktop's words: a short target ambers a category's pill and says what it needs
// under its bar; the Views sheet offers Underfunded, Overfunded and Snoozed only to a budget with targets; and a
// category's screen shows its target and makes, edits and removes one through the budget (setTarget).
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Month, Target, TargetProgress } from '../../src/engine/budget/model';
import { FilterSheet } from '../../src/ui/tabs/budget/budget-chrome';
import { CategoryRow } from '../../src/ui/tabs/budget/category-list';
import { CategoryTransactionsSheet } from '../../src/ui/tabs/budget/category-transactions-sheet';
import { category, currency, monthOf } from '../support/plan';
import { clearPhone, withBudget } from '../support/provider';

let root: HTMLElement | null = null;
afterEach(() => {
  if (root) render(null, root);
  root?.remove();
  root = null;
  for (const s of document.querySelectorAll('ios-sheet')) s.remove();
  clearPhone();
});
const mountEl = (el: ReturnType<typeof createElement>) => {
  root = document.createElement('div');
  document.body.append(root);
  render(withBudget(el), root);
  return root;
};
const text = (el: Element | null) => el?.textContent?.replace(/[\s⁨⁩]+/g, ' ').trim();
const short = (underfunded: number): TargetProgress => ({
  need: 50,
  asks: 50,
  over: 0,
  underfunded,
  funded: 50 - underfunded,
  left: underfunded,
  percent: 40,
  state: underfunded > 0 ? 'underfunded' : 'funded',
  due: 'month',
  day: 30,
});
const amount = (n: number) => ({ full: currency.format(n), whole: null });

describe('a category row with a target', () => {
  const row = (target?: TargetProgress, available = 20) =>
    mountEl(
      createElement(CategoryRow, {
        name: 'Fun',
        v: [20, 0, available],
        amount,
        currency,
        bar: true,
        target,
        editing: null,
        pending: false,
        onTap: () => {},
      }),
    );

  it('ambers its pill and says what the month still needs, while the target is short', () => {
    const el = row(short(30));
    expect(el.querySelector('.avail')?.classList.contains('under')).toBe(true);
    expect(text(el.querySelector('.cat-bar-caption'))).toBe('$30.00 more needed by the 30th');
  });

  it('is as before once the target is met, or when it has none', () => {
    for (const el of [row(short(0)), row(undefined)]) {
      expect(el.querySelector('.avail')?.classList.contains('under')).toBe(false);
      root?.remove();
    }
  });

  it('draws its bar as desktop does: yellow while short, with what the month still needs outlined, and the weeks marked off', () => {
    const el = row({ ...short(30), week: 10 });
    const bar = el.querySelector('.cat-bar')!;
    expect(bar.classList.contains('t-short')).toBe(true);
    expect(
      [...bar.children].map((c) => [
        c.className,
        (c as HTMLElement).style.flexGrow || (c as HTMLElement).style.insetInlineStart,
      ]),
    ).toEqual([
      ['cat-bar-available', '20'],
      ['cat-bar-needed', '30'],
      ['cat-bar-tick', '20%'],
      ['cat-bar-tick', '40%'],
      ['cat-bar-tick', '60%'],
      ['cat-bar-tick', '80%'],
    ]);
    expect(text({ textContent: bar.getAttribute('aria-label') } as Element)).toBe(
      '$20.00 left · $30.00 needed by the 30th',
    );
  });

  it('keeps an overspent pill red', () => {
    expect(row(short(30), -5).querySelector('.avail')?.classList.contains('under')).toBe(false);
  });
});

describe('the Views sheet', () => {
  const labels = (targets: boolean) =>
    [
      ...mountEl(
        createElement(FilterSheet, { open: true, filter: 'all', targets, onPick: () => {}, onClose: () => {} }),
      ).querySelectorAll('.views-row .ios-row-label'),
    ].map(text);
  it('offers the target filters only to a budget with targets', () => {
    expect(labels(false)).not.toContain('Underfunded');
    root?.remove();
    expect(labels(true)).toEqual(expect.arrayContaining(['Underfunded', 'Overfunded', 'Snoozed']));
  });
});

describe('a category’s screen', () => {
  const monthly: Target = {
    type: 'NEED',
    amount: 45,
    cadence: 1,
    cadenceFrequency: 1,
    day: null,
    wholeAmount: true,
    targetMonth: null,
    created: '2026-10-01',
    snoozed: null,
  };
  function screen(target?: Target, startOnTarget = false) {
    const setTarget = vi.fn(async () => {});
    const months: Month[] = [
      { ...monthOf('2026-10', { C1: [1500, 0, 1500] }), targets: target ? { C1: short(30) } : {} },
    ];
    const budget = { activity: () => ({ rows: [], amounts: {}, moved: [], total: 0 }), setTarget };
    const el = mountEl(
      createElement(CategoryTransactionsSheet, {
        budget,
        view: { currency, months, targets: target ? { C1: target } : {}, today: '2026-10-15' },
        month: '2026-10',
        category: category('C1', 'Fun', 'Fun'),
        startOnTarget,
        onChange: () => undefined,
        onClose: () => {},
      }),
    );
    return { el, setTarget };
  }
  // By what a screen reader hears: the target ring's percent is hidden from it.
  const heard = (b: Element) => {
    const copy = b.cloneNode(true) as Element;
    for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
    return text(copy);
  };
  const button = (el: Element, words: string) =>
    [...el.querySelectorAll('button')].find(
      (b) => heard(b) === words || heard(b)?.startsWith(words),
    ) as HTMLButtonElement;

  it('says what its target asks and what the month still needs', () => {
    const { el } = screen(monthly);
    expect(text(el.querySelector('.ios-row-title'))).toBe('Set aside another $45.00 each month');
    expect(text(el.querySelector('.ios-row-subtitle'))).toBe('$30.00 more needed');
  });

  it('makes a target from its page, through the budget', async () => {
    const { el, setTarget } = screen(undefined, true);
    expect(el.querySelector('ios-page[heading="Create Target"]')).not.toBeNull();
    const field = el.querySelector<HTMLInputElement>('input[aria-label="Amount"]');
    if (!field) throw new Error('no amount field');
    await act(async () => {
      field.value = '60';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => button(el, 'Save Target').click());
    expect(setTarget).toHaveBeenCalledWith('C1', { ...monthly, amount: 60, created: '2026-10-15' });
  });

  it('asks how often on a switch, then how much, by when and what next, and says the target it would save', async () => {
    const { el } = screen(undefined, true);
    const page = el.querySelector('ios-page[heading="Create Target"]')!;
    const often = () =>
      [...page.querySelectorAll('[aria-label="How Often"] [role="radio"]')].map(
        (b) => `${text(b)} ${b.getAttribute('aria-checked')}`,
      );
    const asked = () => [...page.querySelectorAll('.ios-row-label')].map(text);
    const sum = () => text(page.querySelector('.target-sum'));
    expect(often()).toEqual(['Weekly false', 'Monthly true', 'Yearly false', 'Custom false']);
    expect(asked()).toEqual(['I Need', 'By', 'Next Month']);
    expect(sum()).toBeUndefined();
    const field = page.querySelector<HTMLInputElement>('input[aria-label="Amount"]')!;
    await act(async () => {
      field.value = '60';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(sum()).toBe('Set aside another $60.00 each month');
    await act(async () => button(page, 'Weekly').click());
    expect(asked()).toEqual(['I Need', 'By', 'Next Week']);
    expect(sum()).toBe('Set aside another $60.00 each week, by Sunday');
    // The rarer kinds are under Custom, whose first still needs its due month: nothing to save yet, so nothing said.
    await act(async () => button(page, 'Custom').click());
    expect(often()).toEqual(['Weekly false', 'Monthly false', 'Yearly false', 'Custom true']);
    expect(asked()).toEqual(['Kind', 'I Need', 'Every', 'By', 'Next Due', 'Next Time']);
    expect(sum()).toBeUndefined();
  });

  it('asks a yearly target only which month, and saves the next one', async () => {
    const { el, setTarget } = screen(undefined, true);
    const page = () => el.querySelector('ios-page[heading="Create Target"]')!;
    await act(async () => button(page(), 'Yearly').click());
    expect([...page().querySelectorAll('.ios-row-label')].map(text)).toEqual([
      'I Need',
      'By',
      'Due Month',
      'Next Year',
    ]);
    const field = page().querySelector<HTMLInputElement>('input[aria-label="Amount"]')!;
    await act(async () => {
      field.value = '1200';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const select = page().querySelector<HTMLSelectElement>('select[aria-label="Due Month"]')!;
    expect([...select.options].map((o) => o.textContent)).toEqual([
      'Choose',
      'October',
      'November',
      'December',
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
    ]);
    const march = [...select.options].findIndex((o) => o.textContent === 'March');
    expect(march).toBeGreaterThan(-1);
    await act(async () => {
      select.value = String(march);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(text(page().querySelector('.target-sum'))).toBe('Set aside another $1,200.00 each year, next by March 2027');
    await act(async () => button(page(), 'Save Target').click());
    expect(setTarget).toHaveBeenCalledWith(
      'C1',
      expect.objectContaining({ cadence: 13, targetMonth: '2027-03', amount: 1200 }),
    );
  });

  it('leaves a due month that was shown for a yearly target behind when switched back to monthly', async () => {
    const { el, setTarget } = screen(undefined, true);
    const page = () => el.querySelector('ios-page[heading="Create Target"]')!;
    await act(async () => button(page(), 'Yearly').click());
    const field = page().querySelector<HTMLInputElement>('input[aria-label="Amount"]')!;
    await act(async () => {
      field.value = '60';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const select = page().querySelector<HTMLSelectElement>('select[aria-label="Due Month"]')!;
    const march = [...select.options].findIndex((o) => o.textContent === 'March');
    await act(async () => {
      select.value = String(march);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => button(page(), 'Monthly').click());
    expect([...page().querySelectorAll('.ios-row-label')].map(text)).toEqual(['I Need', 'By', 'Next Month']);
    await act(async () => button(page(), 'Save Target').click());
    expect(setTarget).toHaveBeenCalledWith(
      'C1',
      expect.objectContaining({ cadence: 1, targetMonth: null, amount: 60 }),
    );
  });

  it('keeps a monthly target’s due month shown when it already has one', () => {
    const withDue: Target = { ...monthly, targetMonth: '2027-02' };
    const { el } = screen(withDue, true);
    const page = el.querySelector('ios-page[heading="Edit Target"]')!;
    expect([...page.querySelectorAll('.ios-row-label')].map(text)).toEqual(['I Need', 'By', 'Due Month', 'Next Month']);
    const select = page.querySelector<HTMLSelectElement>('select[aria-label="Due Month"]')!;
    expect(select.options[Number(select.value)]?.textContent).toBe('February 2027');
  });

  it('says what is missing instead of saving half a target', async () => {
    const { el, setTarget } = screen(undefined, true);
    await act(async () => button(el, 'Save Target').click());
    expect(setTarget).not.toHaveBeenCalled();
    expect(text(el.querySelector('[role="alert"]'))).toBe('Type how much the target needs.');
  });

  it('snoozes a target for the month', async () => {
    const { el, setTarget } = screen(monthly);
    await act(async () => button(el, 'Set aside another').click());
    await act(async () => button(el, 'Snooze for').click());
    expect(setTarget).toHaveBeenCalledWith('C1', { ...monthly, snoozed: '2026-10' });
  });
});
