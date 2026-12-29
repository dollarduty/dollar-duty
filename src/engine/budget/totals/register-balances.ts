// An account's balances as its register's header shows them. Reading only.
import { roundAmount } from '../../core/currency';
import type { Account, BudgetData, Currency } from '../model';
import { addUp } from './add-up';

/** The figures over a register, as YNAB shows them: Cleared + Uncleared = Working, and the Reconciled part of Cleared. */
export interface RegisterBalances {
  cleared: number;
  uncleared: number;
  working: number;
  reconciled: number;
}

/**
 * One account's own balances, or (null) All accounts': the open accounts' added up in whole minor units, off budget
 * too, closed ones not. All accounts' working balance is the engine's total, the figure the sidebar shows beside it.
 */
export function registerBalances(
  view: Pick<BudgetData, 'accounts' | 'hiddenAccounts' | 'accountTotals'> & { currency: Pick<Currency, 'digits'> },
  account: Account | null,
): RegisterBalances {
  if (account)
    return {
      cleared: account.cleared,
      uncleared: account.uncleared,
      working: account.balance,
      reconciled: account.reconciled,
    };
  // All accounts lists the closed ones' transactions, so its balances count them.
  const every = [...view.accounts, ...view.hiddenAccounts];
  const sum = (pick: (a: Account) => number) => addUp(every.map(pick), view.currency.digits);
  return {
    cleared: sum((a) => a.cleared),
    uncleared: sum((a) => a.uncleared),
    working: roundAmount(view.accountTotals.all + view.accountTotals.hidden, view.currency.digits),
    reconciled: sum((a) => a.reconciled),
  };
}
