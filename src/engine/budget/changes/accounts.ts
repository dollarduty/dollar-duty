// Changes to accounts, and to what the budget itself is set to: adding, editing, deleting and moving an account as desktop's
// Add Account and account editor do, and Budget Properties.
import { desktopCulture } from '../../core/desktop-cultures';
import {
  ACCOUNT_TYPES,
  type AccountType,
  IMMEDIATE_INCOME,
  preYnabDebtCategoryId,
  sortableIndexBetween,
  STARTING_BALANCE_PAYEE,
} from '../../core/schema';
import type { Entity } from '../../sync';
import { type Handlers, isDate, noted, unchanged } from './changing';
import { FIELDS } from './fields';
import { accountInUse, debtCategoryProblem, formatsProblem, text } from './records';
import type { AccountDraft, BudgetFormats, Draft, Fact, Field, Values } from '../model';

export interface AccountChanges {
  /** A new account, and its starting balance on `date` (yyyy-mm-dd). A liability's balance is what is owed, so it is entered negative. */
  addAccount: { addAccount: AccountDraft; balance: number; date: string };
  /** An account's properties, as desktop's account editor sets them. Only the ones given change, and only where they differ. */
  editAccount: { editAccount: string; set: Partial<AccountEdit> };
  /** Desktop's Delete Account: only an account with no transactions, and it can't be undone. */
  deleteAccount: { deleteAccount: string };
  /** An account moved in desktop's list to just before `before`, or to the end. */
  moveAccount: { moveAccount: string; before: string | null };
  /**
   * Desktop's Budget Properties: the currency format (which names the currency) and the date format, from desktop's own
   * cultures only. Amounts are kept as they are; the budget's math then rounds to the new currency's digits, as desktop's does.
   */
  budgetFormats: { budgetFormats: Pick<BudgetFormats, 'currencyLocale' | 'dateLocale'> };
}

/** What desktop's account editor changes. A note of '' removes it. */
export interface AccountEdit {
  name: string;
  note: string;
  type: AccountType;
  hidden: boolean;
  onBudget: boolean;
}

export const accountChanges: Handlers<AccountChanges> = {
  addAccount({ c, money, ids, nameTaken }, change) {
    const a = { ...change.addAccount, name: change.addAccount.name.trim() };
    const kind = ACCOUNT_TYPES[a.type];
    // A name, not one another account has (in any case), and no "`".
    if (!a.name || a.name.includes('`') || !kind || !isDate(change.date) || !Number.isFinite(change.balance))
      return unchanged();
    if (nameTaken(a.name)) return unchanged('account-name-taken');
    const id = ids.entityId();
    // Money held is income now; money owed, or nothing in a liability, is
    // the account's Pre-YNAB Debt. Off budget, no category.
    const balance = c.round(change.balance);
    const categoryId = !a.onBudget
      ? null
      : balance > 0 || (balance === 0 && kind.asset)
        ? IMMEDIATE_INCOME
        : preYnabDebtCategoryId(id);
    // Money owed needs the account's Pre-YNAB Debt category; where desktop would have to renumber to fit it, the
    // account is left to desktop rather than added without its starting balance.
    if (categoryId === preYnabDebtCategoryId(id) && debtCategoryProblem(c)) return unchanged('debt-on-desktop');
    const start: Draft = {
      accountId: id,
      transferAccountId: null,
      date: change.date,
      amount: balance,
      payee: { id: null, name: STARTING_BALANCE_PAYEE },
      categoryId,
      memo: '',
      cleared: true,
      flag: null,
    };
    const facts: Fact[] = [
      { key: id, field: 'account', before: null, after: a },
      { key: ids.entityId(), field: 'tx', before: null, after: start },
    ];
    return noted(`Added account ${a.name} ${money(balance)}`, facts, 'account-added', id);
  },

  editAccount({ c, name, nameTaken }, change) {
    const id = change.editAccount;
    const set = change.set;
    if (c.live(id)?.entityType !== 'account') return unchanged();
    const newName = set.name?.trim();
    // AccountEditTooltip.doneHandler: a new name, other than a change of case, follows the rules a new account's does.
    if (newName !== undefined && newName.toLowerCase() !== text(c.live(id)?.accountName).toLowerCase()) {
      if (!newName || newName.includes('`')) return unchanged();
      if (nameTaken(newName)) return unchanged('account-name-taken');
    }
    if (set.type !== undefined && !ACCOUNT_TYPES[set.type]) return unchanged();
    const wanted: Partial<Pick<Values, 'accountName' | 'accountNote' | 'accountType' | 'hidden' | 'accountOnBudget'>> =
      {
        accountName: newName,
        accountNote: set.note,
        accountType: set.type,
        hidden: set.hidden,
        accountOnBudget: set.onBudget,
      };
    const facts = (Object.keys(wanted) as (keyof typeof wanted)[]).flatMap((field) => {
      const after = wanted[field];
      const before = FIELDS[field].read(c, id);
      return after === undefined || before === undefined || (FIELDS[field] as Field<unknown>).same(before, after, c)
        ? []
        : [{ key: id, field, before, after } as Fact];
    });
    if (!facts.length) return unchanged();
    const was = name(id, 'account');
    const hiding = facts.length === 1 && facts[0].field === 'hidden' ? facts[0].after : null;
    if (hiding !== null)
      return noted(`${hiding ? 'Hid' : 'Showed'} account ${was}`, facts, hiding ? 'account-hidden' : 'account-shown');
    return noted(`Edited account ${was}`, facts, 'account-saved');
  },

  deleteAccount({ c, name }, change) {
    const id = change.deleteAccount;
    if (c.live(id)?.entityType !== 'account') return unchanged();
    if (accountInUse(c.replica.entities.values(), id)) return unchanged('account-in-use');
    return noted(
      `Deleted account ${name(id, 'account')}`,
      [{ key: id, field: 'accountDeleted', before: false, after: true }],
      'account-deleted',
    );
  },

  moveAccount({ c, name }, change) {
    const id = change.moveAccount;
    if (c.live(id)?.entityType !== 'account' || id === change.before) return unchanged();
    const index = (e: Entity) => Number(e.sortableIndex ?? 0);
    // Desktop's list holds every account, hidden ones too, without the one moving.
    const others = [...c.replica.entities.values()]
      .filter((e) => e.entityType === 'account' && !e.isTombstone && e.entityId !== id)
      .sort((a, b) => index(a) - index(b));
    const at = change.before === null ? others.length : others.findIndex((e) => e.entityId === change.before);
    if (at < 0) return unchanged();
    const before = index(c.live(id) as Entity);
    const [prev, next] = [others[at - 1], others[at]];
    // Already there: desktop keeps its index.
    if ((!prev || index(prev) < before) && (!next || before < index(next))) return unchanged();
    const after = sortableIndexBetween(prev ? index(prev) : null, next ? index(next) : null);
    if (after === null) return unchanged('reorder-on-desktop');
    return noted(
      `Moved account ${name(id, 'account')}`,
      [{ key: id, field: 'accountIndex', before, after }],
      'account-moved',
    );
  },

  budgetFormats({ c }, change) {
    const meta = [...c.replica.entities.values()].find((e) => e.entityType === 'budgetMetaData' && !e.isTombstone);
    const before = meta && FIELDS.budgetFormats.read(c, meta.entityId);
    const wanted = change.budgetFormats;
    if (!meta || !before || formatsProblem(wanted)) return unchanged();
    // Desktop's legacy currency code stays only while it names the currency chosen.
    const iso = desktopCulture(wanted.currencyLocale)?.iso;
    const after: BudgetFormats = {
      ...wanted,
      currencyISOSymbol: before.currencyISOSymbol === iso ? before.currencyISOSymbol : null,
    };
    if (FIELDS.budgetFormats.same(before, after, c)) return unchanged();
    return noted(
      'Changed budget properties',
      [{ key: meta.entityId, field: 'budgetFormats', before, after }],
      'formats-changed',
    );
  },
};
