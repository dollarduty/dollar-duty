// @vitest-environment happy-dom
// A category's touch-and-hold menu hides it or deletes it, as desktop's name card does; deleting asks first.
import { act } from '../support/render';
import { afterEach, describe, expect, it } from 'vitest';
import '../support/dom';
import { category, mountPlan, monthOf } from '../support/plan';

let plan: ReturnType<typeof mountPlan>;
afterEach(() => plan.unmount());
const mount = () => {
  plan = mountPlan({
    categories: [category('A', 'Bills', 'Rent'), category('D', 'Pre-YNAB Debt', 'Card')],
    hiddenCategories: [category('H', 'Hidden Categories', 'Old')],
    months: [monthOf('2026-10', { A: [0, 0, 0], D: [0, 0, 0], H: [0, 0, 0] })],
  });
};
const button = (label: string, within: string) =>
  [...document.querySelectorAll<HTMLElement>(`${within} button`)].find((b) => b.textContent?.trim() === label);
const hold = async (name: string) => {
  const row = [...plan.root.querySelectorAll('.budget-page:not([inert]) .cat-row')].find(
    (r) => r.querySelector('.cat-name')?.textContent === name,
  )!;
  await act(() => void row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
};
const press = (label: string, within: string) => act(() => button(label, within)!.click());

describe('hide and delete on touch and hold', () => {
  it('hides a category at once', async () => {
    mount();
    await hold('Rent');
    await press('Hide Category', '.hold-menu');
    expect(plan.changes).toEqual([{ editCategory: 'A', set: { hidden: true } }]);
  });

  it('deletes only once confirmed, and offers hiding instead', async () => {
    mount();
    await hold('Rent');
    await press('Delete Category', '.hold-menu');
    expect(plan.changes).toEqual([]);
    expect(document.querySelector('.page-confirm .ios-action-title')?.textContent).toContain(
      'Permanently delete “Rent”',
    );
    expect(button('Hide Category', '.page-confirm')).toBeDefined();
    await press('Delete Category', '.page-confirm');
    expect(plan.changes).toEqual([{ deleteCategory: 'A' }]);
  });

  it('shows a hidden category again', async () => {
    mount();
    await hold('Old');
    await press('Show Category', '.hold-menu');
    expect(plan.changes).toEqual([{ editCategory: 'H', set: { hidden: false } }]);
  });

  it('never offers to delete a category that belongs to an account', async () => {
    mount();
    await hold('Card');
    expect(button('Hide Category', '.hold-menu')).toBeDefined();
    expect(button('Delete Category', '.hold-menu')).toBeUndefined();
  });

  it('asks about the money first when the category holds some, however hiding was reached, and asks once', async () => {
    const holds = () => {
      plan = mountPlan({
        categories: [category('A', 'Bills', 'Rent')],
        months: [monthOf('2026-10', { A: [0, 0, 1500] })],
      });
    };
    holds();
    await hold('Rent');
    await press('Hide Category', '.hold-menu');
    expect(plan.changes).toEqual([]);
    await press('Move Money and Hide', '.page-confirm');
    expect(plan.changes).toEqual([
      { editCategory: 'A', set: { hidden: true }, release: { month: '2026-10', amounts: { A: 15 } } },
    ]);
    plan.unmount();
    holds();
    await hold('Rent');
    await press('Delete Category', '.hold-menu');
    await press('Hide Category', '.page-confirm');
    await press('Just Hide', '.page-confirm');
    expect(plan.changes).toEqual([{ editCategory: 'A', set: { hidden: true } }]);
    plan.unmount();
    holds();
    await act(() => plan.root.querySelector<HTMLElement>('.appbar-leading [aria-label="Edit"]')!.click());
    await act(() => document.querySelector<HTMLElement>('[aria-label="Details for Rent"]')!.click());
    await press('Hide Category', 'ios-page[heading="Rent"]');
    await press('Just Hide', 'ios-sheet');
    expect(plan.changes).toEqual([{ editCategory: 'A', set: { hidden: true } }]);
  });
});
