// An Actual Budget export put in new YNAB's shape (nynab-types.ts), so it is made into a YNAB 4 budget by the one writer
// new YNAB's budgets go through (nynab.ts), with its preview and its checks. Nothing is written here. What differs:
// - Actual's income categories are YNAB 4's Income: Available this month, each one's name kept at the front of the memo;
//   those set to hold their income are Income: Available next month, which comes to the same To Budget.
// - A category's month set to keep its overspending is YNAB 4's own setting for it. Actual keeps it for each month alone,
//   YNAB 4 from a month on, so it is written wherever it turns on or off.
// - Money held by hand has no place in YNAB 4: it is told to the check, which explains the difference with it.
// - YNAB 4 keeps a transfer's two sides alike. Two that aren't (one is a split, or their amounts differ) come in as plain
//   transactions, so no money changes place.
import { addMonths } from '../core/months';
import type { AccountType } from '../core/schema';
import { type ActualMonthFigures, actualFirstMonth, actualMonths } from './actual-math';
import { actualDatesRefused } from './import-dates';
import {
  type CategoryRules,
  categoryRules,
  guid,
  INCOME,
  milli,
  NEXT_MONTH_INCOME,
  type PayeeBook,
  payeeBook,
  plural,
  transactionsOf,
} from './actual-transactions';
import { pairTransfers } from './actual-transfers';
import type {
  ActualBudget,
  ActualCategory,
  ActualCategoryGroup,
  ActualRecurrence,
  ActualSchedule,
  ActualTransaction,
} from './actual-types';
import type {
  NynabAccount,
  NynabBudget,
  NynabCategory,
  NynabCategoryGroup,
  NynabFrequency,
  NynabMonth,
  NynabScheduled,
  NynabTransaction,
} from '../core/nynab-types';

const INTERNAL = 'actual/internal';

const currencyOf = (src: ActualBudget): NynabBudget['currency_format'] =>
  src.preferences.currencyCode ? { iso_code: src.preferences.currencyCode, decimal_digits: 2 } : null;

/** A budget that can't be imported, with why: its name and currency, for the screens, and nothing else worked out. */
const refusedBudget = (src: ActualBudget, refused: string): NynabBudget => ({
  id: 'actual',
  name: src.name,
  currency_format: currencyOf(src),
  date_format: null,
  accounts: [],
  payees: [],
  category_groups: [],
  categories: [],
  months: [],
  transactions: [],
  subtransactions: [],
  scheduled_transactions: [],
  scheduled_subtransactions: [],
  from: {
    app: 'Actual',
    tracking: src.preferences.budgetType === 'tracking',
    nextMonthIncome: NEXT_MONTH_INCOME,
    held: {},
    uncategorized: {},
    dropped: [],
    changed: [],
    refused,
  },
});

/** What Actual has noted on `id` (ActualBudget.notes). */
const noteOn = (notes: ActualBudget['notes'], id: string) => notes[id]?.trim() || null;
const categoryIn = (
  group: string,
  id: string,
  name: string,
  note: string | null = null,
  hidden = false,
): NynabCategory => ({
  id,
  category_group_id: group,
  name,
  hidden,
  deleted: false,
  note,
  budgeted: 0,
  balance: 0,
});

/** The type an account starts with, since Actual keeps none. */
export const actualAccountType = (offBudget: boolean): AccountType => (offBudget ? 'OtherAsset' : 'Checking');

/**
 * The export as a budget `nynabToBudget` takes, on the day `today`. `types` gives accounts their types by Actual's id;
 * the rest get `actualAccountType`. Each call makes a new object, which the conversion's cache is kept by: keep it.
 */
export function actualToNynab(
  src: ActualBudget,
  today: string,
  types: Readonly<Record<string, AccountType>> = {},
): NynabBudget {
  const refused = actualDatesRefused(src, today);
  if (refused) return refusedBudget(src, refused);
  const tracking = src.preferences.budgetType === 'tracking';
  const groupIds = new Set(src.categoryGroups.map((g) => g.id));
  const categories = src.categories.filter((c) => groupIds.has(c.groupId));
  const expense = new Set(categories.filter((c) => !c.isIncome).map((c) => c.id));
  const onBudget = new Map(src.accounts.map((a) => [a.id, !a.offBudget]));

  // Actual's figures. A tracking budget has none of this kind: worked out as if nothing was budgeted, they still check
  // that every category's money comes out right.
  const first = actualFirstMonth(src, today);
  const budgeted = tracking ? [] : src.budgeted.filter((b) => b.month >= first && expense.has(b.categoryId));
  const counted: ActualBudget = {
    ...src,
    categories,
    budgeted: tracking ? [] : src.budgeted,
    buffered: tracking ? [] : src.buffered,
  };
  const through = lastMonth(src, budgeted, tracking, today);
  const figures = actualMonths(counted, today, through);
  const unbudgeted = budgetLeftOut(src, tracking, first, expense);

  // The transactions come before the schedules: each adds the payees it needs, in that order.
  const rules = categoryRules(categories, figures);
  const payees = payeeBook(src);
  const transfers = pairTransfers(src.transactions, onBudget);
  const entries = transactionsOf(src.transactions, transfers, onBudget, rules, payees);
  const { transactions, subtransactions } = entries;

  // Months, from the first with anything in it: what was budgeted, and Actual's figures to check against.
  const used =
    [
      ...transactions.map((t) => t.date.slice(0, 7)),
      ...budgeted.filter((b) => b.amount || b.carryover).map((b) => b.month),
    ].sort()[0] ?? through;
  const { months, held, uncategorized } = monthsOf(
    figures.filter((m) => m.month >= used),
    entries.uncategorizedIn,
    src.notes,
  );

  const schedules = schedulesOf(src.schedules, src.transactions, today, onBudget);
  const scheduled = scheduledOf(schedules.kept, onBudget, rules, payees);

  return {
    id: 'actual',
    name: src.name,
    currency_format: currencyOf(src),
    date_format: src.preferences.dateFormat ? { format: src.preferences.dateFormat.toUpperCase() } : null,
    accounts: accountsOf(src, transactions, types),
    payees: [...payees.payees],
    category_groups: groupsOf(src.categoryGroups, categories, src.notes),
    categories: categoriesOf(categories, src.notes),
    months,
    transactions: transactions.map((t) => ({
      ...t,
      account_id: guid(t.account_id),
      transfer_account_id: t.transfer_account_id ? guid(t.transfer_account_id) : null,
    })),
    subtransactions: subtransactions.map((s) => ({
      ...s,
      transfer_account_id: s.transfer_account_id ? guid(s.transfer_account_id) : null,
    })),
    scheduled_transactions: scheduled,
    scheduled_subtransactions: [],
    from: {
      app: 'Actual',
      tracking,
      nextMonthIncome: NEXT_MONTH_INCOME,
      held,
      uncategorized,
      dropped: [
        ...unbudgeted.dropped,
        ...entries.dropped,
        ...notesLeftOut(src, categories, months),
        ...schedules.dropped,
        ...unreadLeftOut(src.unread),
      ],
      changed: [...unbudgeted.changed, ...entries.changed, ...heldWords(held), ...schedules.changed],
    },
  };
}

/** The accounts, with the balances `transactions` give them, which are by Actual's account ids. */
function accountsOf(
  src: ActualBudget,
  transactions: readonly NynabTransaction[],
  types: Readonly<Record<string, AccountType>>,
): NynabAccount[] {
  return src.accounts.map((a) => {
    const mine = transactions.filter((t) => t.account_id === a.id);
    const sum = (cleared: boolean) =>
      mine.reduce((n, t) => ((t.cleared !== 'uncleared') === cleared ? n + t.amount : n), 0);
    // Invalid, its time NaN, for text that is no number or one past what a date holds.
    const reconciled = new Date(Number(a.lastReconciled));
    return {
      id: guid(a.id),
      name: a.name,
      type: a.offBudget ? 'otherAsset' : 'checking',
      ynab4Type: types[a.id] ?? actualAccountType(a.offBudget),
      on_budget: !a.offBudget,
      closed: a.closed,
      note: noteOn(src.notes, `account-${a.id}`),
      balance: sum(true) + sum(false),
      cleared_balance: sum(true),
      uncleared_balance: sum(false),
      last_reconciled_at: reconciled.getTime() > 0 ? reconciled.toISOString() : null,
      deleted: false,
    };
  });
}

/** The groups, with Actual's income group replaced by YNAB's own (the writer makes that YNAB 4's income). */
function groupsOf(
  groups: readonly ActualCategoryGroup[],
  categories: readonly ActualCategory[],
  notes: ActualBudget['notes'],
): NynabCategoryGroup[] {
  const own = groups.filter((g) => categories.some((c) => c.groupId === g.id && !c.isIncome) || !g.isIncome);
  return [
    { id: INTERNAL, name: 'Internal Master Category', hidden: false, internal: true, deleted: false },
    ...own.map((g) => ({ id: g.id, name: g.name, hidden: g.hidden, note: noteOn(notes, g.id), deleted: false })),
  ];
}

/** YNAB's two income categories, which every one of Actual's goes to, then the rest. */
function categoriesOf(categories: readonly ActualCategory[], notes: ActualBudget['notes']): NynabCategory[] {
  return [
    categoryIn(INTERNAL, INCOME, 'Inflow: Ready to Assign', noteOn(notes, INCOME)),
    categoryIn(INTERNAL, NEXT_MONTH_INCOME, 'Next month', noteOn(notes, NEXT_MONTH_INCOME)),
    ...categories
      .filter((c) => !c.isIncome)
      .map((c) => categoryIn(c.groupId, c.id, c.name, noteOn(notes, c.id), c.hidden)),
  ];
}

/** The notes with nowhere to go: those on income categories and groups, and on months that aren't brought over. */
function notesLeftOut(
  src: ActualBudget,
  categories: readonly ActualCategory[],
  months: readonly NynabMonth[],
): string[] {
  const left: string[] = [];
  const income = new Set(categories.filter((c) => c.isIncome).map((c) => c.id));
  const incomeNotes =
    src.categoryGroups.filter((g) => g.isIncome && noteOn(src.notes, g.id)).length +
    [...income].filter((id) => noteOn(src.notes, id)).length;
  if (incomeNotes)
    left.push(`Notes of ${plural(incomeNotes, 'income category or group', 'income categories and groups')}.`);
  const written = new Set(months.map((m) => m.month.slice(0, 7)));
  const lostNotes = Object.keys(src.notes).filter(
    (id) => /^budget-\d{4}-\d{2}$/.test(id) && !written.has(id.slice('budget-'.length)),
  ).length;
  if (lostNotes)
    left.push(`Notes of ${plural(lostNotes, 'month')} with nothing else in ${lostNotes === 1 ? 'it' : 'them'}.`);
  return left;
}

/** What becomes of the money held by hand, for the report. */
function heldWords(held: Readonly<Record<string, number>>): string[] {
  const months = Object.values(held).filter(Boolean).length;
  return months
    ? [
        `Money you held for later in ${plural(months, 'month')} is in that month’s Available to Budget, since YNAB4 can’t hold any. Later months are the same.`,
      ]
    : [];
}

/** What the export has that isn't read, for the report. */
function unreadLeftOut(unread: ActualBudget['unread']): string[] {
  const left: string[] = [];
  if (unread.rules) left.push(`${plural(unread.rules, 'rule')} (for payees, categories and the like).`);
  if (unread.templates)
    left.push(
      `Budget templates and goals of ${plural(unread.templates, 'category', 'categories')}. Those written in a category’s note are still in it.`,
    );
  if (unread.payeeLocations) left.push(`${plural(unread.payeeLocations, 'payee location')}.`);
  return left;
}

/** What was budgeted that doesn't come over, for the report. */
function budgetLeftOut(
  src: ActualBudget,
  tracking: boolean,
  first: string,
  expense: ReadonlySet<string>,
): { dropped: string[]; changed: string[] } {
  const amounts = src.budgeted.filter((b) => b.amount && expense.has(b.categoryId));
  if (tracking)
    return {
      changed: [
        'This is a tracking budget in Actual, which YNAB4 doesn’t have: its accounts, categories and transactions come in, with nothing budgeted.',
      ],
      dropped: amounts.length
        ? [
            `Amounts budgeted in ${plural(amounts.length, 'category-month')}: a tracking budget plans spending, and YNAB4 budgets the money you have.`,
          ]
        : [],
    };
  const early = amounts.filter((b) => b.month < first).length;
  return {
    changed: [],
    dropped: early
      ? [`Amounts budgeted in ${plural(early, 'category-month')} before ${first}, which Actual doesn’t count either.`]
      : [],
  };
}

/** The last month to bring over: one past the last with anything in it, or past this one, so what carries on is checked too. */
function lastMonth(src: ActualBudget, budgeted: ActualBudget['budgeted'], tracking: boolean, today: string): string {
  const months = [
    today.slice(0, 7),
    ...src.transactions.map((t) => t.date.slice(0, 7)),
    ...budgeted.filter((b) => b.amount).map((b) => b.month),
  ];
  if (!tracking) {
    months.push(...src.buffered.filter((b) => b.buffered).map((b) => b.month));
    // Where a category starts or stops keeping its overspending. (Actual sets it on every month it has made, a year ahead.)
    const on = new Set(budgeted.filter((b) => b.carryover).map((b) => `${b.month}/${b.categoryId}`));
    months.push(
      ...budgeted
        .filter((b) => b.carryover !== on.has(`${addMonths(b.month, -1)}/${b.categoryId}`))
        .map((b) => b.month),
    );
  }
  return addMonths(
    months.reduce((a, b) => (a > b ? a : b)),
    1,
  );
}

/**
 * Actual's months in new YNAB's shape, oldest first, with the money held by hand in each and the money with no category up
 * to it, in milliunits. `uncategorizedIn` is what each month alone has with no category, in hundredths.
 */
function monthsOf(
  figures: readonly ActualMonthFigures[],
  uncategorizedIn: ReadonlyMap<string, number>,
  notes: ActualBudget['notes'],
): { months: NynabMonth[]; held: Record<string, number>; uncategorized: Record<string, number> } {
  const held: Record<string, number> = {};
  const uncategorized: Record<string, number> = {};
  let noCategory = 0;
  // Whether each category keeps its overspending: YNAB 4 is told only where that changes.
  const keeps = new Map<string, boolean>();
  const months = figures.map((m): NynabMonth => {
    noCategory += milli(uncategorizedIn.get(m.month) ?? 0);
    uncategorized[m.month] = noCategory;
    held[m.month] = milli(m.heldByHand);
    return {
      month: `${m.month}-01`,
      note: noteOn(notes, `budget-${m.month}`),
      to_be_budgeted: milli(m.toBudget),
      categories: [...m.categories].map(([id, f]) => {
        const was = keeps.get(id) ?? false;
        keeps.set(id, f.carryover);
        return {
          ...categoryIn('', id, ''),
          budgeted: milli(f.budgeted),
          balance: milli(f.balance),
          overspending: f.carryover === was ? null : f.carryover ? 'Confined' : 'AffectsBuffer',
        };
      }),
    };
  });
  return { months, held, uncategorized };
}

type KeptSchedule = {
  schedule: ActualSchedule;
  accountId: string;
  /** The other account, when YNAB 4 can make it a transfer. */
  transferAccountId: string | null;
  /** The day it is next due here, and how it repeats from then. */
  date: string;
  frequency: NynabFrequency;
  /** It only reminds: Actual doesn't enter it by itself. */
  remind: boolean;
};

/** The schedules in new YNAB's shape. Those that need an account as payee have it added to the payee book. */
function scheduledOf(
  kept: readonly KeptSchedule[],
  onBudget: ReadonlyMap<string, boolean>,
  rules: CategoryRules,
  { payeeOf }: PayeeBook,
): NynabScheduled[] {
  return kept.map(({ schedule: s, accountId, transferAccountId, date, frequency, remind }) => ({
    id: s.id,
    date_first: date,
    date_next: date,
    frequency,
    amount: milli(s.amount),
    memo: rules.memoOf(s.memo, s.hasSplits ? null : s.categoryId, onBudget.get(accountId) ?? false).text,
    account_id: guid(accountId),
    payee_id: transferAccountId ? null : payeeOf(s),
    category_id: s.hasSplits ? null : rules.categoryOf(s.categoryId, null),
    transfer_account_id: transferAccountId ? guid(transferAccountId) : null,
    deleted: false,
    remind,
  }));
}

/** The schedules YNAB 4 can hold, and for the report, what is left out and what isn't exactly as it was. */
function schedulesOf(
  schedules: readonly ActualSchedule[],
  transactions: readonly ActualTransaction[],
  today: string,
  onBudget: ReadonlyMap<string, boolean>,
): { kept: KeptSchedule[]; dropped: string[]; changed: string[] } {
  const kept: KeptSchedule[] = [];
  const left: string[] = [];
  const loose: string[] = [];
  const reminding: string[] = [];
  for (const s of schedules) {
    const name = `“${s.name || 'Unnamed'}”`;
    const paid = isPaid(s, transactions);
    // One that only reminds stays due from the day it was missed; any other comes in from today on.
    const remind = !s.posts;
    const when = repeats(s, remind && s.nextDate && s.nextDate < today ? s.nextDate : today, paid);
    if (!s.accountId) left.push(`${name} names no account`);
    else if (typeof when === 'string') left.push(`${name} ${when}`);
    else {
      if (!paid && s.nextDate && s.nextDate < when.date && s.nextDate < today)
        loose.push(`${name} was due ${s.nextDate} and isn’t paid: it comes in from ${when.date}`);
      if (!remind && when.date === today)
        loose.push(
          `${name} is due today and isn’t paid: YNAB4 enters it in its account as soon as the budget is opened, which changes the balance`,
        );
      if (when.but) loose.push(`${name} ${when.but}`);
      if (s.amountKind !== 'is')
        loose.push(
          `${name} has ${s.amountKind === 'isapprox' ? 'an approximate amount' : 'a range of amounts'}, and YNAB4 one amount`,
        );
      if (s.hasSplits) loose.push(`${name} is split by its rule, and comes in with no category`);
      if (remind) reminding.push(name);
      const to = s.transferAccountId;
      kept.push({
        schedule: s,
        accountId: s.accountId,
        transferAccountId: to && to !== s.accountId && onBudget.has(to) ? to : null,
        date: when.date,
        frequency: when.frequency,
        remind,
      });
    }
  }
  const dropped = left.length ? [`${plural(left.length, 'schedule')}: ${left.join('; ')}.`] : [];
  const changed = loose.length ? [`Schedules that aren’t exactly as in Actual: ${loose.join('; ')}.`] : [];
  if (reminding.length) {
    const one = reminding.length === 1;
    changed.push(
      `${plural(reminding.length, 'schedule')} only ${one ? 'reminds' : 'remind'} you here too, and ${one ? 'stays' : 'stay'} due until you enter or skip ${one ? 'it' : 'them'}: ${reminding.join(', ')}. YNAB4 on a computer enters every schedule on its day, these too.`,
    );
  }
  return { kept, dropped, changed };
}

/**
 * Whether the schedule's next day is paid already, by Actual's own test (loot-core/src/shared/schedules.ts,
 * getHasTransactionsQuery): Actual moves a schedule on only once that day is past.
 */
function isPaid(s: ActualSchedule, transactions: readonly ActualTransaction[]): boolean {
  if (!s.nextDate) return false;
  const from = s.dateExact || s.posts ? s.nextDate : shift(s.nextDate, -2);
  return transactions.some((t) => t.scheduleId === s.id && t.date >= from);
}

type Repeats = { frequency: NynabFrequency; date: string; but?: string };

const DAYS: Partial<Record<number, NynabFrequency>> = {
  1: 'daily',
  7: 'weekly',
  14: 'everyOtherWeek',
  28: 'every4Weeks',
};
const MONTHS: Partial<Record<number, NynabFrequency>> = {
  1: 'monthly',
  2: 'everyOtherMonth',
  3: 'every3Months',
  4: 'every4Months',
  6: 'twiceAYear',
  12: 'yearly',
  24: 'everyOtherYear',
};

/** When YNAB 4 can repeat a schedule, from its next day on or after `today` (the one after, when that is `paid`); else why it can't, to follow its name. */
export function repeats(s: Pick<ActualSchedule, 'date' | 'nextDate'>, today: string, paid = false): Repeats | string {
  if (s.date === null) return 'has no date';
  if (typeof s.date === 'string' && paid) return 'is paid';
  if (typeof s.date === 'string') return s.date < today ? 'is past its date' : { frequency: 'never', date: s.date };
  const r = s.date;
  if (r.endMode && r.endMode !== 'never') return 'ends, and YNAB4’s go on until deleted';
  const every = r.interval && r.interval > 0 ? r.interval : 1;
  const next = s.nextDate && paid ? shift(s.nextDate, 1) : s.nextDate;
  const from = next && next > today ? next : today;
  const first = (days: Generator<string>): string => {
    for (const day of days) if (day >= r.start && offWeekend(day, r) >= from) return day;
    return from;
  };
  const weekends = r.skipWeekend ? 'moves off weekends in Actual, and YNAB4’s stays on its day' : undefined;
  if (r.frequency === 'daily' || r.frequency === 'weekly') {
    const step = r.frequency === 'weekly' ? every * 7 : every;
    const frequency = DAYS[step];
    if (!frequency) return `repeats every ${every} ${r.frequency === 'weekly' ? 'weeks' : 'days'}, which YNAB4 can’t`;
    return { frequency, date: first(everyDays(r.start, step)), ...(weekends && { but: weekends }) };
  }
  const step = r.frequency === 'yearly' ? every * 12 : every;
  const frequency = MONTHS[step];
  if (!frequency) return `repeats every ${every} ${r.frequency === 'yearly' ? 'years' : 'months'}, which YNAB4 can’t`;
  const patterns = r.frequency === 'monthly' ? (r.patterns ?? []) : [];
  if (patterns.some((p) => p.type !== 'day')) return 'falls on a weekday of the month, which YNAB4 can’t repeat';
  // The month's last day is counted as a 32nd: it is in every month, where a 31st isn't.
  const days = [...new Set(patterns.map((p) => (p.value === -1 ? LAST : p.value)))].sort((a, b) => a - b);
  if (days.some((d) => d < 1)) return 'counts days from the end of the month, which YNAB4 can’t';
  if (days.length > 1) {
    // YNAB 4's twice a month is a day up to the 15th and the one 15 days after it, or the month's last.
    const [a, b] = days;
    const last = a === 15 && b >= 30;
    if (days.length > 2 || step !== 1 || a > 15 || (b !== a + 15 && !last))
      return `falls on days ${days.join(', ')} of the month, which YNAB4 can’t repeat together`.replace(
        String(LAST),
        'the last',
      );
    const but = [
      weekends,
      b === LAST || b === 31
        ? 'has its second day on the 30th here, or the last of February'
        : b === 30
          ? 'has its second day on the last of February here, where Actual skips it'
          : undefined,
    ]
      .filter(Boolean)
      .join(', and ');
    return {
      frequency: 'twiceAMonth',
      date: first(monthDays(r.start, 1, [a, b === LAST ? LAST : a + 15])),
      ...(but && { but }),
    };
  }
  const day = days[0] ?? Number(r.start.slice(8));
  const but = [
    weekends,
    day === LAST
      ? 'may stay on an earlier day here after a shorter month'
      : day > 28 && (step < 12 || r.start.slice(5) === '02-29')
        ? 'skips months without that day in Actual, and here falls near their end'
        : undefined,
  ]
    .filter(Boolean)
    .join(', and ');
  return { frequency, date: first(monthDays(r.start, step, [day])), ...(but && { but }) };
}

/** Where Actual moves a schedule's day off a weekend (loot-core/src/shared/schedules.ts, getDateWithSkippedWeekend). */
function offWeekend(day: string, r: ActualRecurrence): string {
  if (!r.skipWeekend) return day;
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  if (weekday !== 0 && weekday !== 6) return day;
  const by = r.weekendSolveMode === 'before' ? (weekday === 6 ? -1 : -2) : weekday === 6 ? 2 : 1;
  return shift(day, by);
}
const shift = (day: string, by: number): string => {
  const t = new Date(`${day}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + by);
  return t.toISOString().slice(0, 10);
};
/** No schedule is looked for past this many occurrences: a daily one for a century. */
const LOOKED = 36_600;
function* everyDays(start: string, step: number): Generator<string> {
  const t = new Date(`${start}T00:00:00Z`);
  for (let i = 0; i < LOOKED; i++) {
    yield t.toISOString().slice(0, 10);
    t.setUTCDate(t.getUTCDate() + step);
  }
}
/** The day after any month's 31st, for the last of each. */
const LAST = 32;
/** `days` of every `step`th month from the one `start` is in; a month without one is passed over, as Actual does. */
function* monthDays(start: string, step: number, days: number[]): Generator<string> {
  for (let i = 0; i < LOOKED; i++) {
    const month = addMonths(start.slice(0, 7), i * step);
    const [y, m] = month.split('-').map(Number);
    const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
    for (const d of days)
      if (d <= length || d === LAST) yield `${month}-${String(Math.min(d, length)).padStart(2, '0')}`;
  }
}
