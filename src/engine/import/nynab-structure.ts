// The budget made from a new-YNAB one, all but its transactions: accounts, groups and categories, payees, schedules, card
// payment categories, notes, targets and what was budgeted. Each function is one step, run in the order nynab.ts gives.
import { ensureDebtCategory, FIELDS, idFromSeed } from '../budget/changes';
import type { Line, PayeeModes, ScheduleDraft } from '../budget/model';
import { type FlagNames, flagNames } from '../core/flag-names';
import type { LoanTerms } from '../core/loans';
import type { NynabCategory, NynabFrequency } from '../core/nynab-types';
import type { Frequency } from '../core/schedule';
import {
  categoryBudgetId,
  HIDDEN_MASTER,
  hiddenCategoryName,
  IMMEDIATE_INCOME,
  monthBudgetId,
  PRE_YNAB_DEBT_MASTER,
  preYnabDebtCategoryId,
  RESERVED_IMPORT_PAYEES,
  transferPayeeId,
} from '../core/schema';
import type { Target } from '../core/targets';
import { nynabLoan } from './nynab-loans';
import {
  addMonths,
  categoryOf,
  type Conversion,
  CREDIT_CARD_GROUP,
  flagOf,
  isCredit,
  live,
  monthOf,
  payeesOf,
  plural,
  typeOf,
} from './nynab-source';
import { nynabTarget } from './nynab-targets';
import type { ImportProgress } from './progress';

const FREQUENCY: Record<NynabFrequency, Frequency> = {
  never: 'Once',
  daily: 'Daily',
  weekly: 'Weekly',
  everyOtherWeek: 'EveryOtherWeek',
  twiceAMonth: 'TwiceAMonth',
  every4Weeks: 'Every4Weeks',
  monthly: 'Monthly',
  everyOtherMonth: 'EveryOtherMonth',
  every3Months: 'Every3Months',
  every4Months: 'Every4Months',
  twiceAYear: 'TwiceAYear',
  yearly: 'Yearly',
  everyOtherYear: 'EveryOtherYear',
};

const INT_MAX = 2147483647;
/** Desktop's built-in master categories sit at 0, 1073741823 and 1610612735; the budget's own go after the last. */
const FIRST_OWN_MASTER = 1610612735;

/** A name made one desktop accepts: without the characters it refuses, not blank, and not one already `taken` (any case). */
function fitName(name: string, taken: Set<string>, bad: RegExp, reserved: ReadonlySet<string> = new Set()): string {
  const base = name.replace(bad, '-').trim() || 'Unnamed';
  let n = base;
  for (let i = 2; taken.has(n.toLowerCase()) || reserved.has(n.toLowerCase()); i++) n = `${base} (${i})`;
  taken.add(n.toLowerCase());
  return n;
}

/** `count` sortableIndexes from `from` to just below `to`, evenly apart, as desktop's renumbering spreads a list. */
const spread = (count: number, from: number, to: number) =>
  Array.from({ length: count }, (_, i) => from + Math.floor((i * (to - from)) / Math.max(count, 1)));

const RESERVED_MASTERS = new Set([
  'income',
  '__internal__',
  '__supplementalincome__',
  '__primaryincome__',
  '__split__',
  '__hidden__',
  'hidden categories',
  'add new category...',
  'pre-ynab debt',
]);

/** Each group's place in the budget. The first slot is left empty: a new group goes before the first one, which needs room after desktop's built-in ones. */
const groupSlots = (w: Conversion) => spread(w.ordered.length + 1, FIRST_OWN_MASTER + 1, INT_MAX).slice(1);

export function writeMonths(w: Conversion): void {
  const { months, transactions, thisMonth, replica } = w;
  // Hidden Categories, as Create New Budget writes it.
  replica.write(HIDDEN_MASTER, {
    entityType: 'masterCategory',
    name: 'Hidden Categories',
    type: 'OUTFLOW',
    deleteable: false,
    sortableIndex: -1073741824,
    expanded: true,
  });

  // The months: every month of the source and of its transactions, and the 13 either side of this one desktop keeps.
  const monthKeys = [
    ...months.map((m) => monthOf(m.month)),
    ...transactions.map((t) => monthOf(t.date)),
    addMonths(thisMonth, -13),
    addMonths(thisMonth, 13),
  ].sort();
  for (let m = monthKeys[0]; m <= monthKeys[monthKeys.length - 1]; m = addMonths(m, 1))
    replica.write(monthBudgetId(m), { entityType: 'monthlyBudget', month: `${m}-01` });
}

export function* writeAccounts(w: Conversion): Generator<ImportProgress, void, void> {
  const { accounts, transactions, accountId, changed, money, replica } = w;
  // Accounts, in the source's order, with their transfer payees; a closed one is hidden, as YNAB 4 closes one.
  const accountNames = new Set<string>();
  const accountIndex = spread(accounts.length, 0, INT_MAX);
  // What each account held as reconciled: its reconciled transactions, in milliunits, the balance YNAB 4 keeps as the last reconciled one.
  const reconciledSum = new Map<string, number>();
  for (const t of transactions)
    if (t.cleared === 'reconciled') reconciledSum.set(t.account_id, (reconciledSum.get(t.account_id) ?? 0) + t.amount);
  yield w.progress('accounts', 0, accounts.length);
  let accountsDone = 0;
  for (let i = 0; i < accounts.length; i++) {
    const a = accounts[i];
    const id = a.id.toUpperCase();
    // YNAB's last reconciliation, kept as YNAB 4 keeps one: the day (yyyy-mm-dd) and the reconciled balance.
    const reconciled =
      a.last_reconciled_at && /^\d{4}-\d{2}-\d{2}/.test(a.last_reconciled_at)
        ? {
            lastReconciledDate: a.last_reconciled_at.slice(0, 10),
            lastReconciledBalance: money(reconciledSum.get(a.id) ?? 0),
          }
        : { lastReconciledBalance: 0, lastReconciledDate: null };
    accountId.set(a.id, id);
    const name = fitName(a.name, accountNames, /`/g);
    if (name !== a.name.trim()) changed.push(`Account “${a.name}” is named “${name}”.`);
    replica.write(id, {
      entityType: 'account',
      accountName: name,
      accountType: typeOf(a) ?? (a.on_budget ? 'Checking' : 'OtherAsset'),
      onBudget: a.on_budget,
      hidden: a.closed,
      note: a.note?.trim() || null,
      sortableIndex: accountIndex[i],
      lastEnteredCheckNumber: -1,
      ...reconciled,
      isTombstone: false,
    });
    replica.write(transferPayeeId(id), {
      entityType: 'payee',
      name: `Transfer : ${name}`,
      enabled: !a.closed,
      autoFillCategoryId: null,
      autoFillAmount: 0,
      autoFillMemo: null,
      targetAccountId: id,
      isTombstone: false,
    });
    accountsDone++;
    yield w.progress('accounts', accountsDone, accounts.length);
  }
  w.done += accounts.length;
}

/** What the flags are called. YNAB gives a name only with a transaction or schedule that has the flag, so one never used comes without. */
export function flagNamesOf({ src, transactions, scheduled }: Conversion): FlagNames {
  const names: Record<string, string> = { ...src.flag_names };
  for (const t of [...transactions, ...scheduled]) {
    const flag = flagOf(t.flag_color);
    if (flag && t.flag_name?.trim()) names[flag] = t.flag_name;
  }
  return flagNames(names);
}

export function loansOf(w: Conversion): Record<string, LoanTerms> {
  const { accounts, accountId } = w;
  // Loan details, kept beside the budget: YNAB 4 has no place for them.
  const loans: Record<string, LoanTerms> = {};
  for (const a of accounts) {
    const id = accountId.get(a.id);
    const terms = id ? nynabLoan(a) : null;
    if (id && terms) loans[id] = terms;
  }
  return loans;
}

export function* writeCategories(w: Conversion): Generator<ImportProgress, void, void> {
  const { own, ordered, categories, categoryTotal, categoryId, categoryName, replica } = w;
  const hidden: { id: string; name: string }[] = [];
  const masterNames = new Set<string>();
  const slots = groupSlots(w);
  yield w.progress('categories', 0, categoryTotal);
  let categoriesDone = 0;
  for (const g of own) {
    const masterId = idFromSeed(`nynab/group/${g.id}`);
    const master = fitName(g.name, masterNames, /[:`]/g, RESERVED_MASTERS);
    replica.write(masterId, {
      entityType: 'masterCategory',
      name: master,
      type: 'OUTFLOW',
      deleteable: true,
      expanded: true,
      sortableIndex: slots[ordered.indexOf(g)],
      isTombstone: false,
      ...(g.note?.trim() && { note: g.note.trim() }),
    });
    const mine = categories.filter((c) => c.category_group_id === g.id);
    const names = new Set<string>();
    const shown = mine.filter((c) => !c.hidden && !g.hidden);
    const index = spread(shown.length, 0, INT_MAX);
    for (const c of mine) {
      const id = idFromSeed(`nynab/category/${c.id}`);
      const name = fitName(c.name, names, /[:`]/g);
      categoryId.set(c.id, id);
      categoryName.set(c.id, `${master}: ${name}`);
      const at = shown.indexOf(c);
      if (at >= 0)
        replica.write(id, {
          entityType: 'category',
          name,
          type: 'OUTFLOW',
          masterCategoryId: masterId,
          sortableIndex: index[at],
          isTombstone: false,
        });
      else hidden.push({ id, name: hiddenCategoryName(master, name, masterId) });
      categoriesDone++;
      yield w.progress('categories', categoriesDone, categoryTotal);
    }
    // A hidden group is a deleted master category whose categories are in Hidden Categories, as YNAB 4 hides one.
    if (g.hidden) replica.write(masterId, { isTombstone: true });
  }
  w.done += categoryTotal;
  const hiddenIndex = spread(hidden.length, 0, INT_MAX);
  hidden.forEach((h, i) => {
    replica.write(h.id, {
      entityType: 'category',
      name: h.name,
      type: 'OUTFLOW',
      masterCategoryId: HIDDEN_MASTER,
      sortableIndex: hiddenIndex[i],
      isTombstone: false,
    });
  });
}

export function* writePayees(w: Conversion): Generator<ImportProgress, void, void> {
  const { src, payeeId, payeeByName, dropped, replica } = w;
  // Payees, by name: YNAB 4 tells payees apart by name alone.
  yield w.progress('payees', 0, src.payees.length);
  let payeesDone = 0;
  for (const p of src.payees) {
    payeesDone++;
    yield w.progress('payees', payeesDone, src.payees.length);
    if (p.transfer_account_id) continue;
    const name = p.name.trim();
    if (!name) continue;
    const known = payeeByName.get(name.toLowerCase());
    if (known) {
      payeeId.set(p.id, known);
      continue;
    }
    if (p.deleted) continue;
    const id = idFromSeed(`nynab/payee/${p.id}`);
    payeeByName.set(name.toLowerCase(), id);
    payeeId.set(p.id, id);
    replica.write(id, {
      entityType: 'payee',
      name,
      enabled: !RESERVED_IMPORT_PAYEES.has(name),
      autoFillCategoryId: null,
      autoFillAmount: 0,
      autoFillMemo: null,
      targetAccountId: null,
      isTombstone: false,
    });
  }
  w.done += src.payees.length;
  const locations = live(src.payee_locations).length;
  if (locations) dropped.push(`${plural(locations, 'payee location')}.`);
}

export function writePayeeModes(w: Conversion): PayeeModes {
  const { src, payeeId, readyToAssign, categoryId, c, replica } = w;
  // What each payee fills in. The transactions just written taught each its last category, as desktop's saves do; YNAB's
  // own default, where it gives one, is what the person sees there, so it wins. Always one category, or none, is kept
  // beside the budget: YNAB 4 has no place for it.
  const payeeModes: PayeeModes = {};
  for (const p of src.payees) {
    const id = payeeId.get(p.id);
    // Of payees with one name, which come in as one, the first says.
    if (id !== idFromSeed(`nynab/payee/${p.id}`) || p.deleted || RESERVED_IMPORT_PAYEES.has(p.name.trim())) continue;
    const chosen = p.default_category_id ?? '';
    const category = readyToAssign.has(chosen) ? IMMEDIATE_INCOME : categoryId.get(chosen);
    if (p.categorization === 'none') payeeModes[id] = { mode: 'none' };
    else if (category) {
      if (p.categorization === 'fixed') payeeModes[id] = { mode: 'fixed', categoryId: category };
      if (c.live(id)?.autoFillCategoryId !== category) replica.write(id, { autoFillCategoryId: category });
    }
  }
  return payeeModes;
}

/**
 * Payees hidden in YNAB, hidden here as YNAB 4 hides one. Last of what is written for payees: a hidden payee learns
 * nothing from its transactions, and shown again it should fill in what it did. Payees of one name come in as one, which is
 * hidden only when all of them are.
 */
export function hidePayees(w: Conversion): void {
  const { src, payeeId, c, replica } = w;
  const shown = new Set<string>();
  const hidden = new Set<string>();
  for (const p of live(src.payees)) {
    const id = payeeId.get(p.id);
    if (id) (p.hidden ? hidden : shown).add(id);
  }
  for (const id of hidden) if (!shown.has(id) && c.live(id)?.enabled !== false) replica.write(id, { enabled: false });
}

export function* writeSchedules(
  w: Conversion,
): Generator<ImportProgress, { schedules: number; reminders: string[] | null }, void> {
  const { src, scheduled, accountId, onBudget, dropped, changed, money, c } = w;
  // Scheduled transactions, from their next date.
  const scheduledSubs = live(src.scheduled_subtransactions);
  const payeeOf = payeesOf(w);
  let schedules = 0;
  let linePayees = 0;
  const reminders: string[] | null = src.from ? [] : null;
  yield w.progress('scheduled', 0, scheduled.length);
  let scheduledDone = 0;
  for (const s of scheduled) {
    scheduledDone++;
    yield w.progress('scheduled', scheduledDone, scheduled.length);
    const account = accountId.get(s.account_id);
    if (!account) continue;
    const lines = scheduledSubs.filter((x) => x.scheduled_transaction_id === s.id);
    const to = s.transfer_account_id ? accountId.get(s.transfer_account_id) : undefined;
    const draft: ScheduleDraft = {
      accountId: account,
      transferAccountId: to ?? null,
      date: s.date_next,
      amount: money(s.amount),
      payee: to ? null : payeeOf(s.payee_id),
      categoryId: onBudget.get(s.account_id) ? categoryOf(w, s.category_id) : null,
      memo: s.memo ?? '',
      flag: flagOf(s.flag_color),
      frequency: FREQUENCY[s.frequency] ?? 'Once',
      ...(lines.length && {
        lines: lines.map(
          (l): Line => ({
            id: null,
            categoryId: categoryOf(w, l.category_id),
            amount: money(l.amount),
            memo: l.memo ?? '',
            ...(l.transfer_account_id &&
              accountId.get(l.transfer_account_id) && { transferAccountId: accountId.get(l.transfer_account_id) }),
          }),
        ),
      }),
    };
    const id = idFromSeed(`nynab/scheduled/${s.id}`);
    const why = FIELDS.schedule.write(c, id, draft);
    if (why) changed.push(`A scheduled transaction from ${s.date_next} was left out: ${why}.`);
    else {
      schedules++;
      linePayees += lines.filter((l) => !l.transfer_account_id && l.payee_id && l.payee_id !== s.payee_id).length;
      if (s.remind) reminders?.push(id);
    }
  }
  if (linePayees)
    dropped.push(
      `Payees of ${plural(linePayees, 'split line')} in scheduled transactions (YNAB4’s split lines have no payee of their own).`,
    );
  w.done += scheduled.length;
  return { schedules, reminders };
}

/** The id a payment category has here on new YNAB's rules, by its card's name; undefined when no one card has it. */
function paymentIds(w: Conversion): (k: NynabCategory) => string | undefined {
  const { accounts, creditCards, accountId } = w;
  const cardByName = new Map<string, string[]>();
  for (const a of accounts) if (isCredit(a)) cardByName.set(a.name, [...(cardByName.get(a.name) ?? []), a.id]);
  return (k) => {
    const card = k.category_group_id === creditCards?.id ? cardByName.get(k.name) : undefined;
    const id = card?.length === 1 ? accountId.get(card[0]) : undefined;
    return id && preYnabDebtCategoryId(id);
  };
}

/** Under new YNAB's rules each card's (and line of credit's) payment category is its Pre-YNAB Debt category, made for every card. */
export function writeCardPayments(w: Conversion): void {
  const { accounts, categories, creditCards, ordered, accountId, paymentCategory, categoryName, problems, c, replica } =
    w;
  for (const a of accounts) {
    const id = accountId.get(a.id);
    if (!id || !isCredit(a)) continue;
    const why = ensureDebtCategory(c, id);
    if (why) problems.push(`The payment category of ${a.name} couldn’t be made: ${why}.`);
  }
  const paymentIdOf = paymentIds(w);
  for (const k of categories) {
    const id = paymentIdOf(k);
    if (id) {
      paymentCategory.set(k.id, id);
      categoryName.set(k.id, `${CREDIT_CARD_GROUP}: ${k.name}`);
    }
  }
  // The group and its cards in YNAB's order: the group where Credit Card Payments is, the cards as it lists them.
  if (creditCards && c.live(PRE_YNAB_DEBT_MASTER)) {
    replica.write(PRE_YNAB_DEBT_MASTER, { sortableIndex: groupSlots(w)[ordered.indexOf(creditCards)] });
    const cards = [
      ...new Set(
        categories
          .filter((k) => k.category_group_id === creditCards.id)
          .map((k) => paymentCategory.get(k.id))
          .filter((id): id is string => !!id && !!c.live(id)),
      ),
    ];
    const rest = [...replica.entities.values()]
      .filter(
        (e) =>
          e.entityType === 'category' &&
          !e.isTombstone &&
          e.masterCategoryId === PRE_YNAB_DEBT_MASTER &&
          !cards.includes(e.entityId),
      )
      .map((e) => e.entityId);
    const at = spread(cards.length + rest.length, 0, INT_MAX);
    for (const [i, id] of [...cards, ...rest].entries()) replica.write(id, { sortableIndex: at[i] });
  }
}

export function writeCategoryNotes(w: Conversion): void {
  const { categories, creditCards, categoryId, paymentCategory, dropped, c } = w;
  // Each category's own note, as YNAB 4 keeps one. A card payment category's
  // comes across only where that category is one, on new YNAB's rules.
  let cardNotes = 0;
  for (const k of categories) {
    if (!k.note?.trim()) continue;
    const id = categoryId.get(k.id) ?? paymentCategory.get(k.id);
    if (id) FIELDS.categoryNote.write(c, id, k.note);
    else if (k.category_group_id === creditCards?.id) cardNotes++;
  }
  if (cardNotes)
    dropped.push(
      `Notes of ${plural(cardNotes, 'credit card payment category', 'credit card payment categories')}: they need nYNAB’s numbers.`,
    );
}

export function targetsOf(w: Conversion): Record<string, Target> {
  const { categories, creditCards, categoryId, rules, dropped } = w;
  // A card payment category's target is marked as one, and comes across only on new YNAB's rules, where that category is one.
  const targets: Record<string, Target> = {};
  const paymentIdOf = paymentIds(w);
  let lostTargets = 0;
  let cardTargets = 0;
  for (const k of categories) {
    const t = nynabTarget(k);
    if (!t) continue;
    const id = categoryId.get(k.id);
    const payment = paymentIdOf(k);
    if (id) targets[id] = t;
    else if (payment && rules !== 'nynab') lostTargets++;
    else if (payment) targets[payment] = { ...t, cardPayment: true };
    else if (k.category_group_id === creditCards?.id) cardTargets++;
  }
  if (lostTargets)
    dropped.push(
      `Targets of ${plural(lostTargets, 'credit card payment category', 'credit card payment categories')}: they need nYNAB’s numbers.`,
    );
  if (cardTargets)
    dropped.push(
      `Targets of ${plural(cardTargets, 'credit card payment category', 'credit card payment categories')} that match no one card.`,
    );
  return targets;
}

export function* writeBudgeted(w: Conversion): Generator<ImportProgress, void, void> {
  const { months, creditCards, categoryId, paymentCategory, dropped, changed, money, c } = w;
  // What was budgeted, month by month, and each month's note.
  let creditCardBudgeted = 0;
  yield w.progress('months', 0, months.length);
  let monthsDone = 0;
  for (const m of months) {
    monthsDone++;
    yield w.progress('months', monthsDone, months.length);
    const month = monthOf(m.month);
    if (m.note?.trim()) FIELDS.note.write(c, monthBudgetId(month), m.note);
    for (const k of m.categories) {
      const kept = k.overspending ? categoryId.get(k.id) : undefined;
      if (kept && k.overspending) FIELDS.overspending.write(c, categoryBudgetId(month, kept), k.overspending);
      if (!k.budgeted) continue;
      const id = categoryId.get(k.id) ?? paymentCategory.get(k.id);
      if (id) FIELDS.budgeted.write(c, categoryBudgetId(month, id), money(k.budgeted));
      else if (k.category_group_id === creditCards?.id) creditCardBudgeted++;
    }
  }
  w.done += months.length;
  if (creditCardBudgeted)
    dropped.push(
      `Amounts budgeted to credit card payment categories in ${plural(creditCardBudgeted, 'category-month')} (YNAB4 has no such categories).`,
    );
  if (w.leftUncategorized)
    changed.push(
      `${plural(w.leftUncategorized, 'transaction')} on a category YNAB4 can’t have (a credit card payment or deleted category) came in uncategorized.`,
    );
}
