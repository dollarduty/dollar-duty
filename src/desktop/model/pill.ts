// What a category's Available pill says beyond its figure: its colour, read as a state (pillState), and that state in
// words (pillTip), for the pill's tooltip and a screen reader. Overspent pills say which kind in words as well as by
// colour and mark (CategoryTable BalancePill), so yellow and red are never told apart by hue alone (WCAG 1.4.1).
import { type Bills, balanceKind, type Currency, RULES_WORDS, type TargetProgress } from '../../engine/budget/model';
import { TARGET_WORDS } from '../../engine/budget/plan';

/** What a target still asks of the month, when it asks (not snoozed, not met). */
const shortBy = (t: TargetProgress | undefined): number | undefined =>
  t?.state === 'underfunded' ? t.underfunded : undefined;
export const CARRY_TIP = 'Overspending stays in this category next month';
/** Uncategorized card spending, yellow: no category was overspent, the card was simply spent on with none chosen. */
export const UNCATEGORIZED_CREDIT_TIP =
  'Spent on a credit card with no category yet: owed on the card. Categorize it to cover it';
/** Overspent with cash, red: what a pill's mark says in words. */
export const CASH_OVERSPENT_TIP = 'Overspent with cash: cover it, or it comes out of next month';

/** How a pill reads: its colour, and whether a target, a card with none (`cardShort`) or scheduled `bills` still ask (amber). */
export function pillState(
  currency: Currency,
  available: number,
  credit: boolean,
  target: TargetProgress | undefined,
  cardShort?: number,
  bills?: Bills,
) {
  const kind = balanceKind(currency, available);
  const owed = kind === 'neg' && credit;
  // The larger of what is asked, as Underfunded fills it (auto-assign.ts underfundedOf).
  const asked = shortBy(target) ?? cardShort;
  const underfunded = bills ? Math.max(bills.short, asked ?? 0) : asked;
  // A target that falls short marks the pill amber, unless it is overspent, which says more.
  const under = kind !== 'neg' && underfunded !== undefined && currency.sign(underfunded) > 0;
  return { kind, owed, under, underfunded };
}

/** What a pill's colour or arrow means, in words, for the tooltip on the Available button: none when it means nothing more. */
export function pillTip(
  currency: Currency,
  available: number,
  carry: boolean,
  credit: boolean,
  target: TargetProgress | undefined,
  uncategorized = false,
  cardShort?: number,
  bills?: Bills,
): string[] {
  const { kind, owed, under, underfunded } = pillState(currency, available, credit, target, cardShort, bills);
  return [
    ...(owed
      ? [uncategorized ? UNCATEGORIZED_CREDIT_TIP : RULES_WORDS.creditOverspent.replace(/^./, (c) => c.toUpperCase())]
      : kind === 'neg' && !carry
        ? [CASH_OVERSPENT_TIP]
        : under && underfunded !== undefined
          ? [
              bills
                ? TARGET_WORDS.bills(currency.format(bills.due), currency.format(underfunded))
                : (cardShort === undefined ? TARGET_WORDS.pill : TARGET_WORDS.cardShort)(currency.format(underfunded)),
            ]
          : []),
    ...(carry ? [CARRY_TIP] : []),
  ];
}
