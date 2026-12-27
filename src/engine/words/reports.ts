// The notes under a report, shared by the phone and the desktop so both say the same thing. YNAB 4's numbers stand;
// these say where two of them come from. Each note is words and amounts, apart, so a screen writes each amount as its
// own isolated figure (right-to-left text never moves its sign).
import type { BudgetView } from '../budget/session';
import type { Report } from '../budget/reports';

export type NotePart = string | { amount: number };

/** The Reports pages' one empty state while the budget has no transactions. */
export const REPORTS_EMPTY = "Reports fill in once you've added transactions.";

/** Whether the budget has no transactions yet, so reports have nothing to fill in. */
export function noTransactions(view: Pick<BudgetView, 'activity' | 'unsent' | 'hiddenAccounts'>): boolean {
  return (
    view.activity.length === 0 &&
    view.unsent.length === 0 &&
    view.hiddenAccounts.every((a) => a.cleared === 0 && a.uncleared === 0 && a.balance === 0)
  );
}

export function reportNotes(report: Report): NotePart[][] {
  const notes: NotePart[][] = [];
  if (report.tracking?.length) {
    const total = report.tracking.reduce((s, t) => s + t.total, 0);
    const each = report.tracking.flatMap((t, i): NotePart[] => [
      ...(i ? [' · '] : []),
      `${t.name} `,
      { amount: t.total },
    ]);
    notes.push(['Includes ', { amount: Math.round(total * 1e6) / 1e6 }, ' moved to tracking accounts: ', ...each, '.']);
  }
  if (report.uncategorizedIn)
    notes.push([
      'Uncategorized includes ',
      { amount: report.uncategorizedIn },
      ' of money coming in. Categorize it as income to count it as income.',
    ]);
  return notes;
}

/**
 * A report's point in one sentence, as YNAB's iPhone app heads each report card ("On average, you're spending more than
 * you make"), for the Reports list under the report's name. Read off the report's own rows, so it says what the
 * report shows: Spending Trends the last whole month against the one before, Income vs. Expense the average Net Income, Net
 * Worth the last month against the first. Null for the other reports, and when there is nothing to say.
 */
export function reportTakeaway(report: Report, today: string, monthName: (month: string) => string): NotePart[] | null {
  const total = report.rows.find(
    (r) =>
      r.kind === 'total' &&
      r.label ===
        (report.kind === 'income-expense' ? 'Net Income' : report.kind === 'net-worth' ? 'Net Worth' : 'TOTAL'),
  );
  const n = report.months.length;
  if (!total || n === 0) return null;
  const cents = (x: number) => Math.round(x * 100) / 100;
  if (report.kind === 'spending-trends') {
    // A month still under way is no match for a whole one: the sentence is about the last whole month, when there is one.
    const k = n >= 2 && report.months[n - 1] === today.slice(0, 7) ? n - 1 : n;
    const last = total.values[k - 1];
    const month = report.months[k - 1];
    const when = month === today.slice(0, 7) ? ` so far in ${monthName(month)}` : ` in ${monthName(month)}`;
    if (k < 2) return ['You spent ', { amount: last }, `${when}.`];
    const by = cents(last - total.values[k - 2]);
    const before = monthName(report.months[k - 2]);
    if (by === 0) return ['You spent ', { amount: last }, `${when}, the same as ${before}.`];
    return [
      'You spent ',
      { amount: last },
      `${when}, `,
      { amount: Math.abs(by) },
      ` ${by > 0 ? 'more' : 'less'} than ${before}.`,
    ];
  }
  if (report.kind === 'income-expense') {
    // The total over the months, as the report's own head says it; the row's average adds up rounded averages, as desktop's table does.
    // Rounded only as it is written, as there: rounding twice can part them by a cent.
    const net = total.total / n;
    if (cents(net) === 0) return ['On average, you spend what you make.'];
    return net > 0
      ? ['On average, you make ', { amount: net }, ' a month more than you spend.']
      : ['On average, you spend ', { amount: -net }, ' a month more than you make.'];
  }
  if (report.kind === 'net-worth') {
    const now = total.values[n - 1];
    if (n < 2) return ['Your net worth is ', { amount: now }, '.'];
    const by = cents(now - total.values[0]);
    const since = monthName(report.months[0]);
    if (by === 0) return ['Your net worth is ', { amount: now }, `, the same as in ${since}.`];
    return [
      'Your net worth is ',
      { amount: now },
      `, ${by > 0 ? 'up' : 'down'} `,
      { amount: Math.abs(by) },
      ` since ${since}.`,
    ];
  }
  return null;
}
