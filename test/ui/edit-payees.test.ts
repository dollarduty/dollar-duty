// @vitest-environment happy-dom
// Edit Payees' Payee page (src/ui/tabs/activity/edit-payees-sheet.tsx): the rules renaming imported payees to it,
// desktop's Rename Existing Transactions, the category it fills in, and the autofill switches.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Change } from '../../src/engine/budget/changes';
import type { Payee, PayeeMode } from '../../src/engine/budget/model';
import { EditPayeesSheet } from '../../src/ui/tabs/activity/edit-payees-sheet';

/** Types into a field and leaves it, which is when a rule's text is kept. */
async function typeAndLeave(input: HTMLInputElement, value: string) {
  await act(async () => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // React hears a field being left (onBlur) as focusout.
  await act(async () => void input.dispatchEvent(new Event('focusout', { bubbles: true })));
}

const payee = (id: string, name: string, more: Partial<Payee> = {}): Payee => ({
  id,
  name,
  autoFillCategoryId: null,
  autoFillMemo: '',
  autoFillAmount: 0,
  rules: [],
  used: true,
  ...more,
});
const SHOP = payee('SHOP', 'Shop', { rules: [{ id: 'R1', operator: 'Contains', operand: 'shop' }] });
const PAYEES = [
  payee('MAIN', 'Main St Shop'),
  SHOP,
  payee('IDLE', 'Idle Shop', { used: false }),
  payee('CAFE', 'Cafe'),
];

async function shown(payees = PAYEES) {
  const root = document.createElement('div');
  document.body.append(root);
  const changes: Change[] = [];
  const modes: [string, PayeeMode | null][] = [];
  const onAutofill = vi.fn();
  await act(async () =>
    render(
      createElement(EditPayeesSheet, {
        payees,
        hidden: [],
        categories: [{ id: 'FOOD', name: 'Groceries', group: 'Everyday', income: false }],
        autofill: { category: true, memo: false, amount: false },
        onAutofill,
        onChange: (c) => changes.push(c),
        onMode: async (id, mode) => {
          modes.push([id, mode]);
          return '';
        },
        onClose: () => undefined,
      }),
      root,
    ),
  );
  const button = (label: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
  const tap = async (label: string) => act(async () => button(label)?.click());
  return { root, changes, modes, onAutofill, button, tap };
}

describe('Edit Payees', () => {
  it('keeps the autofill switches on this phone', async () => {
    const { root, onAutofill } = await shown();
    const memo = [...root.querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Memo'))
      ?.querySelector('input') as HTMLInputElement;
    await act(async () => {
      // A tap: React hears a checkbox by its click, not a change event.
      memo.click();
    });
    expect(onAutofill).toHaveBeenCalledWith({ category: true, memo: true, amount: false });
  });

  it('edits and removes a rule, and adds one once it has text', async () => {
    const { root, changes, tap } = await shown();
    await tap('Shop');
    const text = root.querySelector('input[aria-label="Rule 1: text"]') as HTMLInputElement;
    // Typing changes nothing until the field is left; the same text is no change.
    await act(async () => {
      text.value = '';
      text.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(changes).toEqual([]);
    await typeAndLeave(text, 'shop ');
    expect(changes).toEqual([]);
    await typeAndLeave(text, 'Shop Inc');
    expect(changes.at(-1)).toEqual({ editPayeeRule: 'R1', operator: 'Contains', operand: 'Shop Inc' });
    await tap('Remove Rule');
    expect(changes.at(-1)).toEqual({ removePayeeRule: 'R1' });
    await tap('Add Rename Rule');
    const fresh = root.querySelector('input[aria-label="New Rule: text"]') as HTMLInputElement;
    await typeAndLeave(fresh, 'AMZN');
    expect(changes.at(-1)).toEqual({ addPayeeRule: 'SHOP', operator: 'Contains', operand: 'AMZN' });
  });

  it('asks before Rename Existing Transactions, naming the payees whose transactions its rules match', async () => {
    const { root, changes, tap, button } = await shown();
    await tap('Shop');
    expect(button('Rename Existing Transactions')?.disabled).toBe(false);
    await tap('Rename Existing Transactions');
    expect(root.textContent).toContain('“Main St Shop”');
    expect(root.textContent).not.toContain('“Idle Shop”');
    await tap('Rename Transactions');
    expect(changes.at(-1)).toEqual({ renameExisting: 'SHOP' });
  });

  it('chooses the category the payee fills in', async () => {
    const { root, changes, tap } = await shown();
    await tap('Cafe');
    const select = root.querySelector('select[aria-label="Category"]') as HTMLSelectElement;
    await act(async () => {
      select.value = 'FOOD';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(changes.at(-1)).toEqual({ payeeCategory: 'CAFE', categoryId: 'FOOD' });
    // With no rules, there is nothing to rename.
    expect(
      [...root.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Rename Existing Transactions'),
    ).toBe(false);
  });

  const pick = (root: HTMLElement, label: string, value: string) =>
    act(async () => {
      const select = root.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement;
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });

  it('always uses one category once one is picked, and never fills one in when told so', async () => {
    const { root, changes, modes, tap } = await shown();
    await tap('Cafe');
    // No category yet: nothing is kept until one is picked.
    await pick(root, 'Fill in category', 'fixed');
    expect(modes).toEqual([]);
    await pick(root, 'Category', 'FOOD');
    expect(modes).toEqual([['CAFE', { mode: 'fixed', categoryId: 'FOOD' }]]);
    await pick(root, 'Fill in category', 'none');
    expect(modes.at(-1)).toEqual(['CAFE', { mode: 'none' }]);
    // The choice never touches the budget's own payee.
    expect(changes).toEqual([]);
  });

  it('goes back to the last used category, and hides the category of a payee that fills in none', async () => {
    const { root, modes, tap } = await shown([payee('OFF', 'Off Shop', { categorization: 'none' })]);
    await tap('Off Shop');
    expect(root.querySelector('select[aria-label="Category"]')).toBeNull();
    await pick(root, 'Fill in category', 'history');
    expect(modes).toEqual([['OFF', null]]);
  });
});
