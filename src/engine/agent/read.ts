// Read-only agent commands: every figure comes from the budget's own view, every row from its ledger.
import { type Account, type Category, type Month, UNCATEGORIZED, roundAmount, toBudgetWord } from '../budget/model';
import type { BudgetView } from '../budget/session';
import { HIDDEN_MASTER } from '../core';
import { needsCategory } from '../edit';
import type { AgentContext } from './types';
import {
  accountList,
  allCategories,
  parseDay,
  parseMonth,
  requireView,
  resolveAccount,
  resolveCategory,
  resolvePayee,
} from './util';

export interface AccountsResult {
  summary: string;
  currency: { code: string; symbol: string; locale: string };
  accounts: {
    id: string;
    name: string;
    type: string;
    onBudget: boolean;
    closed: boolean;
    cleared: number;
    uncleared: number;
    working: number;
    reconciled: number;
    lastReconciled: string | null;
  }[];
  totals: { onBudget: number; offBudget: number; all: number; hidden: number };
}

export function accounts(ctx: AgentContext): AccountsResult {
  const view = requireView(ctx);
  const list = accountList(view).map((a) => ({
    id: a.id,
    name: a.name,
    type: a.type,
    onBudget: a.onBudget,
    closed: a.hidden,
    cleared: a.cleared,
    uncleared: a.uncleared,
    working: a.balance,
    reconciled: a.reconciled,
    lastReconciled: a.lastReconciled,
  }));
  const f = view.currency.format;
  const lines = list.map(
    (a) =>
      `${a.name} [${a.id}]  working ${f(a.working)} (cleared ${f(a.cleared)}, uncleared ${f(a.uncleared)})${a.onBudget ? '' : '  off budget'}${a.closed ? '  closed' : ''}`,
  );
  const t = view.accountTotals;
  lines.push(`On budget ${f(t.onBudget)}, off budget ${f(t.offBudget)}, all ${f(t.all)}`);
  return {
    summary: lines.join('\n'),
    currency: { code: view.currency.code, symbol: view.currency.symbol, locale: view.currency.locale },
    accounts: list,
    totals: t,
  };
}

/**
 * Whether a transaction, or a split's line, in `accountId` is missing a category, as the app's own Needs a category
 * counts it: a transfer in or out of the budget has its category on the budget's side only, and nothing needs one for 0.
 */
function lacksCategory(
  accountId: string,
  x: { categoryId: string | null; amount: number; transferAccountId: string | null },
  accounts: Account[],
): boolean {
  return (
    x.categoryId === null &&
    x.amount !== 0 &&
    accounts.find((a) => a.id === accountId)?.onBudget !== false &&
    needsCategory(accountId, x.transferAccountId, { accounts })
  );
}

export interface TransactionsQuery {
  account?: string;
  category?: string;
  payee?: string;
  from?: string;
  to?: string;
  text?: string;
  uncategorized?: boolean;
}

export interface TransactionsResult {
  summary: string;
  count: number;
  transactions: {
    id: string;
    accountId: string;
    account: string;
    date: string;
    payee: string;
    payeeId: string | null;
    category: string;
    categoryId: string | null;
    amount: number;
    memo: string;
    cleared: boolean;
    reconciled: boolean;
    transferAccountId: string | null;
    transferTo: string | null;
    split: boolean;
    lines?: {
      id: string;
      categoryId: string | null;
      category: string;
      amount: number;
      memo: string;
      transferTo: string | null;
    }[];
  }[];
}

export function transactions(ctx: AgentContext, query: TransactionsQuery = {}): TransactionsResult {
  const view = requireView(ctx);
  const ledger = ctx.budget.ledger();
  const account = query.account !== undefined ? resolveAccount(view, query.account) : undefined;
  const category =
    query.category !== undefined ? resolveCategory(view, query.category, { allowUncategorized: true }) : undefined;
  const payee =
    query.payee !== undefined ? resolvePayee(ledger, query.payee, { transfer: true, mustExist: true }) : undefined;
  const from = query.from !== undefined ? parseDay(query.from, 'from date') : undefined;
  const to = query.to !== undefined ? parseDay(query.to, 'to date') : undefined;
  const needle = query.text?.trim().toLowerCase();
  const accounts = accountList(view);
  let rows = [...ledger.transactions];
  if (account) rows = rows.filter((r) => r.accountId === account.id);
  if (category) {
    if (category.id === UNCATEGORIZED) rows = rows.filter((r) => lacksCategory(r.accountId, r, accounts));
    else rows = rows.filter((r) => r.categoryId === category.id || r.lines.some((l) => l.categoryId === category.id));
  }
  if (payee) rows = rows.filter((r) => r.payeeId === payee.id || r.payee.toLowerCase() === payee.name.toLowerCase());
  if (from) rows = rows.filter((r) => r.date >= from);
  if (to) rows = rows.filter((r) => r.date <= to);
  if (needle) {
    rows = rows.filter((r) =>
      [r.payee, r.memo, r.category, r.accountName, r.checkNumber ?? '', r.date, ...r.lines.map((l) => l.category)]
        .join(' ')
        .toLowerCase()
        .includes(needle),
    );
  }
  if (query.uncategorized) {
    rows = rows.filter(
      (r) =>
        lacksCategory(r.accountId, r, accounts) ||
        (r.split && r.lines.some((l) => lacksCategory(r.accountId, l, accounts))),
    );
  }
  const out = rows.map((r) => ({
    id: r.id,
    accountId: r.accountId,
    account: r.accountName,
    date: r.date,
    payee: r.payee,
    payeeId: r.payeeId,
    category: r.category,
    categoryId: r.categoryId,
    amount: r.amount,
    memo: r.memo,
    cleared: r.cleared,
    reconciled: r.reconciled,
    transferAccountId: r.transferAccountId,
    transferTo: r.transferAccountName,
    split: r.split,
    ...(r.lines.length && {
      lines: r.lines.map((l) => ({
        id: l.id,
        categoryId: l.categoryId,
        category: l.category,
        amount: l.amount,
        memo: l.memo,
        transferTo: l.transferAccountName,
      })),
    }),
  }));
  const f = view.currency.format;
  const shown = out.slice(0, 50).map((r) => {
    const state = r.reconciled ? 'reconciled' : r.cleared ? 'cleared' : 'uncleared';
    const cat = r.category ? ` [${r.category}]` : '';
    const transfer = r.transferTo ? ` (transfer to ${r.transferTo})` : '';
    const memo = r.memo ? ` — ${r.memo}` : '';
    return `${r.id}  ${r.date}  ${r.account}  ${r.payee || '(no payee)'}  ${f(r.amount)}${cat}${transfer}  ${state}${memo}`;
  });
  if (out.length > shown.length) shown.push(`… ${out.length - shown.length} more (use --json for all)`);
  return {
    summary: out.length ? shown.join('\n') : 'No transactions match.',
    count: out.length,
    transactions: out,
  };
}

export interface BudgetResult {
  summary: string;
  month: string;
  rules: string;
  toBudgetLabel: string;
  availableToBudget: number;
  toBeBudgeted: number;
  income: number;
  budgeted: number;
  activity: number;
  remaining: number;
  /** The month's own note. */
  note?: string;
  overspending: { categoryId: string; category: string; group: string; available: number; kind: string | null }[];
  groups: {
    id: string;
    name: string;
    debt: boolean;
    note?: string;
    monthNote?: string;
    categories: {
      id: string;
      name: string;
      note?: string;
      monthNote?: string;
      budgeted: number;
      activity: number;
      available: number;
      overspent: boolean;
    }[];
  }[];
  categories: {
    id: string;
    name: string;
    note?: string;
    monthNote?: string;
    group: string;
    budgeted: number;
    activity: number;
    available: number;
    overspent: boolean;
  }[];
}

/** The note keys of a category or group: none when it has no notes, so the JSON is as it was. */
function noteKeys(note?: string, monthNote?: string): { note?: string; monthNote?: string } {
  return { ...(note && { note }), ...(monthNote && { monthNote }) };
}

/** Gives each group and category of a month's budget its own note and that month's. */
function addNotes(groups: BudgetResult['groups'], view: BudgetView, m: Month): void {
  const listed = [...view.groups, ...view.groups.flatMap((g) => g.categories), ...view.hiddenCategories];
  const own = new Map(listed.map((x) => [x.id, x.note]));
  for (const g of groups)
    for (const x of [g, ...g.categories]) Object.assign(x, noteKeys(own.get(x.id), m.notes[x.id]));
}

/** Each note on a line of its own, to go under what it is on; `month` names the month of a `monthNote`. */
function noteLines(x: { note?: string; monthNote?: string }, month?: string): string[] {
  const line = (label: string, note: string) => `    ${label}: ${note.replace(/\r\n|\r|\n/g, ' ')}`;
  return [...(x.note ? [line('note', x.note)] : []), ...(x.monthNote ? [line(`note for ${month}`, x.monthNote)] : [])];
}

function budgetRow(month: Month, id: string): [number, number, number, string?] {
  const row = month.categories[id];
  return row ? [row[0], row[1], row[2], row[3]] : [0, 0, 0];
}

export function budget(ctx: AgentContext, input: { month: string }): BudgetResult {
  const view = requireView(ctx);
  const month = parseMonth(input.month);
  const m = view.months.find((x) => x.month === month);
  if (!m) {
    const first = view.months[0]?.month ?? '';
    const last = view.months[view.months.length - 1]?.month ?? '';
    throw new Error(`The budget does not show ${month}${first ? ` (shown: ${first} to ${last})` : ''}.`);
  }
  const hidden = view.hiddenCategories;
  // The row's fourth element says how overspending would be handled, not whether there is any.
  const overspent = (available: number) => view.currency.sign(available) < 0;
  const groups: BudgetResult['groups'] = [
    ...view.groups.map((g) => ({
      id: g.id,
      name: g.name,
      debt: g.debt,
      categories: g.categories.map((c) => {
        const [budgeted, activity, available] = budgetRow(m, c.id);
        return { id: c.id, name: c.name, budgeted, activity, available, overspent: overspent(available) };
      }),
    })),
    ...(hidden.length
      ? [
          {
            id: HIDDEN_MASTER,
            name: 'Hidden Categories',
            debt: false,
            categories: hidden.map((c) => {
              const [budgeted, activity, available] = budgetRow(m, c.id);
              return {
                id: c.id,
                name: c.name,
                budgeted,
                activity,
                available,
                overspent: overspent(available),
              };
            }),
          },
        ]
      : []),
  ];
  addNotes(groups, view, m);
  const categories = groups.flatMap((g) => g.categories.map((c) => ({ ...c, group: g.name })));
  const overspending = categories
    .filter((c) => c.overspent)
    .map((c) => {
      const [, , , kind] = budgetRow(m, c.id);
      return { categoryId: c.id, category: c.name, group: c.group, available: c.available, kind: kind ?? null };
    });
  const f = view.currency.format;
  const label = toBudgetWord(view.rules, m.availableToBudget < 0);
  const lines = [`${month}  ${label}: ${f(m.availableToBudget)}  Budgeted ${f(m.budgeted)}  Activity ${f(m.outflows)}`];
  lines.push(...noteLines({ monthNote: m.note }, month));
  for (const g of groups) {
    lines.push(`${g.name}`, ...noteLines(g, month));
    for (const c of g.categories) {
      const mark = budgetRow(m, c.id)[3] === 'carry' ? ' (overspent, carried)' : ' (overspent)';
      lines.push(
        `  ${c.name}: Budgeted ${f(c.budgeted)}, Activity ${f(c.activity)}, Available ${f(c.available)}${c.overspent ? mark : ''}`,
        ...noteLines(c, month),
      );
    }
  }
  if (overspending.length)
    lines.push(`Overspending: ${overspending.map((o) => `${o.category} ${f(o.available)}`).join(', ')}`);
  return {
    summary: lines.join('\n'),
    month,
    rules: view.rules,
    toBudgetLabel: label,
    availableToBudget: m.availableToBudget,
    toBeBudgeted: m.availableToBudget,
    income: m.income,
    budgeted: m.budgeted,
    activity: m.outflows,
    remaining: m.remaining,
    ...(m.note && { note: m.note }),
    overspending,
    groups,
    categories,
  };
}

export interface CategoriesResult {
  summary: string;
  groups: {
    id: string;
    name: string;
    debt: boolean;
    note?: string;
    categories: { id: string; name: string; hidden: boolean; note?: string }[];
  }[];
  categories: { id: string; name: string; group: string; income: boolean; hidden: boolean; note?: string }[];
}

export function categories(ctx: AgentContext): CategoriesResult {
  const view = requireView(ctx);
  const hidden = view.hiddenCategories;
  const income = view.categories.filter((c) => c.income);
  const groups: CategoriesResult['groups'] = [
    ...(income.length
      ? [
          {
            id: '__income__',
            name: 'Income',
            debt: false,
            categories: income.map((c) => ({ id: c.id, name: c.name, hidden: false, ...noteKeys(c.note) })),
          },
        ]
      : []),
    ...view.groups.map((g) => ({
      id: g.id,
      name: g.name,
      debt: g.debt,
      ...noteKeys(g.note),
      categories: g.categories.map((c) => ({ id: c.id, name: c.name, hidden: false, ...noteKeys(c.note) })),
    })),
    ...(hidden.length
      ? [
          {
            id: HIDDEN_MASTER,
            name: 'Hidden Categories',
            debt: false,
            categories: hidden.map((c) => ({ id: c.id, name: c.name, hidden: true, ...noteKeys(c.note) })),
          },
        ]
      : []),
  ];
  const flat = [
    ...view.categories.map((c) => ({
      id: c.id,
      name: c.name,
      group: c.group,
      income: c.income,
      hidden: false,
      ...noteKeys(c.note),
    })),
    ...hidden.map((c) => ({
      id: c.id,
      name: c.name,
      group: 'Hidden Categories',
      income: false,
      hidden: true,
      ...noteKeys(c.note),
    })),
  ];
  const lines = groups.flatMap((g) => [
    g.name,
    ...noteLines(g),
    ...g.categories.flatMap((c) => [`  ${c.name} [${c.id}]${c.hidden ? ' (hidden)' : ''}`, ...noteLines(c)]),
  ]);
  return { summary: lines.join('\n'), groups, categories: flat };
}

export interface PayeeHistoryResult {
  summary: string;
  payee: { id: string; name: string };
  usualCategory: { id: string; name: string; count: number } | null;
  typicalAmount: number | null;
  count: number;
  lastDate: string | null;
  categories: { id: string; name: string; count: number }[];
}

export function payeeHistory(ctx: AgentContext, input: { payee: string }): PayeeHistoryResult {
  const view = requireView(ctx);
  const ledger = ctx.budget.ledger();
  const payee = resolvePayee(ledger, input.payee, { mustExist: true });
  if (!payee) throw new Error(`Payee not found: ${input.payee}`);
  const rows = ledger.transactions.filter((r) => r.payeeId === payee.id);
  const names = new Map<string, string>();
  for (const c of allCategories(view)) names.set(c.id, c.name);
  const categoryCounts = new Map<string, { id: string; name: string; count: number }>();
  for (const r of rows) {
    if (r.split) {
      for (const l of r.lines) {
        if (!l.categoryId) continue;
        const entry = categoryCounts.get(l.categoryId) ?? {
          id: l.categoryId,
          name: names.get(l.categoryId) ?? l.category,
          count: 0,
        };
        entry.count++;
        categoryCounts.set(l.categoryId, entry);
      }
    } else if (r.categoryId && r.categoryId !== UNCATEGORIZED) {
      const entry = categoryCounts.get(r.categoryId) ?? {
        id: r.categoryId,
        name: names.get(r.categoryId) ?? r.category,
        count: 0,
      };
      entry.count++;
      categoryCounts.set(r.categoryId, entry);
    }
  }
  const categories = [...categoryCounts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const usualCategory = categories[0] ?? null;
  // A transfer to or from the payee's account says nothing about what a purchase from it usually costs.
  const amounts = rows
    .filter((r) => !r.transferAccountId)
    .map((r) => r.amount)
    .sort((a, b) => a - b);
  let typicalAmount: number | null = null;
  if (amounts.length) {
    const mid = amounts.length >> 1;
    const raw = amounts.length % 2 ? amounts[mid] : (amounts[mid - 1] + amounts[mid]) / 2;
    typicalAmount = roundAmount(raw, view.currency.digits);
  }
  const lastDate = rows.reduce<string | null>((max, r) => (max === null || r.date > max ? r.date : max), null);
  const f = view.currency.format;
  const lines = [
    `${payee.name}: ${rows.length} transaction${rows.length === 1 ? '' : 's'}`,
    `Usual category: ${usualCategory ? `${usualCategory.name} (${usualCategory.count})` : 'none'}`,
    `Typical amount: ${typicalAmount === null ? 'none' : f(typicalAmount)}`,
    `Last date: ${lastDate ?? 'none'}`,
  ];
  return { summary: lines.join('\n'), payee, usualCategory, typicalAmount, count: rows.length, lastDate, categories };
}

export interface NeedsCategoryResult {
  summary: string;
  count: number;
  rows: {
    id: string;
    lineId?: string;
    accountId: string;
    account: string;
    date: string;
    payee: string;
    amount: number;
    memo: string;
    categoryId: null;
  }[];
}

export function needsCategoryCommand(ctx: AgentContext): NeedsCategoryResult {
  const view = requireView(ctx);
  const ledger = ctx.budget.ledger();
  const accounts = accountList(view);
  const rows: NeedsCategoryResult['rows'] = [];
  for (const r of ledger.transactions) {
    if (r.split) {
      for (const l of r.lines) {
        if (lacksCategory(r.accountId, l, accounts)) {
          rows.push({
            id: r.id,
            lineId: l.id,
            accountId: r.accountId,
            account: r.accountName,
            date: r.date,
            payee: r.payee,
            amount: l.amount,
            memo: l.memo,
            categoryId: null,
          });
        }
      }
    } else if (lacksCategory(r.accountId, r, accounts)) {
      rows.push({
        id: r.id,
        accountId: r.accountId,
        account: r.accountName,
        date: r.date,
        payee: r.payee,
        amount: r.amount,
        memo: r.memo,
        categoryId: null,
      });
    }
  }
  rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const f = view.currency.format;
  const lines = rows
    .slice(0, 50)
    .map(
      (r) =>
        `${r.id}${r.lineId ? `/${r.lineId}` : ''}  ${r.date}  ${r.account}  ${r.payee || '(no payee)'}  ${f(r.amount)}${r.memo ? ` — ${r.memo}` : ''}`,
    );
  if (rows.length > 50) lines.push(`… ${rows.length - 50} more (use --json for all)`);
  return {
    summary: rows.length ? `Needs a category: ${rows.length}\n${lines.join('\n')}` : 'No transactions need a category.',
    count: rows.length,
    rows,
  };
}

// Keep the imports used by helpers in this module visibly typed for older TypeScript settings.
export type { Account, Category };
