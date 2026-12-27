// The dates an import takes, for every app it reads. A budget has a row for each month from its first to its last, so one
// mistyped year makes thousands of empty ones, and past four digits (or before them) months no longer sort as text: the
// figures are then worked out for no month at all. Such a file is refused before anything is worked out, naming what to correct.
//
// - The last year is five after this one, where the apps stop too: past it YNAB 4 makes no months of its own for a
//   transaction, and Actual (60 months ahead) shows no budget.
// - The first is 1970, the earliest YNAB 4 reads a year of two digits as. It makes no months itself before 2000, but holds
//   those it is given, and a long history can be older than that.
import type { ActualBudget } from './actual-types';
import type { NynabBudget } from '../core/nynab-types';

const FIRST_YEAR = 1970;
const YEARS_AHEAD = 5;
/** The first month an import takes. */
export const EARLIEST_MONTH = `${FIRST_YEAR}-01`;
/** As many as are named; the rest are counted. */
const NAMED = 5;

/** A budget with a date no import takes: the message says which, and what to do. */
export class ImportDateError extends Error {}

const lastYear = (today: string) => Number(today.slice(0, 4)) + YEARS_AHEAD;
/** Whether a day or month (yyyy-mm…) is too early or too late. By number: a year of five digits sorts first as text. */
function outside(date: string, today: string): 'early' | 'late' | null {
  const year = Number(date.split('-')[0]);
  return year < FIRST_YEAR ? 'early' : year <= lastYear(today) ? null : 'late';
}

function refusal(found: readonly string[], today: string, app: string): string | null {
  if (!found.length) return null;
  const one = found.length === 1;
  const rest = found.length - NAMED;
  const named = [...found.slice(0, NAMED), ...(rest > 0 ? [`and ${rest.toLocaleString('en')} more`] : [])].join('; ');
  return [
    `${one ? 'A date' : `${found.length.toLocaleString('en')} dates`} in this budget ${one ? 'is' : 'are'} outside the years that can be imported, ${FIRST_YEAR} to ${lastYear(today)}: ${named}.`,
    `The year may be mistyped. Correct ${one ? 'it' : 'them'} in ${app}, then ${app === 'Actual' ? 'export the budget again and choose the new file' : 'import the budget again'}.`,
  ].join(' ');
}

const transactionWords = (date: string, account: string | undefined, payee: string | undefined) =>
  `the transaction of ${date}${account?.trim() ? ` in ${account.trim()}` : ''}${payee?.trim() ? ` (${payee.trim()})` : ''}`;

/** Why an Actual budget can't be imported for its dates; null when it can. */
export function actualDatesRefused(src: ActualBudget, today: string): string | null {
  const accounts = new Map(src.accounts.map((a) => [a.id, a.name]));
  const payees = new Map(src.payees.map((p) => [p.id, p.name]));
  const found = src.transactions
    .filter((t) => outside(t.date, today))
    .map((t) =>
      transactionWords(
        t.date,
        accounts.get(t.accountId),
        t.transferAccountId ? accounts.get(t.transferAccountId) : payees.get(t.payeeId ?? ''),
      ),
    );
  if (src.preferences.budgetType !== 'tracking') {
    // Actual counts nothing budgeted before its first month, and the import says so: that is no reason to refuse.
    const countsEarly = src.firstMonth !== null && outside(src.firstMonth, today) === 'early';
    const counted = (month: string) => {
      const side = outside(month, today);
      return side === 'late' || (side === 'early' && countsEarly);
    };
    const expenses = new Map(src.categories.filter((c) => !c.isIncome).map((c) => [c.id, c.name.trim()]));
    for (const b of src.budgeted)
      if ((b.amount || b.carryover) && expenses.has(b.categoryId) && counted(b.month))
        found.push(`the budget of ${b.month} for ${expenses.get(b.categoryId)}`);
    for (const b of src.buffered) if (b.buffered && counted(b.month)) found.push(`the money held in ${b.month}`);
  }
  return refusal(found, today, 'Actual');
}

/** Throws ImportDateError when a budget in new YNAB's shape has a date no import takes. */
export function checkDates(src: NynabBudget, today: string): void {
  let why = src.from?.refused ?? null;
  // Another app's months are worked out here, one past its last date: its own dates were looked at before.
  if (!src.from) {
    const accounts = new Map(src.accounts.map((a) => [a.id, a.name]));
    const payees = new Map(src.payees.map((p) => [p.id, p.name]));
    const found = [
      ...src.transactions
        .filter((t) => !t.deleted && outside(t.date, today))
        .map((t) => transactionWords(t.date, accounts.get(t.account_id), payees.get(t.payee_id ?? ''))),
      ...src.months
        .filter((m) => !m.deleted && outside(m.month, today))
        .map((m) => `the budget of ${m.month.split('-').slice(0, 2).join('-')}`),
    ];
    why = refusal(found, today, 'YNAB');
  }
  if (why) throw new ImportDateError(why);
}
