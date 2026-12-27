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
import { idFromSeed } from '../budget/changes';
import { actualFirstMonth, actualMonths } from './actual-math';
import type { ActualBudget, ActualRecurrence, ActualSchedule, ActualSplit, ActualTransaction } from './actual-types';
import type {
  NynabAccount,
  NynabBudget,
  NynabCategory,
  NynabFrequency,
  NynabMonth,
  NynabPayee,
  NynabScheduled,
  NynabSubtransaction,
  NynabTransaction,
} from '../core/nynab-types';

const INTERNAL = 'actual/internal';
const INCOME = 'actual/income';
const NEXT_MONTH_INCOME = 'actual/income-next-month';

/** Hundredths, as Actual keeps every currency's money, in milliunits. */
const milli = (hundredths: number) => hundredths * 10;
/** A memo with a category's name in front, as a bank file's unknown category goes (importing.ts). */
const named = (name: string, memo: string) => (memo.trim() ? `${name} - ${memo.trim()}` : name);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
/** YNAB 4's ids are GUIDs, as Actual's nearly always are; one that isn't gets one made from it. */
const guid = (id: string) =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? id : idFromSeed(`actual/${id}`);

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
  const dropped: string[] = [];
  const changed: string[] = [];
  const tracking = src.preferences.budgetType === 'tracking';
  const groupIds = new Set(src.categoryGroups.map((g) => g.id));
  const categories = src.categories.filter((c) => groupIds.has(c.groupId));
  const incomeName = new Map(categories.filter((c) => c.isIncome).map((c) => [c.id, c.name.trim()]));
  const expense = new Set(categories.filter((c) => !c.isIncome).map((c) => c.id));
  const onBudget = new Map(src.accounts.map((a) => [a.id, !a.offBudget]));
  const accountName = new Map(src.accounts.map((a) => [a.id, a.name.trim()]));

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
  const holds = new Map(figures.map((m) => [m.month, m.heldIncome]));
  if (tracking) {
    const n = src.budgeted.filter((b) => b.amount && expense.has(b.categoryId)).length;
    changed.push(
      'This is a tracking budget in Actual, which YNAB4 doesn’t have: its accounts, categories and transactions come in, with nothing budgeted.',
    );
    if (n)
      dropped.push(
        `Amounts budgeted in ${plural(n, 'category-month')}: a tracking budget plans spending, and YNAB4 budgets the money you have.`,
      );
  } else {
    const early = src.budgeted.filter((b) => b.month < first && b.amount && expense.has(b.categoryId)).length;
    if (early)
      dropped.push(
        `Amounts budgeted in ${plural(early, 'category-month')} before ${first}, which Actual doesn’t count either.`,
      );
  }

  // Transactions. The income category's name goes where a bank file's unknown category does (importing.ts): "<name> - <memo>".
  const noted = { income: 0 };
  const categoryOf = (id: string | null, month: string): string | null =>
    id === null
      ? null
      : incomeName.has(id)
        ? holds.get(month)?.has(id)
          ? NEXT_MONTH_INCOME
          : INCOME
        : expense.has(id)
          ? id
          : null;
  const memoOf = (memo: string, id: string | null, onBudgetHere: boolean): string => {
    const name = id !== null && onBudgetHere ? incomeName.get(id) : undefined;
    if (!name) return memo;
    noted.income++;
    return named(name, memo);
  };

  // Transfers YNAB 4 can hold: both sides are here and opposite, neither is a split itself, and a category is only where
  // YNAB 4 keeps one, on the budget side of money leaving or entering the budget.
  type Side = { transaction: ActualTransaction; line?: ActualSplit };
  const sides = new Map<string, Side>();
  for (const t of src.transactions) {
    sides.set(t.id, { transaction: t });
    for (const line of t.splits) sides.set(line.id, { transaction: t, line });
  }
  const amountOf = (s: Side) => (s.line ?? s.transaction).amount;
  const linked = new Set<string>();
  /** The account a linked transfer's other side is in: where it is, whatever its payee says. */
  const otherAccount = (transferId: string | null) =>
    transferId ? (sides.get(transferId)?.transaction.accountId ?? null) : null;
  /** The day both sides of a transfer get, where Actual's differ. */
  const movedTo = new Map<string, string>();
  for (const [id, here] of sides) {
    const transferId = (here.line ?? here.transaction).transferId;
    const there = transferId ? sides.get(transferId) : undefined;
    if (!transferId || !there || linked.has(id) || (there.line ?? there.transaction).transferId !== id) continue;
    if (here.transaction.accountId === there.transaction.accountId || amountOf(here) !== -amountOf(there)) continue;
    if (
      (here.line && there.line) ||
      (!here.line && here.transaction.isSplit) ||
      (!there.line && there.transaction.isSplit)
    )
      continue;
    const [a, b] = here.line || !there.line ? [here, there] : [there, here];
    const [aOn, bOn] = [onBudget.get(a.transaction.accountId), onBudget.get(b.transaction.accountId)];
    const [aHas, bHas] = [a, b].map((s) => (s.line ?? s.transaction).categoryId !== null);
    if (aOn && bOn && (aHas || bHas)) continue;
    // A split's transfer line keeps its category on the split's side only.
    if (a.line && !aOn && bOn) continue;
    linked.add(id).add(transferId);
    if (a.transaction.date === b.transaction.date) continue;
    // The budget's side says the day, or the split; else the side the money left.
    const keep = a.line ? a : aOn !== bOn ? (aOn ? a : b) : amountOf(a) < 0 ? a : b;
    movedTo.set((keep === a ? b : a).transaction.id, keep.transaction.date);
  }

  const payees: NynabPayee[] = src.payees.map((p) => ({ id: p.id, name: p.name, deleted: false }));
  const payeeName = new Map(src.payees.map((p) => [p.id, p.name.trim()]));
  const accountPayees = new Set<string>();
  let unlinked = 0;
  /** A plain transaction's payee; for a transfer that can't be one, the other account's name. */
  const payeeOf = (x: { payeeId: string | null; transferAccountId: string | null }): string | null => {
    const name = x.transferAccountId ? accountName.get(x.transferAccountId) : undefined;
    if (!name) return x.payeeId;
    const id = `actual/account/${x.transferAccountId}`;
    if (!accountPayees.has(id)) {
      accountPayees.add(id);
      payees.push({ id, name, deleted: false });
    }
    return id;
  };

  const transactions: NynabTransaction[] = [];
  const subtransactions: NynabSubtransaction[] = [];
  const uncategorizedIn = new Map<string, number>();
  let unevenSplits = 0;
  let linePayees = 0;
  let bankIds = 0;
  for (const t of src.transactions) {
    const date = movedTo.get(t.id) ?? t.date;
    const month = date.slice(0, 7);
    const here = onBudget.get(t.accountId) ?? false;
    const isTransfer = linked.has(t.id);
    if (t.transferAccountId && !isTransfer && !t.isSplit) unlinked++;
    if (t.importedId) bankIds++;
    // Actual counts a split's lines, not its own amount, where the two differ.
    const amount = t.isSplit ? t.splits.reduce((n, s) => n + s.amount, 0) : t.amount;
    if (t.isSplit && amount !== t.amount) unevenSplits++;
    // YNAB 4 keeps one memo for a transfer's two sides, so an income category on either side names itself on both.
    const other = isTransfer && t.transferId ? sides.get(t.transferId) : undefined;
    const fromOther =
      other && !other.line && !(here && t.categoryId) && onBudget.get(other.transaction.accountId)
        ? incomeName.get(other.transaction.categoryId ?? '')
        : undefined;
    // Splitting a transaction on Actual's screens moves its payee to the lines (loot-core/src/shared/transactions.ts,
    // splitTransaction). YNAB 4's lines have none, so the split gets the first line's back, and a line paid to someone else says who.
    const splitPayee = t.isSplit
      ? (t.payeeId ?? t.splits.find((s) => s.payeeId && !s.transferAccountId)?.payeeId ?? null)
      : null;
    const none = (n: number) => here && uncategorizedIn.set(month, (uncategorizedIn.get(month) ?? 0) + n);
    transactions.push({
      id: guid(t.id),
      date,
      amount: milli(amount),
      memo: fromOther
        ? named(fromOther, other?.transaction.memo ?? '')
        : t.startingBalance || t.isSplit
          ? t.memo
          : memoOf(t.memo, t.categoryId, here),
      cleared: t.reconciled ? 'reconciled' : t.cleared ? 'cleared' : 'uncleared',
      approved: true,
      account_id: t.accountId,
      payee_id: isTransfer ? null : payeeOf(t.isSplit ? { ...t, payeeId: splitPayee } : t),
      category_id: t.isSplit ? null : categoryOf(t.categoryId, t.date.slice(0, 7)),
      transfer_account_id: isTransfer ? otherAccount(t.transferId) : null,
      transfer_transaction_id: isTransfer && t.transferId ? guid(t.transferId) : null,
      deleted: false,
    });
    if (!t.isSplit) {
      if (categoryOf(t.categoryId, month) === null) none(t.amount);
      continue;
    }
    for (const s of t.splits) {
      const lineIsTransfer = linked.has(s.id);
      if (s.transferAccountId && !lineIsTransfer) unlinked++;
      const category = categoryOf(s.categoryId, month);
      if (category === null) none(s.amount);
      const paidTo =
        s.payeeId && !s.transferAccountId && s.payeeId !== splitPayee ? payeeName.get(s.payeeId) : undefined;
      if (paidTo) linePayees++;
      subtransactions.push({
        id: guid(s.id),
        transaction_id: guid(t.id),
        amount: milli(s.amount),
        memo: memoOf(paidTo ? named(paidTo, s.memo) : s.memo, s.categoryId, here),
        payee_id: null,
        category_id: category,
        transfer_account_id: lineIsTransfer ? otherAccount(s.transferId) : null,
        transfer_transaction_id: lineIsTransfer && s.transferId ? guid(s.transferId) : null,
        deleted: false,
      });
    }
  }
  if (noted.income && incomeName.size)
    changed.push(
      `Income categories are one in YNAB4, Income: the name of each is at the front of the memo on ${plural(noted.income, 'transaction or split line', 'transactions and split lines')}.`,
    );
  if (linePayees)
    changed.push(
      `YNAB4’s split lines have no payee of their own: where a line’s isn’t the split’s, its name is at the front of the memo, on ${plural(linePayees, 'line')}.`,
    );
  if (unlinked)
    changed.push(
      `${plural(unlinked, 'transfer side')} YNAB4 can’t link to the other (it is missing, or the two don’t match) came in as plain transactions, with the other account as payee.`,
    );
  if (movedTo.size)
    changed.push(`${plural(movedTo.size, 'transfer')} had a different date on each side; YNAB4 keeps one for both.`);
  if (unevenSplits)
    changed.push(
      `${plural(unevenSplits, 'split')} whose lines don’t add up to its amount came in as the total of the lines, which is what Actual counts in the account.`,
    );
  if (bankIds) dropped.push(`The bank’s own ids on ${plural(bankIds, 'imported transaction')}.`);

  // Categories, with Actual's income group replaced by YNAB's own (the writer makes that YNAB 4's income).
  const note = (id: string) => src.notes[id]?.trim() || null;
  const category = (id: string, group: string, name: string, hidden = false): NynabCategory => ({
    id,
    category_group_id: group,
    name,
    hidden,
    deleted: false,
    note: note(id),
    budgeted: 0,
    balance: 0,
  });
  const incomeNotes =
    src.categoryGroups.filter((g) => g.isIncome && note(g.id)).length +
    [...incomeName.keys()].filter((id) => note(id)).length;
  if (incomeNotes)
    dropped.push(`Notes of ${plural(incomeNotes, 'income category or group', 'income categories and groups')}.`);
  const own = src.categoryGroups.filter(
    (g) => categories.some((c) => c.groupId === g.id && !c.isIncome) || !g.isIncome,
  );

  // Months, from the first with anything in it: what was budgeted, and Actual's figures to check against.
  const used =
    [
      ...transactions.map((t) => t.date.slice(0, 7)),
      ...budgeted.filter((b) => b.amount || b.carryover).map((b) => b.month),
    ].sort()[0] ?? through;
  const months: NynabMonth[] = [];
  const held: Record<string, number> = {};
  const uncategorized: Record<string, number> = {};
  const keeps = new Map<string, boolean>();
  for (const m of figures) {
    if (m.month < used) continue;
    const before = uncategorized[addMonths(m.month, -1)] ?? 0;
    uncategorized[m.month] = before + milli(uncategorizedIn.get(m.month) ?? 0);
    held[m.month] = milli(m.heldByHand);
    months.push({
      month: `${m.month}-01`,
      note: note(`budget-${m.month}`),
      to_be_budgeted: milli(m.toBudget),
      categories: [...m.categories].map(([id, f]) => {
        const was = keeps.get(id) ?? false;
        keeps.set(id, f.carryover);
        return {
          ...category(id, '', ''),
          note: null,
          budgeted: milli(f.budgeted),
          balance: milli(f.balance),
          overspending: f.carryover === was ? null : f.carryover ? 'Confined' : 'AffectsBuffer',
        };
      }),
    });
  }
  const written = new Set(months.map((m) => m.month.slice(0, 7)));
  const lostNotes = Object.keys(src.notes).filter(
    (id) => /^budget-\d{4}-\d{2}$/.test(id) && !written.has(id.slice('budget-'.length)),
  ).length;
  if (lostNotes)
    dropped.push(`Notes of ${plural(lostNotes, 'month')} with nothing else in ${lostNotes === 1 ? 'it' : 'them'}.`);
  const handHeld = Object.values(held).filter(Boolean).length;
  if (handHeld)
    changed.push(
      `Money you held for later in ${plural(handHeld, 'month')} is in that month’s Available to Budget, since YNAB4 can’t hold any. Later months are the same.`,
    );

  const { scheduled, count, left, loose, reminding } = schedulesOf(
    src.schedules,
    src.transactions,
    today,
    onBudget,
    (id) => (id === null ? null : incomeName.has(id) ? INCOME : expense.has(id) ? id : null),
    memoOf,
    payeeOf,
  );
  if (left.length) dropped.push(`${plural(count - scheduled.length, 'schedule')}: ${left.join('; ')}.`);
  if (loose.length) changed.push(`Schedules that aren’t exactly as in Actual: ${loose.join('; ')}.`);
  if (reminding.length)
    changed.push(
      `${plural(reminding.length, 'schedule')} only ${reminding.length === 1 ? 'reminds' : 'remind'} you here too, and ${reminding.length === 1 ? 'stays' : 'stay'} due until you enter or skip ${reminding.length === 1 ? 'it' : 'them'}: ${reminding.join(', ')}. YNAB4 on a computer enters every schedule on its day, these too.`,
    );
  if (src.unread.rules) dropped.push(`${plural(src.unread.rules, 'rule')} (for payees, categories and the like).`);
  if (src.unread.templates)
    dropped.push(
      `Budget templates and goals of ${plural(src.unread.templates, 'category', 'categories')}. Those written in a category’s note are still in it.`,
    );
  if (src.unread.payeeLocations) dropped.push(`${plural(src.unread.payeeLocations, 'payee location')}.`);

  return {
    id: 'actual',
    name: src.name,
    currency_format: src.preferences.currencyCode
      ? { iso_code: src.preferences.currencyCode, decimal_digits: 2 }
      : null,
    date_format: src.preferences.dateFormat ? { format: src.preferences.dateFormat.toUpperCase() } : null,
    accounts: src.accounts.map((a): NynabAccount => {
      const mine = transactions.filter((t) => t.account_id === a.id);
      const sum = (cleared: boolean) =>
        mine.reduce((n, t) => ((t.cleared !== 'uncleared') === cleared ? n + t.amount : n), 0);
      const reconciled = Number(a.lastReconciled);
      return {
        id: guid(a.id),
        name: a.name,
        type: a.offBudget ? 'otherAsset' : 'checking',
        ynab4Type: types[a.id] ?? actualAccountType(a.offBudget),
        on_budget: !a.offBudget,
        closed: a.closed,
        note: note(`account-${a.id}`),
        balance: sum(true) + sum(false),
        cleared_balance: sum(true),
        uncleared_balance: sum(false),
        last_reconciled_at:
          a.lastReconciled && Number.isFinite(reconciled) && reconciled > 0 ? new Date(reconciled).toISOString() : null,
        deleted: false,
      };
    }),
    payees,
    category_groups: [
      { id: INTERNAL, name: 'Internal Master Category', hidden: false, internal: true, deleted: false },
      ...own.map((g) => ({ id: g.id, name: g.name, hidden: g.hidden, note: note(g.id), deleted: false })),
    ],
    categories: [
      category(INCOME, INTERNAL, 'Inflow: Ready to Assign'),
      category(NEXT_MONTH_INCOME, INTERNAL, 'Next month'),
      ...categories.filter((c) => !c.isIncome).map((c) => category(c.id, c.groupId, c.name, c.hidden)),
    ],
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
    scheduled_transactions: scheduled.map((s) => ({
      ...s,
      account_id: guid(s.account_id),
      transfer_account_id: s.transfer_account_id ? guid(s.transfer_account_id) : null,
    })),
    scheduled_subtransactions: [],
    from: { app: 'Actual', tracking, nextMonthIncome: NEXT_MONTH_INCOME, held, uncategorized, dropped, changed },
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

type Schedules = {
  scheduled: NynabScheduled[];
  /** How many there were to bring. */
  count: number;
  /** Each one left out and why, and each one that isn't exactly as it was. */
  left: string[];
  loose: string[];
  /** The names of those that only remind. */
  reminding: string[];
};

function schedulesOf(
  schedules: readonly ActualSchedule[],
  transactions: readonly ActualTransaction[],
  today: string,
  onBudget: ReadonlyMap<string, boolean>,
  categoryOf: (id: string | null) => string | null,
  memoOf: (memo: string, id: string | null, onBudget: boolean) => string,
  payeeOf: (x: { payeeId: string | null; transferAccountId: string | null }) => string | null,
): Schedules {
  const out: Schedules = { scheduled: [], count: schedules.length, left: [], loose: [], reminding: [] };
  for (const s of schedules) {
    const name = `“${s.name || 'Unnamed'}”`;
    const paid = isPaid(s, transactions);
    // One that only reminds stays due from the day it was missed; any other comes in from today on.
    const remind = !s.posts;
    const when = repeats(s, remind && s.nextDate && s.nextDate < today ? s.nextDate : today, paid);
    if (!s.accountId) out.left.push(`${name} names no account`);
    else if (typeof when === 'string') out.left.push(`${name} ${when}`);
    else {
      const to =
        s.transferAccountId && s.transferAccountId !== s.accountId && onBudget.has(s.transferAccountId)
          ? s.transferAccountId
          : null;
      const here = onBudget.get(s.accountId) ?? false;
      if (!paid && s.nextDate && s.nextDate < when.date && s.nextDate < today)
        out.loose.push(`${name} was due ${s.nextDate} and isn’t paid: it comes in from ${when.date}`);
      if (!remind && when.date === today)
        out.loose.push(
          `${name} is due today and isn’t paid: YNAB4 enters it in its account as soon as the budget is opened, which changes the balance`,
        );
      if (when.but) out.loose.push(`${name} ${when.but}`);
      if (s.amountKind !== 'is')
        out.loose.push(
          `${name} has ${s.amountKind === 'isapprox' ? 'an approximate amount' : 'a range of amounts'}, and YNAB4 one amount`,
        );
      if (s.hasSplits) out.loose.push(`${name} is split by its rule, and comes in with no category`);
      out.scheduled.push({
        id: s.id,
        date_first: when.date,
        date_next: when.date,
        frequency: when.frequency,
        amount: milli(s.amount),
        memo: memoOf(s.memo, s.hasSplits ? null : s.categoryId, here),
        account_id: s.accountId,
        payee_id: to ? null : payeeOf(s),
        category_id: s.hasSplits ? null : categoryOf(s.categoryId),
        transfer_account_id: to,
        deleted: false,
        remind,
      });
      if (remind) out.reminding.push(name);
    }
  }
  return out;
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
