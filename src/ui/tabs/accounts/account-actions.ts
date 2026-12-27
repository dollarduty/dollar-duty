// What can be done to an account, as the items of its two menus: the one a hold on its row in the list opens, and its
// open register's bar menu.
import type { Account } from '../../../engine/budget/model';
import { type CardPayment, cardPayment, isLoanAccount, LOAN_WORDS } from '../../../engine/budget/plan';
import type { BudgetView } from '../../../engine/budget/session';
import { type MenuItem, menuIcon } from '../../kit';

/** The sheets the actions open. */
export interface AccountSheets {
  /** A new transaction in the account. */
  addTo: (accountId: string) => void;
  pay: (payment: CardPayment) => void;
  balance: (sheet: { kind: 'reconcile' | 'adjust' | 'loan'; account: Account }) => void;
  edit: (account: Account) => void;
}

/**
 * An account's actions: `hold`, its row's menu, and `bar`, the first group of its register's, which leaves out the new
 * transaction (the register has its + for that). A card can be paid, and a loan has its details. A closed account takes
 * no new transactions (reconciling and adjusting add them): it is read, and edited to reopen it, from its register alone.
 */
export function accountActions(
  account: Account,
  view: Parameters<typeof cardPayment>[0] & Pick<BudgetView, 'loans'>,
  open: AccountSheets,
): { hold: MenuItem[][]; bar: MenuItem[] } {
  const edit: MenuItem = {
    label: 'Edit Account',
    icon: menuIcon('M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4'),
    onSelect: () => open.edit(account),
  };
  if (account.hidden) return { hold: [], bar: [edit] };
  const add: MenuItem = {
    label: 'Add Transaction',
    icon: menuIcon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v8M8 12h8'),
    onSelect: () => open.addTo(account.id),
  };
  const money: MenuItem[] = [
    {
      label: 'Reconcile Account',
      icon: menuIcon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.7 2.7L16 9.5'),
      onSelect: () => open.balance({ kind: 'reconcile', account }),
    },
    {
      label: 'Adjust Balance',
      icon: menuIcon('M12 4v8M8 8h8M8 18h8'),
      onSelect: () => open.balance({ kind: 'adjust', account }),
    },
  ];
  const payment = cardPayment(view, account.id);
  if (payment)
    money.unshift({
      label: 'Record Payment',
      icon: menuIcon('M3 5.5h18v13H3zM3 10h18M7 15h4'),
      onSelect: () => open.pay(payment),
    });
  if (isLoanAccount(account, view.loans))
    money.push({
      label: LOAN_WORDS.title,
      icon: menuIcon('M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01'),
      onSelect: () => open.balance({ kind: 'loan', account }),
    });
  return { hold: [[add, ...money], [edit]], bar: [...money, edit] };
}
