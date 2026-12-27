// New YNAB's account groups (src/engine/budget/view/account-kinds.ts) for its example plan, as YNAB's own sidebar lists them.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { accountsByKind } from '../../src/engine/budget/view/account-kinds';
import { readBudget } from '../../src/engine/budget/view/view';
import { nynabToBudget, parseNynab } from '../../src/engine/import';

const source = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
const made = nynabToBudget(source, { currencyLocale: 'en_US', dateLocale: 'en_US' }, '2026-11-21', 'nynab');

describe('the accounts by nYNAB’s groups', () => {
  it('lists Cash, Credit, Loans and Tracking with YNAB’s totals', () => {
    const view = readBudget(made.entities, undefined, {}, '2026-11', 'nynab');
    const groups = accountsByKind(view.accounts, view.currency.digits);
    // YNAB's sidebar on 2026-11-26, before that day's $25.00 cash schedule was entered.
    expect(groups.map((g) => [g.name, g.total])).toEqual([
      ['Cash', 21023.51],
      ['Credit', -559.49],
      ['Loans', -211950],
      ['Tracking', 46450],
    ]);
    expect(groups[0].accounts.map((a) => a.name)).toEqual(['Checking', 'Savings', 'Cash']);
    expect(groups[1].accounts.map((a) => a.name)).toEqual([
      'DD E8 card',
      'DD E7 card',
      'DD E6 card',
      'DD E5 card',
      'DD E4 card',
      'DD E3 card',
      'DD E1 card',
      'Test Card',
      'Visa Credit Card',
    ]);
  });
});
