// Payees hidden in YNAB come over hidden, and what a scheduled transaction can't keep is said in the import's report.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readBudget } from '../../src/engine/budget/view/view';
import { type NynabBudget, nynabToBudget, parseNynab } from '../../src/engine/import';
import { budget } from './household';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const convert = (src: NynabBudget) => nynabToBudget(src, FORMATS, '2026-02-15', 'nynab');
const payeesOf = (src: NynabBudget) => {
  const view = readBudget(convert(src).entities, undefined, {}, '2026-02', 'nynab');
  return { shown: view.payees.map((p) => p.name), hidden: view.hiddenPayees };
};
const hide = (src: NynabBudget, ...ids: string[]) => {
  for (const p of src.payees) if (ids.includes(p.id)) p.hidden = true;
  return src;
};

describe('a payee hidden in YNAB', () => {
  it('is hidden here, and keeps the category its transactions taught it', () => {
    const { shown, hidden } = payeesOf(hide(budget(), 'p-landlord'));
    expect(shown).toContain('Shop');
    expect(shown).not.toContain('Landlord');
    const landlord = hidden.find((p) => p.name === 'Landlord');
    expect(landlord?.autoFillCategoryId).toBeTruthy();
    expect(landlord?.autoFillMemo).toBe('Jan');
  });

  it('stays shown while another payee of its name is shown', () => {
    expect(payeesOf(hide(budget(), 'p-shop')).shown).toContain('Shop');
    expect(payeesOf(hide(budget(), 'p-shop', 'p-shop2')).hidden.map((p) => p.name)).toContain('Shop');
  });

  it('is hidden from YNAB’s own reply for a plan', () => {
    const src = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/dd-eval-plan.json'), 'utf8'));
    const names = src.payees.filter((p) => p.hidden).map((p) => p.name);
    expect(names).toContain('Manual Balance Adjustment');
    expect(
      payeesOf(src)
        .hidden.map((p) => p.name)
        .filter((n) => names.includes(n))
        .sort(),
    ).toEqual(names.sort());
  });
});

describe('the report on scheduled transactions', () => {
  it('says which flag names and split lines’ payees are left out', () => {
    const src = budget();
    Object.assign(src.scheduled_transactions[0], { flag_color: 'blue', flag_name: 'Home' });
    const line = { scheduled_transaction_id: 'sch1', category_id: 'c-rent', deleted: false };
    src.scheduled_subtransactions = [
      { ...line, id: 'l1', amount: -300000, payee_id: 'p-shop' },
      { ...line, id: 'l2', amount: -100000, payee_id: 'p-landlord' },
      { ...line, id: 'l3', amount: -100000, category_id: null, payee_id: 'p-t-card', transfer_account_id: 'card' },
    ];
    const { report } = convert(src);
    expect(report.counts.schedules).toBe(2);
    expect(report.dropped.filter((d) => d.includes('scheduled'))).toEqual([
      'Payees of 1 split line in scheduled transactions (YNAB4’s split lines have no payee of their own).',
      'Flag names on 1 scheduled transaction (their colours are kept).',
    ]);
  });
});
