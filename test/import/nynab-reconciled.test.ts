// An account YNAB reconciled comes over with that reconciliation, as YNAB 4 keeps one: the day, and the balance its
// reconciled transactions add up to. The register then says when it was last reconciled instead of "Not yet reconciled".
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readBudget } from '../../src/engine/budget/view/view';
import { nynabToBudget, parseNynab } from '../../src/engine/import';

const source = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
const made = nynabToBudget(source, { currencyLocale: 'en_US', dateLocale: 'en_US' }, '2026-11-21', 'nynab');
const view = readBudget(made.entities, undefined, {}, '2026-11', 'nynab');
const account = (name: string) => [...view.accounts, ...view.hiddenAccounts].find((a) => a.name === name);
const entity = (name: string) =>
  [...made.entities.values()].find((e) => e.entityType === 'account' && e.accountName === name);

describe('an imported account’s last reconciliation', () => {
  it('keeps the day YNAB reconciled it and the balance reconciled then', () => {
    expect(account('Checking')?.lastReconciled).toBe('2026-11-21');
    expect(entity('Checking')).toMatchObject({ lastReconciledDate: '2026-11-21', lastReconciledBalance: 13228.51 });
    expect(entity('Brokerage')).toMatchObject({ lastReconciledDate: '2026-11-21', lastReconciledBalance: 46250 });
  });

  it('leaves an account YNAB never reconciled unreconciled', () => {
    expect(entity('Savings')).toMatchObject({ lastReconciledDate: null, lastReconciledBalance: 0 });
  });
});
