// @vitest-environment happy-dom
// What a phone category offers without touch and hold: its Details sheet leads to its note and its page in Edit
// Categories, and Move Money says what its dimmed Done waits for.
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Category, CategoryMonth } from '../../src/engine/budget/model';
import type { Change } from '../../src/engine/budget/changes';
import { MoveMoneySheet } from '../../src/ui/tabs/budget/budget-sheets';
import { installIos } from '../../src/ui/kit';
import { UNCATEGORIZED_CATEGORY } from '../../src/ui/tabs/budget/budget-view';
import { CategoryTransactionsSheet } from '../../src/ui/tabs/budget/category-transactions-sheet';
import { category, currency, monthOf } from '../support/plan';
import { clearPhone, withBudget } from '../support/provider';

let root: HTMLElement | null = null;
afterEach(() => {
  if (root) render(null, root);
  root?.remove();
  root = null;
  clearPhone();
});
const draw = (node: ReturnType<typeof createElement>) => {
  root ??= document.body.appendChild(document.createElement('div'));
  render(withBudget(node), root);
};
const text = (el: Element | null | undefined) => el?.textContent?.replace(/[\u2066-\u2069]/g, '').trim();
const tap = (label: string) => {
  const b = [...document.querySelectorAll<HTMLElement>('button')].find(
    (x) => text(x) === label || x.getAttribute('aria-label') === label,
  );
  if (!b) throw new Error(`no ${label}`);
  return act(() => b.click());
};

describe('a category’s Details sheet', () => {
  const food = category('A', 'Everyday', 'Food');
  const changes: Change[] = [];
  const details = (c: Category, of: Category[] = [c]) =>
    draw(
      createElement(CategoryTransactionsSheet, {
        budget: { activity: () => ({ rows: [], amounts: {}, moved: [], total: 0 }) },
        view: {
          currency,
          months: [monthOf('2026-10', { A: [10, 0, 10] })],
          groups: [{ id: 'M', name: 'Everyday', debt: false, categories: of }],
          hiddenCategories: [],
        },
        month: '2026-10',
        category: food,
        onChange: (change) => {
          changes.push(change);
          return undefined;
        },
        onClose: () => {},
      }),
    );
  const rows = () => [...document.querySelectorAll('.balance-sheet .ios-row')].map(text);

  it('adds a note', async () => {
    details(food);
    expect(rows()).toEqual(['Add Note', 'Edit Category']);
    await tap('Add Note');
    const box = document.querySelector<HTMLTextAreaElement>('.note-input')!;
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'Eat in');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await tap('Save');
    expect(changes).toEqual([{ categoryNote: 'A', note: 'Eat in' }]);
  });

  it('shows the note and name as they are now, and opens the category’s page', async () => {
    details(food, [{ ...food, name: 'Groceries', note: 'Eat in' }]);
    expect(rows()).toEqual(['Eat inEdit Note', 'Edit Category']);
    await tap('Edit Category');
    expect(document.querySelector('ios-page[heading="Groceries"]')).not.toBeNull();
  });

  it('offers neither for Uncategorized', () => {
    details(UNCATEGORIZED_CATEGORY, []);
    expect(rows()).toEqual([]);
  });
});

describe('Move Money', () => {
  const cats = [category('A', 'Everyday', 'Food'), category('B', 'Everyday', 'Fuel')];
  let moves: Change[] = [];
  const move = (balances: Record<string, CategoryMonth>, available = 0) => {
    moves = [];
    draw(
      createElement(MoveMoneySheet, {
        toBudget: { name: 'Ready to Assign', amount: available },
        lists: { categories: cats, currency },
        month: '2026-10',
        category: cats[0],
        categories: balances,
        money: (n) => currency.format(n),
        onMove: (c) => void moves.push(c),
        onClose: () => {},
      }),
    );
  };
  const missing = () => text(document.querySelector('.move-missing'));
  const picker = () => document.querySelector('.move-picker')?.getAttribute('aria-label');
  const pick = async (name = 'Fuel') => {
    const row = [...document.querySelectorAll<HTMLElement>('.move-picker button')].find((b) =>
      text(b)?.startsWith(name),
    );
    if (!row) throw new Error(`no ${name}`);
    await act(() => row.click());
  };

  it('says what Done waits for, and nothing once it can be tapped', async () => {
    move({ A: [50, 0, 50], B: [0, 0, 0] });
    expect(missing()).toBe('Select a category');
    await pick();
    expect(missing()).toBe('Enter an amount');
    await tap('Amount for Fuel');
    for (const key of ['9', '9', '0', '0']) await tap(key);
    expect(missing()).toBe('Food has only $50.00');
    for (let i = 0; i < 4; i++) await tap('back');
    expect(missing()).toBe('Enter an amount');
  });

  it('drags its list down alone: the sheet under it stays, and a short pull puts the list back', async () => {
    installIos();
    move({ A: [50, 0, 50], B: [0, 0, 0] });
    const dialog = document.querySelector('ios-sheet')!.shadowRoot!.querySelector('dialog')!;
    const drag = (dy: number) =>
      act(async () => {
        const grab = document.querySelector('.move-picker-grab')!;
        const send = (type: string, y: number) =>
          grab.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              composed: true,
              cancelable: true,
              pointerId: 1,
              isPrimary: true,
              button: 0,
              clientX: 200,
              clientY: y,
            }),
          );
        document.querySelector('.move-picker')!.getBoundingClientRect = () => new DOMRect(0, 190, 412, 700);
        send('pointerdown', 210);
        for (let i = 1; i <= 10; i++) {
          await new Promise((r) => setTimeout(r, 20));
          send('pointermove', 210 + (dy * i) / 10);
          expect(dialog.style.transform).toBe('');
        }
        // Held still before it lifts, so distance decides and not speed.
        await new Promise((r) => setTimeout(r, 120));
        send('pointerup', 210 + dy);
      });
    await drag(60);
    expect(picker()).toBe('Move to');
    await drag(400);
    await vi.waitFor(() => expect(picker()).toBeUndefined());
    expect(dialog.open).toBe(true);
  });

  it('starts by asking where the money comes from when there is none to move, and says so turned round', async () => {
    move({ A: [0, 0, 0], B: [0, 0, 0] });
    expect(picker()).toBe('Take from');
    await tap('Swap From and To');
    expect(picker()).toBe('Move to');
    expect(missing()).toBe('Food has no money to move');
  });

  it('asks for an amount when covering from a category that has none', async () => {
    move({ A: [0, -20, -20], B: [0, 0, 0] });
    expect(missing()).toBe('Select a category');
    await pick();
    expect(missing()).toBe('Enter an amount');
  });

  it('opens with the list of categories, and turns round on the arrow', async () => {
    move({ A: [50, 0, 50], B: [30, 0, 30] });
    expect(picker()).toBe('Move to');
    await tap('Close list');
    await vi.waitFor(() => expect(picker()).toBeUndefined());
    await tap('Swap From and To');
    expect(picker()).toBe('Take from');
    await pick();
    await tap('Amount for Fuel');
    for (const key of ['1', '0', '0', '0']) await tap(key);
    await tap('Done');
    await tap('Done');
    expect(moves).toEqual([{ move: 10, month: '2026-10', from: 'B', to: 'A' }]);
  });

  it('moves money back to Ready to Assign, and takes it from there', async () => {
    move({ A: [40, 10, 50], B: [30, 0, 30] }, 25);
    await pick('Ready to Assign');
    // Nothing moves until an amount is given: the slider starts at 0, with no number pad over it.
    const slider = document.querySelector<HTMLInputElement>('.move-slider')!;
    expect([slider.value, slider.max]).toEqual(['0', '50']);
    expect(text(document.querySelector('.move-hero-amount'))).toBe('$50.00');
    expect(document.querySelector('.amount-pad')).toBeNull();
    await act(() => {
      slider.value = '10';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(text(document.querySelector('.move-hero-amount'))).toBe('$40.00');
    await tap('Done');
    expect(moves).toEqual([{ budget: 30, month: '2026-10', categoryId: 'A' }]);
  });

  it('covers overspending from Ready to Assign, as far as it goes', async () => {
    move({ A: [40, -80, -40], B: [30, 0, 30] }, 25);
    expect(picker()).toBe('Take from');
    await pick('Ready to Assign');
    await tap('Select Another');
    expect(
      [...document.querySelectorAll('.move-picker button')].some((b) => text(b)?.startsWith('Ready to Assign')),
    ).toBe(false);
    await pick();
    await tap('Done');
    expect(moves).toEqual([
      { budget: 65, month: '2026-10', categoryId: 'A' },
      { move: 15, month: '2026-10', from: 'B', to: 'A' },
    ]);
  });
});
