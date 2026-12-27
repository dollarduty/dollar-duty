// Desktop's account types by the names its lists show, its rules for an account's name (AccountRules), and how a
// starting balance is recorded. Shared by the phone's and the desktop's account dialogs.
import { ACCOUNT_TYPES, type AccountType } from '../../core/schema';

/** The types in desktop's order, by the names its list shows. */
export const TYPE_NAMES: Record<AccountType, string> = {
  Checking: 'Checking',
  Savings: 'Savings',
  CreditCard: 'Credit Card',
  Cash: 'Cash',
  LineofCredit: 'Line of Credit',
  Paypal: 'PayPal',
  MerchantAccount: 'Merchant Account',
  InvestmentAccount: 'Investment Account',
  Mortgage: 'Mortgage',
  OtherAsset: 'Other Asset',
  OtherLiability: 'Other Liability',
};

/** Why a name can't be used, or null: desktop's rules (AccountRules), against every account the budget has. */
export function accountNameProblem(name: string, taken: readonly string[]): string | null {
  const n = name.trim();
  if (!n) return 'Enter a name';
  if (n.includes('`')) return 'A name can’t contain “`”';
  if (taken.some((t) => t.trim().toLowerCase() === n.toLowerCase())) return 'Another account already has that name';
  return null;
}

/** The starting balance as recorded: a liability's is owed, so any amount entered becomes negative, as on desktop. */
export const startingBalance = (type: AccountType, entered: number) => (ACCOUNT_TYPES[type].asset ? entered : -Math.abs(entered));
