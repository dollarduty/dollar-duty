// Shared reading, naming and validation helpers for the agent commands. No platform, no budget maths of its own:
// every number comes from the view, the ledger or engine/edit's own rules.
import { type Account, type Category, type Currency, UNCATEGORIZED } from '../budget/model';
import type { BudgetView } from '../budget/session';
import type { Ledger, LedgerTransaction } from '../budget/view';
import { type EditLists, clearsOnEntry, isDay, onPad, typedAmount, typedSum } from '../edit';
import { problemWords } from '../words/problem';
import type { AgentContext } from './types';

export const joined = (...parts: string[]): string => parts.join('/').replace(/\/+/g, '/');

export function nowIso(ctx: AgentContext): string {
  return ctx.now?.() ?? new Date().toISOString();
}

export function newBatchId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  const random = uuid ? uuid.slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `batch-${Date.now().toString(36)}-${random}`;
}

export function requireView(ctx: AgentContext): BudgetView {
  const view = ctx.budget.view();
  if (!view.loaded)
    throw new Error(problemWords(view.status.problem) || `${view.path || 'The budget'} could not be read`);
  return view;
}

export function budgetFolder(ctx: AgentContext): string {
  const path = ctx.budget.path;
  if (!path) throw new Error('No budget is open.');
  return path;
}

export function sidecarPath(ctx: AgentContext, fileName: string): string {
  return joined(budgetFolder(ctx), fileName);
}

/** An agent's figure: always "1234.56", whatever number format the budget shows. */
export function parseSigned(raw: unknown, currency: Pick<Currency, 'parse' | 'parsePad'>, what = 'amount'): number {
  if (raw === null || raw === undefined) throw new Error(`Missing ${what}.`);
  const text = typeof raw === 'number' ? String(raw) : String(raw);
  if (!text.trim()) throw new Error(`Missing ${what}.`);
  const n = typedSum(text, onPad(currency));
  if (n === null) throw new Error(`Invalid ${what}: ${text}`);
  return n;
}

export function parsePositive(
  raw: unknown,
  currency: Pick<Currency, 'parse' | 'parsePad' | 'sign'>,
  what = 'amount',
): number {
  const n = parseSigned(raw, currency, what);
  if (typedAmount(String(raw), onPad(currency)) === null) throw new Error(`${what} can’t be negative.`);
  if (currency.sign(n) <= 0) throw new Error(`${what} must be more than zero.`);
  return n;
}

export function parseMonth(raw: unknown): string {
  const month = String(raw ?? '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error(`Invalid month: ${month || '(none)'} (use YYYY-MM)`);
  return month;
}

export function parseDay(raw: unknown, what = 'date'): string {
  const day = String(raw ?? '').trim();
  if (!isDay(day)) throw new Error(`Invalid ${what}: ${day || '(none)'} (use YYYY-MM-DD)`);
  return day;
}

export function accountList(view: BudgetView): Account[] {
  return [...view.accounts, ...view.hiddenAccounts];
}

export function allCategories(view: BudgetView): Category[] {
  return [...view.categories, ...view.hiddenCategories];
}

export function resolveAccount(view: BudgetView, query: string): Account {
  const q = query.trim();
  if (!q) throw new Error('Which account?');
  const accounts = accountList(view);
  const byId = accounts.find((a) => a.id === q);
  if (byId) return byId;
  const lower = q.toLowerCase();
  const matches = accounts.filter((a) => a.name.toLowerCase() === lower);
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) throw new Error(`More than one account is called “${q}”: use its id.`);
  throw new Error(`Account not found: ${q}`);
}

export function resolveCategory(
  view: BudgetView,
  query: string,
  opts: { allowUncategorized?: boolean } = {},
): Category {
  const q = query.trim();
  if (!q) throw new Error('Which category?');
  if (opts.allowUncategorized && (q.toLowerCase() === 'uncategorized' || q.toLowerCase() === 'uncategorised')) {
    return { id: UNCATEGORIZED, name: 'Uncategorized', group: '', income: false };
  }
  const cats = allCategories(view);
  const byId = cats.find((c) => c.id === q);
  if (byId) return byId;
  const lower = q.toLowerCase();
  const matches = cats.filter((c) => c.name.toLowerCase() === lower);
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) throw new Error(`More than one category is called “${q}”: use its id.`);
  const hiddenIds = new Set(view.hiddenCategories.map((c) => c.id));
  const byHiddenName = cats.filter((c) => hiddenIds.has(c.id) && c.name.toLowerCase().endsWith(`: ${lower}`));
  if (byHiddenName.length === 1) return byHiddenName[0];
  if (byHiddenName.length > 1) throw new Error(`More than one hidden category is called “${q}”: use its id.`);
  throw new Error(`Category not found: ${q}`);
}

export function resolvePayee(
  ledger: Ledger,
  query: string,
  opts: { transfer?: boolean; mustExist?: boolean } = {},
): { id: string; name: string } | null {
  const q = query.trim();
  if (!q) return null;
  const payees = ledger.payees.filter((p) => opts.transfer || !p.transfer);
  const lower = q.toLowerCase();
  const byId = payees.find((p) => p.id === q);
  const matches = byId ? [byId] : payees.filter((p) => p.name.toLowerCase() === lower);
  if (matches.length > 1) throw new Error(`More than one payee is called “${q}”: use its id.`);
  if (matches.length === 1) return { id: matches[0].id, name: matches[0].name };
  if (opts.mustExist) throw new Error(`Payee not found: ${q}`);
  return null;
}

export function editLists(view: BudgetView, categories = allCategories(view), accounts = accountList(view)): EditLists {
  return { accounts, categories, currency: onPad(view.currency) };
}

export function defaultCleared(account: Account): boolean {
  return clearsOnEntry(account);
}

export function describeRow(
  row: Pick<LedgerTransaction, 'date' | 'payee' | 'amount' | 'category' | 'memo' | 'transferAccountName'>,
  currency: Currency,
): string {
  const who = row.transferAccountName ? `Transfer : ${row.transferAccountName}` : row.payee || '(no payee)';
  const cat = row.category ? ` [${row.category}]` : '';
  const memo = row.memo ? ` — ${row.memo}` : '';
  return `${row.date} ${who} ${currency.format(row.amount)}${cat}${memo}`;
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}
