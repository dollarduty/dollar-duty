// A new-YNAB budget as its conversion reads it: the rows that aren't deleted, in order, the groups that are its own, and
// the ids each one gets in the YNAB 4 budget made from it. The steps (nynab-structure.ts, nynab-transactions.ts,
// nynab-check.ts) each take one Conversion and add to it.
import { context } from '../budget/changes';
import { decimalDigits } from '../core/currency';
import { desktopCulture } from '../core/desktop-cultures';
import type { Rules } from '../core/math';
import type {
  ImportFormats,
  NynabAccount,
  NynabAccountType,
  NynabBudget,
  NynabCategory,
  NynabCategoryGroup,
  NynabFlag,
  NynabMonth,
  NynabScheduled,
  NynabSubtransaction,
  NynabTransaction,
} from '../core/nynab-types';
import { type AccountType, DEFERRED_INCOME, IMMEDIATE_INCOME, isCardType } from '../core/schema';
import { type Entity, Replica } from '../sync';
import type { Ctx, Draft } from '../budget/model';
import { INTEREST_PAYEE, loanCharges } from './nynab-loans';
import type { ImportProgress, ImportStage } from './progress';

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

export const ACCOUNT_TYPE: Record<NynabAccountType, AccountType> = {
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  creditCard: 'CreditCard',
  lineOfCredit: 'LineofCredit',
  otherAsset: 'OtherAsset',
  otherLiability: 'OtherLiability',
  mortgage: 'Mortgage',
  autoLoan: 'OtherLiability',
  studentLoan: 'OtherLiability',
  personalLoan: 'OtherLiability',
  medicalDebt: 'OtherLiability',
  otherDebt: 'OtherLiability',
};

/** An account's type here; undefined for one of YNAB's added since. */
export const typeOf = (a: NynabAccount): AccountType => a.ynab4Type ?? ACCOUNT_TYPE[a.type];

/** An account new YNAB gives a payment category: a credit card or a line of credit, on budget. */
export const isCredit = (a: NynabAccount) => a.on_budget && isCardType(typeOf(a));

export const INTERNAL_GROUP = 'Internal Master Category';
export const CREDIT_CARD_GROUP = 'Credit Card Payments';
const READY_TO_ASSIGN = ['Inflow: Ready to Assign', 'Inflow: To be Budgeted', 'To be Budgeted', 'Ready to Assign'];

export const flagOf = (f: NynabFlag | undefined) => (f ? f[0].toUpperCase() + f.slice(1) : null);
export const monthOf = (date: string) => date.slice(0, 7);
export const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};

export interface Conversion {
  src: NynabBudget;
  formats: ImportFormats;
  rules: Rules;
  /** This month, "yyyy-mm". */
  thisMonth: string;
  /** The app the budget comes from, for the words. */
  app: string;
  digits: number;
  scale: number;
  /** Milliunits as the currency's amount (12.34). */
  money(milliunits: number): number;
  /** Milliunits in the currency's smallest units, as the budget's calculation counts them. */
  units(milliunits: number): number;

  /** Why the import is refused, what is left out, and what comes across changed: the report's sentences. */
  problems: string[];
  dropped: string[];
  changed: string[];

  accounts: NynabAccount[];
  categories: NynabCategory[];
  /** Oldest first, with the charges YNAB makes a loan and leaves out of its export. */
  transactions: NynabTransaction[];
  charges: NynabTransaction[];
  subs: NynabSubtransaction[];
  months: NynabMonth[];
  scheduled: NynabScheduled[];
  /** YNAB's own group, which YNAB 4 has its own of; and Credit Card Payments, which it has no place for. */
  internal: NynabCategoryGroup | undefined;
  creditCards: NynabCategoryGroup | undefined;
  /** The groups that come across, and all that have a place in YNAB's order (Credit Card Payments too). */
  own: NynabCategoryGroup[];
  ordered: NynabCategoryGroup[];
  readyToAssign: ReadonlySet<string>;
  onBudget: ReadonlyMap<string, boolean>;
  categoryTotal: number;

  /** The budget being made, and what the field writers take to write to it. */
  replica: Replica;
  c: Ctx;
  /** The source's ids here, filled in as each is written. */
  accountId: Map<string, string>;
  categoryId: Map<string, string>;
  /** "Group: Category", for the words. */
  categoryName: Map<string, string>;
  /** On new YNAB's rules: a card's payment category as its Pre-YNAB Debt category. */
  paymentCategory: Map<string, string>;
  payeeId: Map<string, string>;
  /** Every payee made, by its name in small letters. */
  payeeByName: Map<string, string>;
  /** The payees split lines have of their own, by the line's id here. */
  linePayees: Record<string, { payeeId: string; name: string }>;
  leftUncategorized: number;

  /** The items of the stages already finished. */
  done: number;
  progress(stage: ImportStage, current: number, total: number): ImportProgress;
}

export const live = <T extends { deleted?: boolean }>(xs: T[] | undefined) => (xs ?? []).filter((x) => !x.deleted);

/** What the formats chosen can't hold. */
function formatProblems(src: NynabBudget, formats: ImportFormats, digits: number, scale: number): string[] {
  const problems: string[] = [];
  if (!desktopCulture(formats.currencyLocale) || !desktopCulture(formats.dateLocale))
    problems.push('YNAB4 has no such currency or date format.');
  // Another app keeps every currency in hundredths, so its amounts are looked at instead: one this format can't hold would
  // be rounded as it is written, and the figures it is checked against with it.
  const srcDigits = src.from ? null : src.currency_format?.decimal_digits;
  if (srcDigits != null && srcDigits !== digits)
    problems.push(
      `The budget's money has ${plural(srcDigits, 'decimal place')}, and the format chosen has ${digits}. Choose a format of the budget's own currency.`,
    );
  if (src.from) {
    const amounts = [
      ...[...src.transactions, ...src.subtransactions, ...src.scheduled_transactions].map((t) => t.amount),
      ...src.months.flatMap((m) => m.categories.map((k) => k.budgeted)),
      ...Object.values(src.from.held),
    ];
    const finer = amounts.filter((m) => (m * scale) % 1000 !== 0).length;
    if (finer)
      problems.push(
        `${plural(finer, 'amount')} can’t be written in this number format, which has ${digits ? plural(digits, 'decimal place') : 'no decimal places'}. Choose a number format with more.`,
      );
  }
  return problems;
}

/** The budget's transactions, with a loan's interest and escrow, oldest first. */
function transactionsOf(src: NynabBudget, accounts: NynabAccount[], scale: number, changed: string[]) {
  const inOrder = (a: NynabTransaction, b: NynabTransaction) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1;
  const exported = live(src.transactions);
  const charges = accounts.flatMap((a) =>
    loanCharges(
      a,
      exported.filter((t) => t.account_id === a.id),
      scale,
    ),
  );
  const transactions = [...exported, ...charges].sort(inOrder);
  for (const a of accounts) {
    const n = charges.filter((t) => t.account_id === a.id).length;
    if (n)
      changed.push(
        `${plural(n, 'transaction')} for the interest and escrow YNAB charged on ${a.name}, which its export leaves out of the account’s transactions.`,
      );
  }
  return { transactions, charges };
}

/** The groups in YNAB's order: its internal one, Credit Card Payments, and the budget's own. */
function groupsOf(src: NynabBudget, categories: NynabCategory[]) {
  const groups = live(src.category_groups);
  // Master categories and categories, in the source's order. The internal group is YNAB 4's own; credit card payment
  // categories have no place in YNAB 4, whose credit card payments are plain transfers.
  const internal = groups.find((g) => g.name === INTERNAL_GROUP);
  const creditCards = src.from ? undefined : groups.find((g) => g.name === CREDIT_CARD_GROUP);
  const readyToAssign = new Set(
    src.categories
      .filter((c) => c.category_group_id === internal?.id && READY_TO_ASSIGN.includes(c.name))
      .map((c) => c.id),
  );
  // YNAB's own Hidden Categories group is empty (a hidden category keeps its group and says hidden); YNAB 4 has its own
  // Hidden Categories, so an empty copy would only be a stray group named “Hidden Categories (2)”.
  const emptyOwnGroup = (g: NynabCategoryGroup) =>
    g.internal === true && !categories.some((c) => c.category_group_id === g.id);
  const own = groups.filter((g) => g !== internal && g !== creditCards && !emptyOwnGroup(g));
  // Each group's place in YNAB's order, Credit Card Payments' too: on new YNAB's rules its categories go to Pre-YNAB Debt,
  // which then takes that place rather than desktop's default, first.
  const ordered = groups.filter((g) => g !== internal && !emptyOwnGroup(g));
  return { internal, creditCards, readyToAssign, own, ordered };
}

export function startConversion(src: NynabBudget, formats: ImportFormats, today: string, rules: Rules): Conversion {
  const digits = decimalDigits(formats.currencyLocale);
  const scale = 10 ** digits;
  const changed = [...(src.from?.changed ?? [])];
  const accounts = live(src.accounts);
  const categories = live(src.categories);
  const months = live(src.months).sort((a, b) => (a.month < b.month ? -1 : 1));
  const scheduled = live(src.scheduled_transactions);
  const { transactions, charges } = transactionsOf(src, accounts, scale, changed);
  const groups = groupsOf(src, categories);
  const ownGroupIds = new Set(groups.own.map((g) => g.id));
  const categoryTotal = categories.filter((c) => ownGroupIds.has(c.category_group_id)).length;
  const overallTotal =
    accounts.length + categoryTotal + src.payees.length + transactions.length + scheduled.length + months.length;

  const replica = new Replica({ device: 'A' });
  // The budget's settings, as Create New Budget writes them; the writers read its currency from here.
  replica.write('A2', {
    entityType: 'budgetMetaData',
    currencyISOSymbol: null,
    currencyLocale: formats.currencyLocale,
    dateLocale: formats.dateLocale,
    budgetType: 'Personal',
    strictBudget: 'TRUE',
  });
  return {
    src,
    formats,
    rules,
    thisMonth: monthOf(today),
    app: src.from?.app ?? 'YNAB',
    digits,
    scale,
    money: (m) => m / 1000,
    units: (m) => Math.round((m * scale) / 1000),
    problems: formatProblems(src, formats, digits, scale),
    dropped: [...(src.from?.dropped ?? [])],
    changed,
    accounts,
    categories,
    transactions,
    charges,
    subs: live(src.subtransactions),
    months,
    scheduled,
    ...groups,
    onBudget: new Map(accounts.map((a) => [a.id, a.on_budget])),
    categoryTotal,
    replica,
    c: context(replica, 'nynab'),
    accountId: new Map(),
    categoryId: new Map(),
    categoryName: new Map(),
    paymentCategory: new Map(),
    payeeId: new Map(),
    payeeByName: new Map(),
    linePayees: {},
    leftUncategorized: 0,
    done: 0,
    progress(stage, current, total) {
      return { stage, current, total, overallCurrent: this.done + current, overallTotal };
    },
  };
}

/** A source category as the budget's: Ready to Assign is YNAB 4's income for this month; one with no place is none. */
export function categoryOf(w: Conversion, id: string | null | undefined): string | null {
  if (!id) return null;
  if (w.readyToAssign.has(id)) return IMMEDIATE_INCOME;
  if (id === w.src.from?.nextMonthIncome) return DEFERRED_INCOME;
  const mine = w.categoryId.get(id);
  if (mine) return mine;
  const group = w.src.categories.find((k) => k.id === id)?.category_group_id;
  if (group !== w.internal?.id && w.src.category_groups.some((g) => g.id === group)) w.leftUncategorized++;
  return null;
}

/** The payee a transaction names, for the writers. */
export function payeesOf(w: Conversion): (id: string | null | undefined) => Draft['payee'] {
  const { src, charges, payeeId } = w;
  const payeeNames = new Map(src.payees.filter((p) => !p.transfer_account_id).map((p) => [p.id, p.name.trim()]));
  if (charges.length) payeeNames.set(INTEREST_PAYEE, INTEREST_PAYEE);
  return (id) => {
    if (!id) return null;
    const name = payeeNames.get(id);
    if (!name) return null;
    // A deleted payee still named by a transaction is made by the writer from its name.
    return { id: payeeId.get(id) ?? null, name };
  };
}

/**
 * Keeps the payees `lines` have of their own, where they aren't the transaction's (`whole`), for `written`, the same lines
 * as the budget has them. A deleted payee that only a line still names is made, as the writer makes a transaction's.
 */
export function keepLinePayees(
  w: Conversion,
  lines: readonly { payee_id?: string | null; transfer_account_id?: string | null }[],
  written: readonly Entity[],
  whole: string | null | undefined,
): void {
  const { c, linePayees } = w;
  const payeeOf = payeesOf(w);
  const nameOf = (id: string | null | undefined) => payeeOf(id)?.name ?? '';
  lines.forEach((l, i) => {
    const name = nameOf(l.payee_id);
    if (!name || l.transfer_account_id || !written[i] || name.toLowerCase() === nameOf(whole).toLowerCase()) return;
    const payeeId = c.payee(payeeOf(l.payee_id), null);
    if (payeeId) linePayees[written[i].entityId] = { payeeId, name };
  });
}
