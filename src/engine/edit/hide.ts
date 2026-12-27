// Hiding a category or a group that still holds money. Hidden, the money stays out of Available to Budget with nothing
// on screen to say so, so both views offer to move it back first. It is one change, undone at once.
import { type Category, type CategoryGroup, type Currency, type Month, roundAmount, type Rules } from '../budget/model';
import { type Change, hideMoneyWords } from '../budget/changes';

export interface HideOffer {
  /** What to ask, and the names of the two ways to hide. */
  message: string;
  move: { text: string; change: Change };
  keep: { text: string; change: Change };
}

/**
 * What can leave a category in `month`: what it holds then, or less where a later month already counts on it (spending
 * dated ahead, or since, when an earlier month is on show), so no month is left overspent.
 */
function spare(
  months: readonly Month[],
  month: string,
  id: string,
  currency: Pick<Currency, 'digits' | 'sign'>,
): number {
  const held = months.filter((m) => m.month >= month).map((m) => m.categories[id]?.[2] ?? 0);
  const least = held.length ? roundAmount(Math.min(...held), currency.digits) : 0;
  return currency.sign(least) > 0 ? least : 0;
}

/** The question before hiding `what` with `month` on show; null when it holds nothing to move, and hiding needs no asking. */
export function hideOffer(
  view: { months: readonly Month[]; groups?: readonly CategoryGroup[]; currency: Currency; rules?: Rules },
  month: string,
  what: { category: Pick<Category, 'id' | 'name'> } | { group: CategoryGroup },
  /** How a figure is said: bullets while amounts are hidden. */
  money: (n: number) => string = view.currency.format,
): HideOffer | null {
  const { currency } = view;
  // Pre-YNAB Debt's and the cards' payment categories hold what is owed to an account: that money stays with it.
  const debt =
    'group' in what
      ? what.group.debt
      : view.groups?.some((g) => g.debt && g.categories.some((c) => c.id === what.category.id));
  if (debt) return null;
  const ids = 'group' in what ? what.group.categories.map((c) => c.id) : [what.category.id];
  const amounts = Object.fromEntries(
    ids.map((id) => [id, spare(view.months, month, id, currency)] as const).filter(([, n]) => n > 0),
  );
  const total = roundAmount(
    Object.values(amounts).reduce((a, b) => a + b, 0),
    currency.digits,
  );
  if (currency.sign(total) <= 0) return null;
  const words = hideMoneyWords(('group' in what ? what.group : what.category).name, money(total), view.rules);
  const hide =
    'group' in what
      ? { editGroup: what.group.id, set: { hidden: true as const } }
      : { editCategory: what.category.id, set: { hidden: true } };
  return {
    message: words.message,
    move: { text: words.move, change: { ...hide, release: { month, amounts } } },
    keep: { text: words.keep, change: hide },
  };
}
