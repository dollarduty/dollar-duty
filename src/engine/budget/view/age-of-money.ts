// New YNAB's Age of Money: how many days, on average, the money spent lately had sat in the budget's accounts. The
// money that comes into the budget's cash accounts is spent oldest first; each of the last ten outflows is aged by the
// days each part of it waited (weighted by amount), and their average is rounded to a whole day. Checked against YNAB's
// own figures for its example plan, month by month (test/budget/age-of-money.test.ts).
//
// - Cash accounts: on budget and holding money (checking, savings, cash, PayPal, merchant), not cards or lines of credit.
// - In: anything into them from outside them (income, a starting balance, a refund, money back from a card).
// - Out: anything out of them to outside them (spending, a card payment, a transfer off budget). Moves between two of
//   them are neither; spending on a card counts once the card is paid.
// It changes no money figure, and is shown only on new YNAB's rules, where YNAB users look for it.
import { ACCOUNT_TYPES, type AccountType } from '../../core/schema';
import type { Entity } from '../../sync';

/** Outflows averaged, as YNAB counts them. */
const LAST = 10;
const DAY = 86_400_000;

/** Days, as of `asOf` ("yyyy-mm-dd"), or null when nothing has been spent from the cash accounts by then. */
export function ageOfMoney(entities: Iterable<Entity>, asOf: string): number | null {
  return agesAt(entities, [asOf])[0];
}

/** Each month's Age of Money at its last day ("yyyy-mm" each, oldest first), in one walk through the transactions. */
export function ageOfMoneyByMonth(entities: Iterable<Entity>, months: readonly string[]): Map<string, number | null> {
  const ends = months.map((m) =>
    new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10),
  );
  const ages = agesAt(entities, ends);
  return new Map(months.map((m, i) => [m, ages[i]]));
}

/** The figure at each of `days` (ascending "yyyy-mm-dd"). */
function agesAt(entities: Iterable<Entity>, days: readonly string[]): (number | null)[] {
  const all = [...entities];
  const cash = new Set(
    all
      .filter(
        (e) =>
          e.entityType === 'account' &&
          !e.isTombstone &&
          e.onBudget !== false &&
          ACCOUNT_TYPES[e.accountType as AccountType]?.asset,
      )
      .map((e) => e.entityId),
  );
  const moves = all
    .filter(
      (e) =>
        e.entityType === 'transaction' && !e.isTombstone && cash.has(String(e.accountId)) && typeof e.date === 'string',
    )
    .filter((e) => !(e.targetAccountId && cash.has(String(e.targetAccountId))))
    .map((e) => ({ date: String(e.date), amount: Number(e.amount) || 0 }))
    // Each day's money in before its money out, so a day's pay can pay that day's bills.
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount));
  const ins: { day: number; left: number }[] = [];
  const ages: number[] = [];
  const out: (number | null)[] = [];
  const figure = () => {
    const last = ages.slice(-LAST);
    return last.length ? Math.round(last.reduce((s, a) => s + a, 0) / last.length) : null;
  };
  let next = 0;
  let at = 0;
  for (const m of moves) {
    while (at < days.length && m.date > days[at]) {
      out.push(figure());
      at++;
    }
    if (at >= days.length) break;
    const day = Date.parse(`${m.date}T00:00:00Z`) / DAY;
    if (m.amount > 0) {
      ins.push({ day, left: m.amount });
      continue;
    }
    let need = -m.amount;
    let weighted = 0;
    let paid = 0;
    while (need > 1e-9 && next < ins.length) {
      const from = ins[next];
      const take = Math.min(from.left, need);
      weighted += take * (day - from.day);
      paid += take;
      from.left -= take;
      need -= take;
      if (from.left <= 1e-9) next++;
    }
    if (paid > 0) ages.push(weighted / paid);
  }
  while (out.length < days.length) out.push(figure());
  return out;
}

/**
 * The day a month's Age of Money is measured at: its last day, or today while the month is still running. A month's
 * age is the age at its end (ageOfMoneyByMonth), so its Date of Money counts back from there, not from today.
 */
export function ageMeasuredOn(month: string, today: string): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return last < today ? last : today;
}

/**
 * The date of the money being spent: the day `days` of Age of Money before `asOf` ("yyyy-mm-dd"), or null for no
 * figure. Toolkit for YNAB's Date of Money subtracts the age from today the same way
 * (github.com/toolkit-for-ynab/toolkit-for-ynab/src/extension/features/budget/date-of-money/index.js, MIT).
 */
export function dateOfMoney(asOf: string, days: number | null | undefined): string | null {
  if (days == null || !Number.isFinite(days)) return null;
  const at = Date.parse(`${asOf}T00:00:00Z`);
  if (Number.isNaN(at)) return null;
  return new Date(at - Math.round(days) * DAY).toISOString().slice(0, 10);
}

/** What both views call it, so the phone and the desktop say the same thing. */
export const AGE_OF_MONEY_WORDS = {
  label: 'Age of Money',
  days: (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`,
  /** Its tooltip: what the figure means. */
  about:
    'How long, on average, the money you spent lately sat in your accounts. Older money means more breathing room.',
  /** The date of the money being spent (Toolkit's Date of Money): the day the age is measured on, less the age. */
  dateOfMoney: 'Date of Money',
} as const;
