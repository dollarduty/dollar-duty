// A scheduled transfer is one entity, kept on the account it comes from; the register of the account it goes to shows
// it naming the account it comes from, as YNAB's does ("Transfer : Savings" in Checking), its amount that side's.
import { describe, expect, it } from 'vitest';
import { scheduledSide } from '../../src/engine/budget/model';
import { registerSchedules } from '../../src/desktop/model/scheduled';

const transfer = {
  accountId: 'SAV',
  accountName: 'Savings',
  transferAccountId: 'CHK',
  payee: 'Transfer : Checking',
  amount: -200,
};
const plain = { accountId: 'CHK', accountName: 'Checking', transferAccountId: null, payee: 'Acme Corp', amount: 3200 };

describe('scheduledSide', () => {
  it('names the account a transfer comes from, in the account it goes to', () => {
    expect(scheduledSide(transfer, 'CHK')).toEqual({ payee: 'Transfer : Savings', amount: 200 });
  });
  it('leaves a transfer as it is in its own account', () => {
    expect(scheduledSide(transfer, 'SAV')).toEqual({ payee: 'Transfer : Checking', amount: -200 });
  });
  it('leaves a schedule that is not a transfer as it is', () => {
    expect(scheduledSide(plain, 'CHK')).toEqual({ payee: 'Acme Corp', amount: 3200 });
  });
});

describe('registerSchedules', () => {
  const view = { scheduled: [transfer, plain] as never, hiddenAccounts: [] };
  it('gives each row its side’s payee and amount', () => {
    expect(registerSchedules(view, 'CHK', { filtering: false }).map(({ payee, amount }) => [payee, amount])).toEqual([
      ['Transfer : Savings', 200],
      ['Acme Corp', 3200],
    ]);
  });
  it('with All accounts, each as its own account has it', () => {
    expect(registerSchedules(view, 'all', { filtering: false }).map(({ payee, amount }) => [payee, amount])).toEqual([
      ['Transfer : Checking', -200],
      ['Acme Corp', 3200],
    ]);
  });
});
