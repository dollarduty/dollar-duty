// What picking a payee fills in on a transaction being entered, as desktop's applyToNew does: only what is still blank.
// One set of rules for the phone's form and the desktop's row; each writes the answer into its own fields.
import type { Autofill } from '../changes';
import type { Account, Category, CategoryGroup, Payee } from '../model';
import { type CategoryGuess, guessCategory } from './category-guess';

export type PayeeFillLists = {
  accounts: Pick<Account, 'id' | 'onBudget'>[];
  categories: Category[];
  payees: Payee[];
  groups?: CategoryGroup[];
};

/** A payee as picked: a new one has no id. */
type Picked = { id: string | null; name: string };

/** The transaction as it stands when the payee is picked. */
export interface FillFrom {
  accountId: string;
  categoryId: string | null;
  /** Its category was suggested for the payee before. */
  suggested: boolean;
  /** Whether the memo and the amount may be filled in: still blank, on a transaction being added. */
  memo: boolean;
  amount: boolean;
  /** Whether a category may be guessed: never for a transfer or a split. */
  guesses: boolean;
}

/** What to write; a field left out stays as it is. `amount` is signed, money out negative. */
export interface PayeeFill {
  memo?: string;
  amount?: number;
  /** An `id` of null takes the category away. `guess` is set where it is only suggested. */
  category?: { id: string | null; income: boolean; guess: CategoryGuess | null };
}

const payeeOf = (payee: Picked, lists: PayeeFillLists) =>
  payee.id ? lists.payees.find((p) => p.id === payee.id) : undefined;
const ownCategory = (known: Payee | undefined, lists: PayeeFillLists) =>
  known?.autoFillCategoryId ? lists.categories.find((c) => c.id === known.autoFillCategoryId) : undefined;

/** The payee's own category, else (`guesses`) a guess, unless the payee is set to never fill one in. Null for none. */
export function payeeCategory(
  payee: Picked,
  lists: PayeeFillLists,
  guesses: boolean,
): { id: string; income: boolean; guess: CategoryGuess | null } | null {
  const known = payeeOf(payee, lists);
  const own = ownCategory(known, lists);
  if (own) return { id: own.id, income: own.income, guess: null };
  const guess = guesses && known?.categorization !== 'none' ? guessCategory(payee.name, lists, payee.id) : null;
  return guess && { id: guess.categoryId, income: false, guess };
}

/** What picking `payee` fills in; null for another account, a transfer, which takes no suggested category. */
export function payeeFill(from: FillFrom, payee: Picked | null, lists: PayeeFillLists, autofill: Autofill): PayeeFill {
  const known = payee ? payeeOf(payee, lists) : undefined;
  // A category suggested for the payee before stays with the new payee, unless that payee has one of its own or is set
  // to never fill one in.
  const drops =
    from.suggested && (!payee || known?.categorization === 'none' || ownCategory(known, lists) !== undefined);
  const fill: PayeeFill = drops ? { category: { id: null, income: false, guess: null } } : {};
  if (!payee) return fill;
  if (from.memo && autofill.memo && known?.autoFillMemo) fill.memo = known.autoFillMemo;
  if (from.amount && autofill.amount && known?.autoFillAmount) fill.amount = known.autoFillAmount;
  const onBudget = lists.accounts.find((a) => a.id === from.accountId)?.onBudget !== false;
  if ((from.categoryId && !drops) || !autofill.category || !onBudget) return fill;
  const category = payeeCategory(payee, lists, from.guesses);
  return category ? { ...fill, category } : fill;
}
