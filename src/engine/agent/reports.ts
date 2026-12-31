import type { ReportRow } from '../budget/reports';
import { SPLIT, type UNCATEGORIZED, addMonths, roundAmount } from '../budget/model';
import { describeTarget } from '../budget/plan';
import { HIDDEN_MASTER, type Recurrence, STARTING_BALANCE_PAYEE, nextOccurrence, occurrencesInRange } from '../core';
import { MANUAL_ADJUSTMENT_PAYEE, RECONCILE_ADJUSTMENT_PAYEE } from '../core/schema';
import type { AgentContext } from './types';
import { accountList, allCategories, requireView } from './util';

export interface SpendingInput {
  months?: number | string;
}

export interface SpendingCategory {
  id: string;
  name: string;
  group: string | null;
  values: number[];
  byMonth: Record<string, number>;
  average: number;
  total: number;
  overspent: boolean;
  overspentMonths: string[];
}

export interface SpendingResult {
  summary: string;
  months: string[];
  categories: SpendingCategory[];
  total: { values: number[]; byMonth: Record<string, number>; average: number; total: number } | null;
}

function flattenLeaves(rows: ReportRow[]): ReportRow[] {
  const out: ReportRow[] = [];
  const walk = (list: ReportRow[]) => {
    for (const r of list) {
      if (r.kind === 'line') out.push(r);
      else if (r.kind === 'group') {
        if (r.children.length) walk(r.children);
        else out.push(r);
      }
    }
  };
  walk(rows);
  return out;
}

interface TableRow {
  label: string;
  total: string;
  /** One for each month, all ending in a mark or a space, so the figures line up. */
  cells: string[];
}

/** Months side by side in one table: more would wrap in a terminal, so the rest go in another below. */
const MONTHS_ACROSS = 6;

/** A row for each category and a column for each month, with the total in the first table. */
function monthTables(months: string[], rows: TableRow[]): string[] {
  const lines: string[] = [];
  for (let at = 0; at < months.length; at += MONTHS_ACROSS) {
    const end = at + MONTHS_ACROSS;
    const table = [
      ['', ...(at ? [] : ['Total']), ...months.slice(at, end).map((m) => `${m} `)],
      ...rows.map((r) => [r.label, ...(at ? [] : [r.total]), ...r.cells.slice(at, end)]),
    ];
    const widths = table[0].map((_, i) => Math.max(...table.map((row) => row[i].length)));
    lines.push('');
    for (const row of table)
      lines.push(
        row
          .map((cell, i) => (i ? cell.padStart(widths[i]) : cell.padEnd(widths[i])))
          .join('  ')
          .trimEnd(),
      );
  }
  return lines;
}

export function spending(ctx: AgentContext, input: SpendingInput = {}): SpendingResult {
  const view = requireView(ctx);
  const choices = ctx.budget.reportChoices();
  if (!choices) throw new Error('The budget has not been read yet.');
  const count = Math.max(1, Math.min(60, Number(input.months ?? 12) || 12));
  const thisMonth = view.today.slice(0, 7);
  let from = addMonths(thisMonth, -(count - 1));
  if (choices.months.length && from < choices.months[0]) from = choices.months[0];
  let to = thisMonth;
  if (choices.months.length && to > choices.months[choices.months.length - 1])
    to = choices.months[choices.months.length - 1];
  const report = ctx.budget.report('spending-by-category', {
    from,
    to,
    accounts: null,
    categories: null,
    payees: null,
  });
  if (!report) throw new Error('The spending report could not be read.');
  const monthRows = new Map(view.months.map((m) => [m.month, m]));
  const hiddenIds = view.hiddenCategories.map((c) => c.id);
  const categories: SpendingCategory[] = flattenLeaves(report.rows).map((row) => {
    const id = row.key ?? row.label;
    const overspentMonths: string[] = [];
    for (const month of report.months) {
      const m = monthRows.get(month);
      if (!m) continue;
      if (id === HIDDEN_MASTER) {
        if (hiddenIds.some((hid) => (m.categories[hid]?.[2] ?? 0) < 0)) overspentMonths.push(month);
      } else {
        const cell = m.categories[id];
        if (cell && cell[2] < 0) overspentMonths.push(month);
      }
    }
    const group = row.master ?? (row.kind === 'group' ? row.label : null);
    return {
      id,
      name: row.label,
      group,
      values: row.values,
      byMonth: Object.fromEntries(report.months.map((m, i) => [m, row.values[i] ?? 0])),
      average: row.average,
      total: row.total,
      overspent: overspentMonths.length > 0,
      overspentMonths,
    };
  });
  const totalRow = report.rows.find((r) => r.kind === 'total');
  const total = totalRow
    ? {
        values: totalRow.values,
        byMonth: Object.fromEntries(report.months.map((m, i) => [m, totalRow.values[i] ?? 0])),
        average: totalRow.average,
        total: totalRow.total,
      }
    : null;
  const f = view.currency.format;
  const ranked = [...categories].sort((a, b) => b.total - a.total);
  const shown = ranked.slice(0, 20);
  const rows: TableRow[] = shown.map((c) => ({
    label: `${c.group ? `${c.group}: ` : ''}${c.name}`,
    total: f(c.total),
    cells: report.months.map((m, i) => `${f(c.values[i] ?? 0)}${c.overspentMonths.includes(m) ? '*' : ' '}`),
  }));
  if (total) rows.push({ label: 'Total', total: f(total.total), cells: total.values.map((v) => `${f(v)} `) });
  const lines = [
    `Spending by category, ${report.months[0] ?? from} to ${report.months[report.months.length - 1] ?? to}`,
    ...monthTables(report.months, rows),
  ];
  if (ranked.length > 20) lines.push('', `… ${ranked.length - 20} more, counted in the total (use --json for all)`);
  if (shown.some((c) => c.overspent)) lines.push('', '* overspent that month');
  return { summary: lines.join('\n'), months: report.months, categories, total };
}

export interface RunwayResult {
  summary: string;
  today: string;
  cashOnBudget: number;
  averageMonthlySpend: number | null;
  minimumMonthlySpend: number | null;
  runwayMonthsAtAverage: number | null;
  runwayMonthsAtMinimum: number | null;
  daysOfBuffering: {
    balance: number;
    averageDailyOutflow: number;
    days: number | null;
    spendingDays: number;
    daysOfBudgeting: number;
  };
  ageOfMoney: number | null;
  spendMonths: { month: string; spend: number }[];
}

function lastDayOfMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

export function runway(ctx: AgentContext): RunwayResult {
  const view = requireView(ctx);
  const f = view.currency.format;
  const digits = view.currency.digits;
  const days = view.daysOfBuffering;
  const cashOnBudget = days?.balance ?? view.accountTotals.onBudget;
  const thisMonth = view.today.slice(0, 7);
  // Whole months only, the latest 12: this month's spending so far would make the minimum (and the runway) look far
  // better than it is early in a month.
  const spendMonths = view.months
    .filter((m) => m.month < thisMonth && m.hasData && roundAmount(-m.outflows, digits) > 0)
    .slice(-12)
    .map((m) => ({ month: m.month, spend: roundAmount(-m.outflows, digits) }));
  const spends = spendMonths.map((m) => m.spend);
  const averageMonthlySpend = spends.length
    ? roundAmount(spends.reduce((s, n) => s + n, 0) / spends.length, digits)
    : null;
  const minimumMonthlySpend = spends.length ? Math.min(...spends) : null;
  const runwayMonthsAtAverage =
    averageMonthlySpend && averageMonthlySpend > 0 ? Number((cashOnBudget / averageMonthlySpend).toFixed(1)) : null;
  const runwayMonthsAtMinimum =
    minimumMonthlySpend && minimumMonthlySpend > 0 ? Number((cashOnBudget / minimumMonthlySpend).toFixed(1)) : null;
  const current = view.months.find((m) => m.month === thisMonth);
  const engineDays = days ?? {
    balance: cashOnBudget,
    averageDailyOutflow: 0,
    days: null,
    spendingDays: 0,
    daysOfBudgeting: 0,
  };
  const lines = [`Cash on budget: ${f(cashOnBudget)}`];
  if (averageMonthlySpend === null) lines.push('No monthly spending history yet.');
  else {
    lines.push(
      `Average monthly spend: ${f(averageMonthlySpend)}${runwayMonthsAtAverage === null ? '' : ` — about ${runwayMonthsAtAverage} month${runwayMonthsAtAverage === 1 ? '' : 's'}`}`,
    );
    lines.push(
      `Minimum monthly spend: ${f(minimumMonthlySpend ?? 0)}${runwayMonthsAtMinimum === null ? '' : ` — about ${runwayMonthsAtMinimum} month${runwayMonthsAtMinimum === 1 ? '' : 's'}`}`,
    );
  }
  lines.push(
    `Days of Buffering: ${engineDays.days === null ? '— (needs at least 15 days of spending history)' : `${engineDays.days} days`}`,
  );
  lines.push(
    `Age of Money: ${current?.ageOfMoney === null || current?.ageOfMoney === undefined ? '—' : `${current.ageOfMoney} days`}`,
  );
  return {
    summary: lines.join('\n'),
    today: view.today,
    cashOnBudget,
    averageMonthlySpend,
    minimumMonthlySpend,
    runwayMonthsAtAverage,
    runwayMonthsAtMinimum,
    daysOfBuffering: {
      balance: engineDays.balance,
      averageDailyOutflow: engineDays.averageDailyOutflow,
      days: engineDays.days,
      spendingDays: engineDays.spendingDays,
      daysOfBudgeting: engineDays.daysOfBudgeting,
    },
    ageOfMoney: current?.ageOfMoney ?? null,
    spendMonths,
  };
}

export interface UpcomingInput {
  /** Leaves out what is only guessed from past years. */
  scheduled?: boolean;
}

export interface UpcomingItem {
  kind: 'scheduled' | 'yearly-looking';
  id: string;
  payee: string;
  categoryId: string | null;
  category: string | null;
  amount: number;
  frequency: string;
  nextDate: string;
  occurrencesNext12Months: number;
  setAside: number | null;
  /** It is not entered on its day: from `nextDate` on it is due until the person enters or skips it. */
  remind?: true;
}

export interface UpcomingResult {
  summary: string;
  from: string;
  to: string;
  items: UpcomingItem[];
  scheduled: UpcomingItem[];
  yearlyLooking: UpcomingItem[];
  categories: { categoryId: string; category: string; scheduledNext12Months: number; setAside: number }[];
}

function firstOnOrAfter(r: Recurrence, today: string): string | null {
  if (r.frequency === 'Once') return r.date >= today ? r.date : null;
  let at = r.date;
  while (at < today) at = nextOccurrence(r.frequency, at, r.startDay);
  return at;
}

function upcomingLine(item: UpcomingItem, today: string, f: (amount: number) => string): string {
  const repeats =
    item.kind === 'yearly-looking'
      ? ' looks yearly'
      : item.frequency !== 'Once'
        ? ` ${item.frequency.toLowerCase()} ×${item.occurrencesNext12Months}`
        : '';
  const category = item.category ? ` [${item.category}]` : '';
  const reminder = item.remind
    ? item.nextDate <= today
      ? ' (due, a reminder: not entered yet)'
      : ' (a reminder)'
    : '';
  const aside = item.setAside === null ? '' : ` — set aside ${f(item.setAside)}`;
  return `  ${item.nextDate} ${item.payee || '(no payee)'} ${f(item.amount)}${repeats}${category}${reminder}${aside}`;
}

export function upcoming(ctx: AgentContext, input: UpcomingInput = {}): UpcomingResult {
  const view = requireView(ctx);
  const ledger = ctx.budget.ledger();
  const f = view.currency.format;
  const today = view.today;
  const thisMonth = today.slice(0, 7);
  const months = Array.from({ length: 12 }, (_, i) => addMonths(thisMonth, i));
  const end = lastDayOfMonth(months[months.length - 1]);
  const currentMonth = view.months.find((m) => m.month === thisMonth);
  const catName = new Map(allCategories(view).map((c) => [c.id, c.name]));
  const setAside = (categoryId: string | null): number | null =>
    categoryId ? (currentMonth?.categories[categoryId]?.[2] ?? 0) : null;
  const reminders = new Set(view.scheduled.filter((s) => s.remind).map((s) => s.id));
  const scheduled: UpcomingItem[] = [];
  for (const s of ledger.schedules) {
    const { categoryId, recurrence: r } = s;
    // One that only reminds may be past its day, and still to be paid.
    const remind = reminders.has(s.id);
    const from = remind && r.date < today ? r.date : today;
    const nextDate = firstOnOrAfter(r, from);
    if (!nextDate || nextDate > end) continue;
    const occurrences = occurrencesInRange(r, from, end);
    if (occurrences <= 0) continue;
    scheduled.push({
      kind: 'scheduled',
      id: s.id,
      payee: s.payee,
      categoryId,
      category: categoryId ? (catName.get(categoryId) ?? null) : null,
      amount: s.amount,
      frequency: r.frequency,
      nextDate,
      occurrencesNext12Months: occurrences,
      setAside: setAside(categoryId),
      ...(remind && { remind }),
    });
  }
  scheduled.sort((a, b) => (a.nextDate < b.nextDate ? -1 : a.nextDate > b.nextDate ? 1 : 0));

  const scheduledPayees = new Set(scheduled.map((s) => s.payee.toLowerCase()));
  const accounts = new Map(accountList(view).map((a) => [a.id, a]));
  const excluded = new Set([STARTING_BALANCE_PAYEE, MANUAL_ADJUSTMENT_PAYEE, RECONCILE_ADJUSTMENT_PAYEE]);
  const rows = ledger.transactions.filter(
    (r) =>
      r.amount < 0 &&
      !r.transferAccountId &&
      !r.split &&
      r.categoryId !== null &&
      r.categoryId !== SPLIT &&
      r.payeeId !== null &&
      !excluded.has(r.payee) &&
      accounts.get(r.accountId)?.onBudget !== false,
  );
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = `${r.payeeId}|${r.categoryId}`;
    const list = groups.get(key) ?? [];
    list.push(r);
    groups.set(key, list);
  }
  const yearlyLooking: UpcomingItem[] = [];
  const monthNames = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => (a.date < b.date ? -1 : 1));
    if (sorted.length < 2) continue;
    const latest = sorted[sorted.length - 1];
    if (scheduledPayees.has(latest.payee.toLowerCase())) continue;
    for (const mm of monthNames) {
      const sameMonth = sorted.filter((r) => r.date.slice(5, 7) === mm);
      const years = new Set(sameMonth.map((r) => r.date.slice(0, 4)));
      if (years.size < 2) continue;
      // The same day of the month, or the month's last day when it has fewer (31 January's bill falls on 28 February).
      const on = (year: number) => {
        const last = lastDayOfMonth(`${year}-${mm}`);
        return latest.date.slice(8, 10) > last.slice(8, 10) ? last : `${year}-${mm}-${latest.date.slice(8, 10)}`;
      };
      let next = on(Number(today.slice(0, 4)));
      if (next < today) next = on(Number(today.slice(0, 4)) + 1);
      if (next > end) continue;
      const item: UpcomingItem = {
        kind: 'yearly-looking',
        id: `${latest.payeeId}|${latest.categoryId}|${mm}`,
        payee: latest.payee,
        categoryId: latest.categoryId,
        category: latest.category,
        amount: latest.amount,
        frequency: 'Yearly',
        nextDate: next,
        occurrencesNext12Months: 1,
        setAside: setAside(latest.categoryId),
      };
      yearlyLooking.push(item);
      break;
    }
  }
  yearlyLooking.sort((a, b) => (a.nextDate < b.nextDate ? -1 : a.nextDate > b.nextDate ? 1 : 0));
  const categoryTotals = new Map<string, number>();
  for (const month of months) {
    const m = view.months.find((x) => x.month === month);
    if (!m) continue;
    for (const [id, amount] of Object.entries(m.scheduled)) {
      if (amount === 0) continue;
      categoryTotals.set(id, roundAmount((categoryTotals.get(id) ?? 0) + amount, view.currency.digits));
    }
  }
  const categories = [...categoryTotals.entries()]
    .filter(([, amount]) => amount !== 0)
    .map(([categoryId, amount]) => ({
      categoryId,
      category: catName.get(categoryId) ?? categoryId,
      scheduledNext12Months: amount,
      setAside: currentMonth?.categories[categoryId]?.[2] ?? 0,
    }));
  const guesses = input.scheduled ? [] : yearlyLooking;
  const line = (item: UpcomingItem) => upcomingLine(item, today, f);
  const lines = [`Scheduled transactions, ${today} to ${end}: ${scheduled.length}`, ...scheduled.map(line)];
  if (!scheduled.length) lines.push('  none');
  if (guesses.length)
    lines.push(
      `Not scheduled, only guessed from the same month in past years: ${guesses.length}`,
      ...guesses.map(line),
    );
  return {
    summary: lines.join('\n'),
    from: today,
    to: end,
    items: [...scheduled, ...guesses],
    scheduled,
    yearlyLooking: guesses,
    categories,
  };
}

export interface GoalsResult {
  summary: string;
  month: string;
  goals: {
    categoryId: string;
    category: string;
    group: string;
    note?: string;
    target: string;
    progress: Record<string, unknown> | null;
  }[];
}

export function goals(ctx: AgentContext): GoalsResult {
  const view = requireView(ctx);
  const f = view.currency.format;
  const thisMonth = view.today.slice(0, 7);
  const month = view.months.find((m) => m.month === thisMonth);
  const cats = new Map(allCategories(view).map((c) => [c.id, c]));
  const list = Object.entries(view.targets).map(([categoryId, target]) => {
    const cat = cats.get(categoryId);
    const progress = month?.targets?.[categoryId] ?? null;
    return {
      categoryId,
      category: cat?.name ?? categoryId,
      group: cat?.group ?? '',
      ...(cat?.note && { note: cat.note }),
      target: describeTarget(target, f, (m) => m),
      progress: progress as unknown as Record<string, unknown> | null,
    };
  });
  const lines = list.length ? [`Targets for ${thisMonth}: ${list.length}`] : [`No targets are set in this budget.`];
  for (const g of list) {
    const p = g.progress as {
      state?: string;
      asks?: number;
      underfunded?: number;
      funded?: number;
      left?: number;
      percent?: number;
    } | null;
    if (!p) {
      lines.push(`  ${g.group ? `${g.group}: ` : ''}${g.category} — ${g.target}`);
      continue;
    }
    const bits = [`${p.percent ?? 0}% funded`, `need ${f(p.asks ?? 0)}`];
    if ((p.underfunded ?? 0) > 0) bits.push(`${f(p.underfunded ?? 0)} underfunded`);
    if ((p.left ?? 0) > 0) bits.push(`${f(p.left ?? 0)} left`);
    lines.push(`  ${g.group ? `${g.group}: ` : ''}${g.category} — ${g.target} — ${p.state ?? ''} (${bits.join(', ')})`);
  }
  return { summary: lines.join('\n'), month: thisMonth, goals: list };
}

export type { UNCATEGORIZED };
