// New YNAB's account groups in the sidebar: Cash, Credit, Loans and Tracking, each with its total, in place of YNAB 4's
// On budget and Off budget. Only how the list is grouped: nothing is written, and YNAB 4's own types stay as they are.
import { roundAmount } from '../../core/currency';
import { ACCOUNT_TYPES, type AccountType } from '../../core/schema';
import type { Account } from '../model';

export type AccountKind = 'cash' | 'credit' | 'loans' | 'tracking';

/** The groups in new YNAB's order, with its names for them. */
export const ACCOUNT_KINDS: readonly { kind: AccountKind; name: string }[] = [
  { kind: 'cash', name: 'Cash' },
  { kind: 'credit', name: 'Credit' },
  { kind: 'loans', name: 'Loans' },
  { kind: 'tracking', name: 'Tracking' },
];

/** Which of new YNAB's groups an account is listed in. */
export function accountKind(a: Pick<Account, 'onBudget' | 'type'>): AccountKind {
  const asset = ACCOUNT_TYPES[a.type as AccountType]?.asset ?? true;
  if (a.onBudget) return asset ? 'cash' : 'credit';
  return asset ? 'tracking' : 'loans';
}

/** The accounts by new YNAB's groups, each keeping the list's order, with its total rounded to the currency; empty groups left out. */
export function accountsByKind(
  accounts: readonly Account[],
  digits: number,
): { kind: AccountKind; name: string; total: number; accounts: Account[] }[] {
  return ACCOUNT_KINDS.map(({ kind, name }) => {
    const mine = accounts.filter((a) => accountKind(a) === kind);
    return {
      kind,
      name,
      accounts: mine,
      total: roundAmount(
        mine.reduce((s, a) => s + a.balance, 0),
        digits,
      ),
    };
  }).filter((g) => g.accounts.length > 0);
}
