// @vitest-environment happy-dom
// What is asked before hiding a category or a group that still holds money.
import { describe, expect, it } from 'vitest';
import { hideOffer } from '../../src/engine/edit';
import { category, currency, monthOf } from '../support/plan';

const phone = category('PHONE', 'Bills', 'Phone');
const rent = category('RENT', 'Bills', 'Rent');
const bills = { id: 'BILLS', name: 'Bills', debt: false, categories: [phone, rent] };
/** A budget whose months hold what is given, in cents, by category. */
const view = (months: Record<string, Record<string, number>>, extra = {}) => ({
  currency,
  groups: [bills],
  months: Object.entries(months).map(([month, held]) =>
    monthOf(
      month,
      Object.fromEntries(Object.entries(held).map(([id, n]) => [id, [0, 0, n] as [number, number, number]])),
    ),
  ),
  ...extra,
});

describe('hiding what still holds money', () => {
  it('offers to move it, or to hide it with the money there', () => {
    const offer = hideOffer(view({ '2026-10': { PHONE: 1500 } }, { rules: 'nynab' as const }), '2026-10', {
      category: phone,
    })!;
    expect(offer.move).toEqual({
      text: 'Move Money and Hide',
      change: { editCategory: 'PHONE', set: { hidden: true }, release: { month: '2026-10', amounts: { PHONE: 15 } } },
    });
    expect(offer.message).toContain('$15.00. Move it to Ready to Assign');
    expect(offer.keep.change).toEqual({ editCategory: 'PHONE', set: { hidden: true } });
  });

  it('asks nothing of one that is empty or overspent', () => {
    expect(hideOffer(view({ '2026-10': { PHONE: 0 } }), '2026-10', { category: phone })).toBeNull();
    expect(hideOffer(view({ '2026-10': { PHONE: -500 } }), '2026-10', { category: phone })).toBeNull();
  });

  it('offers no more than every later month can spare, and no earlier month counts', () => {
    const months = { '2026-09': { PHONE: 100 }, '2026-10': { PHONE: 1500 }, '2026-11': { PHONE: 600 } };
    expect(hideOffer(view(months), '2026-10', { category: phone })?.move.change).toMatchObject({
      release: { amounts: { PHONE: 6 } },
    });
    expect(hideOffer(view({ ...months, '2026-11': { PHONE: -100 } }), '2026-10', { category: phone })).toBeNull();
  });

  it('adds up a group, leaving its overspent categories out', () => {
    const offer = hideOffer(view({ '2026-10': { PHONE: 1500, RENT: -700 } }), '2026-10', { group: bills })!;
    expect(offer.message).toContain('$15.00');
    expect(offer.move.change).toEqual({
      editGroup: 'BILLS',
      set: { hidden: true },
      release: { month: '2026-10', amounts: { PHONE: 15 } },
    });
  });

  it('leaves the money of a card or a debt where it is', () => {
    expect(
      hideOffer(view({ '2026-10': { PHONE: 1500 } }, { groups: [{ ...bills, debt: true }] }), '2026-10', {
        category: phone,
      }),
    ).toBeNull();
  });

  it('says no figure while amounts are hidden', () => {
    const offer = hideOffer(view({ '2026-10': { PHONE: 1500 } }), '2026-10', { category: phone }, () => '•••••')!;
    expect(offer.message + offer.move.text).not.toMatch(/\d/);
  });
});
