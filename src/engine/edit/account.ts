// Accounts as both views change them with a typed balance: Add Account's starting balance, Reconcile against a
// statement, Adjust Balance. A liability's balance is typed as what is owed, so the budget keeps it negative unless
// it is overpaid.
import { ACCOUNT_TYPES, type Account, type AccountType, type Currency, roundAmount } from '../budget/model';
import { type Change, startingBalance } from '../budget/changes';
import { typedSum } from './amount';
import { isDay } from './transaction';

export const isLiability = (account: Pick<Account, 'type'>) =>
  ACCOUNT_TYPES[account.type as AccountType]?.asset === false;

/** A balance typed for the account, as the budget keeps it; null when it isn't a sum or nothing was typed. */
export function typedBalance(
  account: Pick<Account, 'type'>,
  text: string,
  overpaid: boolean,
  currency: Pick<Currency, 'parse'>,
): number | null {
  const entered = text.trim() ? typedSum(text, currency) : null;
  return entered === null ? null : statementBalance(account, entered, overpaid);
}

/** The balance typed, as the budget keeps it: a liability's is what is owed, so negative unless overpaid. */
export function statementBalance(account: Pick<Account, 'type'>, entered: number, overpaid: boolean): number {
  return !isLiability(account) || overpaid ? entered : -Math.abs(entered);
}

/** Desktop's reconcile footer: the reconciled balance and the cleared transactions dated on or before the statement. */
export function clearedThrough(
  account: Pick<Account, 'reconciled' | 'toReconcile'>,
  date: string,
  currency: Pick<Currency, 'digits'>,
): number {
  return roundAmount(
    account.toReconcile.reduce((sum, [d, amount]) => (d <= date ? sum + amount : sum), account.reconciled),
    currency.digits,
  );
}

export interface Statement {
  date: string;
  /** Signed as the budget keeps it. */
  balance: number;
}

/** What the cleared balance still needs to match the statement, 0 when they match. */
export function reconcileDifference(
  account: Pick<Account, 'reconciled' | 'toReconcile'>,
  s: Statement,
  currency: Pick<Currency, 'digits'>,
): number {
  return roundAmount(s.balance - clearedThrough(account, s.date, currency), currency.digits);
}

/** Finish: the cleared transactions through the date reconciled; with `adjust`, desktop's adjustment for the difference too. Null without a real date and a balance. */
export function reconcileChange(
  accountId: string,
  date: string,
  balance: number | null,
  adjust: boolean,
): Change | null {
  if (balance === null || !Number.isFinite(balance) || !isDay(date)) return null;
  return { reconcile: accountId, date, balance, ...(adjust && { adjust }) };
}

/** Adjust Balance: a cleared adjustment dated `today` bringing the working balance to `balance`; null when nothing changes. */
export function adjustBalanceChange(
  account: Pick<Account, 'id' | 'balance'>,
  balance: number | null,
  today: string,
  currency: Pick<Currency, 'sign'>,
): Change | null {
  if (balance === null || !Number.isFinite(balance) || currency.sign(balance - account.balance) === 0) return null;
  return { adjustBalance: account.id, balance, date: today };
}

/** Add Account: its starting balance typed ('' is 0) as what it holds, or for a liability what is owed. Null when it isn't a sum. */
export function addAccountChange(
  account: { name: string; type: AccountType; onBudget: boolean },
  text: string,
  date: string,
  currency: Pick<Currency, 'parse'>,
): Change | null {
  const entered = typedSum(text.trim(), currency);
  if (entered === null) return null;
  return {
    addAccount: { name: account.name.trim(), type: account.type, onBudget: account.onBudget },
    balance: startingBalance(account.type, entered),
    date,
  };
}
