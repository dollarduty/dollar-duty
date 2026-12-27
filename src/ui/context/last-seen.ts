// What this phone last showed of each budget: the Budget tab's month and the Accounts list, kept so that the next open
// draws the same screen at once, with a bar in place of each figure, until the budget is read from this phone's copy.
//
// It is kept in the phone's settings store (localStorage: read before the first paint, wiped with everything else on
// sign-out) and never written to the budget. The screens draw it with Hide Amounts on, so no figure kept here is ever
// shown: they keep the rows' shape (a caption, a bar) where the figures would change it. Notes are not kept.
import { type Account, type Category, type Currency, currencyOf, type Month } from '../../engine/budget/model';
import type { BudgetView } from '../../engine/budget/session';
import type { Settings } from '../../engine/prefs';

/** Bumped when the shape changes: a copy from another version is not read. */
const VERSION = 1;
/** How many budgets' copies are kept: the ones opened last. */
const KEEP = 3;

type CurrencyKey = Pick<Currency, 'locale' | 'iso' | 'dateLocale'> & { look?: Currency['look'] };

export interface LastSeenBudget {
  month: string;
  summary: Month;
  categories: Category[];
  hiddenCategories: Category[];
  rules: BudgetView['rules'];
}

export interface LastSeenAccounts {
  accounts: Account[];
  hiddenAccounts: Account[];
}

interface Kept {
  v: number;
  /** When it was kept, to drop the oldest past KEEP. */
  at: number;
  currency: CurrencyKey;
  budget?: LastSeenBudget;
  accounts?: LastSeenAccounts;
}

type Store = Record<string, Kept>;

/** The parts of an account the Accounts list draws; balances are kept as 0, as no figure is shown from here. */
const slimAccount = (a: Account): Account => ({
  ...a,
  note: '',
  cleared: 0,
  uncleared: 0,
  balance: 0,
  reconciled: 0,
  lastReconciled: null,
  toReconcile: [],
  transactions: [],
});

/** The Budget tab's month as last shown, without its notes' words (a row keeps the mark that it has one). */
export function lastSeenBudget(
  view: Pick<BudgetView, 'months' | 'categories' | 'hiddenCategories' | 'rules'>,
  month: string,
): LastSeenBudget | null {
  const summary = view.months.find((m) => m.month === month);
  if (!summary) return null;
  const notes = Object.fromEntries(Object.keys(summary.notes).map((id) => [id, ' ']));
  return {
    month,
    summary: { ...summary, note: '', notes },
    categories: view.categories,
    hiddenCategories: view.hiddenCategories,
    rules: view.rules,
  };
}

export function lastSeenAccounts(view: Pick<BudgetView, 'accounts' | 'hiddenAccounts'>): LastSeenAccounts {
  return { accounts: view.accounts.map(slimAccount), hiddenAccounts: view.hiddenAccounts.map(slimAccount) };
}

/** The kept copies, in the phone's settings. */
export function lastSeenStore(settings: Settings) {
  // A section reads only the keys its defaults name, so the budgets sit under one.
  const section = settings.section<{ budgets: Store }>('last-seen', { budgets: {} });
  const read = (path: string): Kept | null => {
    const kept = section.get().budgets[path];
    return kept?.v === VERSION ? kept : null;
  };
  const write = (path: string, currency: Currency, part: Partial<Pick<Kept, 'budget' | 'accounts'>>) => {
    const all = { ...section.get().budgets };
    const was = all[path]?.v === VERSION ? all[path] : undefined;
    // Later than every other, even within one millisecond, so the oldest is always the one dropped.
    const at = Math.max(Date.now(), ...Object.values(all).map((k) => (k.at ?? 0) + 1));
    all[path] = {
      ...was,
      ...part,
      v: VERSION,
      at,
      currency: { locale: currency.locale, iso: currency.iso, dateLocale: currency.dateLocale, look: currency.look },
    };
    const newest = Object.entries(all)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, KEEP);
    section.set({ budgets: Object.fromEntries(newest) });
  };
  return {
    budget(path: string): (LastSeenBudget & { currency: Currency }) | null {
      const kept = read(path);
      return kept?.budget ? { ...kept.budget, currency: currencyOfKey(kept.currency) } : null;
    },
    accounts(path: string): (LastSeenAccounts & { currency: Currency }) | null {
      const kept = read(path);
      return kept?.accounts ? { ...kept.accounts, currency: currencyOfKey(kept.currency) } : null;
    },
    keepBudget: (path: string, currency: Currency, budget: LastSeenBudget) => write(path, currency, { budget }),
    keepAccounts: (path: string, currency: Currency, accounts: LastSeenAccounts) => write(path, currency, { accounts }),
  };
}

const currencyOfKey = (c: CurrencyKey) => currencyOf(c.locale, c.iso, c.dateLocale, c.look);
