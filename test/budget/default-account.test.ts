// The account a new transaction starts in is chosen per budget and kept on this phone. It stays with its
// budget, survives signing out, and the one global default an earlier version kept moves to the budget open at the time.
import { describe, expect, it } from 'vitest';
import { withDefaultAccount } from '../../src/engine/budget/session/journal';
import { BUDGET } from '../support/fixture';
import { add, offlinePhone } from '../support/phone';
import { sampleBudget } from '../support/sample-budget';

const OTHER = '/YNAB/Other~AAAAAAAA.ynab4';

describe('the default account is chosen per budget', () => {
  it('a default set for one budget is not applied to another', async () => {
    const p = await offlinePhone(sampleBudget(), { defaultAccounts: { [OTHER]: 'VISA' } });
    expect(p.change(add({ accountId: 'CHK' })).newTransactionAccount).toBe('CHK');
  });

  it('the default for the open budget is applied', async () => {
    const p = await offlinePhone(sampleBudget(), { defaultAccounts: { [BUDGET]: 'VISA', [OTHER]: 'CHK' } });
    expect(p.change(add({ accountId: 'CHK' })).newTransactionAccount).toBe('VISA');
  });

  it('survives signing out, so signing back in finds the choice', async () => {
    const p = await offlinePhone(sampleBudget(), { defaultAccounts: { [BUDGET]: 'VISA' } });
    p.origin.account.signOut();
    p.budget.forget();
    expect(p.origin.choices.get().defaultAccounts[BUDGET]).toBe('VISA');
  });
});

describe('withDefaultAccount', () => {
  it('sets the account for one budget and keeps the others, without changing what it was given', () => {
    const before = { [OTHER]: 'CHK' };
    const after = withDefaultAccount(before, BUDGET, 'VISA');
    expect(after).toEqual({ [OTHER]: 'CHK', [BUDGET]: 'VISA' });
    expect(before).toEqual({ [OTHER]: 'CHK' });
  });

  it('clears the budget’s choice when given null, which is “Last Used”', () => {
    expect(withDefaultAccount({ [BUDGET]: 'VISA', [OTHER]: 'CHK' }, BUDGET, null)).toEqual({ [OTHER]: 'CHK' });
  });
});
