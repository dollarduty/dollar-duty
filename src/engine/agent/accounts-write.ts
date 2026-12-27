// Add Account, as the screens' Add Account sheet does it (engine/edit addAccountChange): a name, a kind, and what it holds
// today (or, for a card or loan, what is owed), on budget or not. Undo removes its starting balance, then deletes the
// account as desktop does (a liability's Pre-YNAB Debt category stays, as desktop leaves it): two plain changes, so a
// golden case can replay them (test/fixtures/golden/sync-add-account-undo).
import { type Account, roundAmount } from '../budget/model';
import type { Change } from '../budget/changes';
import { ACCOUNT_TYPES, type AccountType, STARTING_BALANCE_PAYEE } from '../core';
import { addAccountChange, isLiability, onPad, statementBalance } from '../edit';
import type { AgentContext, UndoAction } from './types';
import { readSidecar, writeSidecar } from './sidecar';
import { backupBeforeWrite, madeSince, makeBatch, syncAfterWrite, writeReport } from './write-common';
import { parseDay, parseSigned, requireView, resolveAccount } from './util';

export interface AddAccountInput {
  name: string;
  /** checking, savings, cash, credit-card, line-of-credit, loan, mortgage, investment, asset, paypal, merchant; or desktop's own type name. */
  type: string;
  /** What it holds today, or for a card or loan what is owed, as printed: "1,234.56". '' is 0. */
  balance?: string;
  /** The starting balance's date, YYYY-MM-DD; today by default. */
  date?: string;
  /** Tracked only, outside the budget. Each kind has a default: cards and bank accounts on budget, loans and investments off. */
  offBudget?: boolean;
  dryRun?: boolean;
}

export interface AddAccountResult {
  summary: string;
  dryRun: boolean;
  changed: boolean;
  id?: string;
  name: string;
  type: AccountType;
  onBudget: boolean;
  batch?: string;
  backup?: { file: string; folder: string };
}

const KINDS: Record<string, AccountType> = {
  checking: 'Checking',
  current: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  'credit-card': 'CreditCard',
  card: 'CreditCard',
  'line-of-credit': 'LineofCredit',
  loan: 'OtherLiability',
  liability: 'OtherLiability',
  mortgage: 'Mortgage',
  investment: 'InvestmentAccount',
  asset: 'OtherAsset',
  paypal: 'Paypal',
  merchant: 'MerchantAccount',
};

/** The account type a kind names, by its friendly name or desktop's own (case and spaces ignored). */
export function accountTypeOf(kind: string): AccountType {
  const k = kind
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-');
  if (KINDS[k]) return KINDS[k];
  const own = (Object.keys(ACCOUNT_TYPES) as AccountType[]).find((t) => t.toLowerCase() === k.replace(/-/g, ''));
  if (own) return own;
  throw new Error(`Unknown account type “${kind}”. Use one of: ${Object.keys(KINDS).join(', ')}.`);
}

export async function addAccount(ctx: AgentContext, input: AddAccountInput): Promise<AddAccountResult> {
  const view = requireView(ctx);
  const name = String(input.name ?? '').trim();
  if (!name) throw new Error('Which name for the account?');
  if (view.accounts.some((a) => a.name.toLowerCase() === name.toLowerCase()))
    throw new Error(`An account named “${name}” already exists.`);
  const type = accountTypeOf(input.type);
  const onBudget = input.offBudget === undefined ? ACCOUNT_TYPES[type].onBudget : !input.offBudget;
  const date = input.date ?? view.today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Date must be YYYY-MM-DD: ${date}`);
  const change = addAccountChange({ name, type, onBudget }, input.balance ?? '', date, onPad(view.currency));
  if (!change) throw new Error(`Not an amount: ${input.balance}`);
  const where = onBudget ? 'on budget' : 'off budget (tracking)';
  const owed = !ACCOUNT_TYPES[type].asset;
  const amount = `${owed ? 'owed' : 'balance'} ${input.balance?.trim() || '0'} on ${date}`;
  if (input.dryRun)
    return {
      summary: `Dry run: would add ${type} account “${name}”, ${where}, ${amount}. Nothing written.`,
      dryRun: true,
      changed: true,
      name,
      type,
      onBudget,
    };

  const backup = await backupBeforeWrite(ctx, view);
  const before = ctx.budget.ledger();
  const saved = ctx.budget.change(change);
  if (!saved.saved) throw new Error(`Account “${name}” was not saved.`);
  const after = ctx.budget.ledger();
  const made = madeSince(ctx, before);
  const created = made.map(after.account).find((a) => a !== undefined);
  if (!created) throw new Error(`The account “${name}” was not added (the budget refused it).`);
  const starting = made.map(after.transaction).filter((t) => t?.accountId === created.id);
  // Undo runs these last first: the starting balance goes, then the account, which desktop deletes only once it is empty.
  const actions: UndoAction[] = [
    { kind: 'change', change: { deleteAccount: created.id }, description: `Delete added account “${name}”` },
    ...starting.flatMap((t): UndoAction[] =>
      t ? [{ kind: 'change', change: { remove: t.id }, description: `Remove “${name}”’s starting balance` }] : [],
    ),
  ];
  const batch = makeBatch(ctx, 'add-account', `Added account “${name}”`, actions);
  const sidecar = await readSidecar(ctx);
  sidecar.undo = [batch, ...sidecar.undo];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  const summary = [
    `Added ${type} account “${name}” [${created.id}], ${where}, ${amount}`,
    `Backup: ${backup.file} in ${backup.folder}`,
  ].join('\n');
  return {
    summary,
    dryRun: false,
    changed: true,
    id: created.id,
    name,
    type,
    onBudget,
    ...writeReport(false, backup, batch.id),
  };
}

export interface ChangeAccountResult {
  summary: string;
  dryRun: boolean;
  changed: boolean;
  id: string;
  name: string;
  batch?: string;
  backup?: { file: string; folder: string };
  backupNote?: string;
}

/** One edit of an account, which `made` then finds in the budget, recorded as one undo batch. */
async function saveOne(
  ctx: AgentContext,
  o: {
    command: string;
    account: Account;
    name?: string;
    change: Change;
    made: () => boolean;
    summary: string;
    undo: UndoAction;
  },
): Promise<ChangeAccountResult> {
  const backup = await backupBeforeWrite(ctx, requireView(ctx));
  if (!ctx.budget.change(o.change).saved || !o.made())
    throw new Error(`The account “${o.account.name}” was not changed (the budget refused it).`);
  const batch = makeBatch(ctx, o.command, o.summary, [o.undo]);
  const sidecar = await readSidecar(ctx);
  sidecar.undo = [batch, ...sidecar.undo];
  await syncAfterWrite(ctx, batch);
  await writeSidecar(ctx, sidecar);
  return {
    summary: `${o.summary}\nBackup: ${backup.file} in ${backup.folder}`,
    dryRun: false,
    changed: true,
    id: o.account.id,
    name: o.name ?? o.account.name,
    ...writeReport(false, backup, batch.id),
  };
}

export async function renameAccount(
  ctx: AgentContext,
  input: { account: string; name: string; dryRun?: boolean },
): Promise<ChangeAccountResult> {
  const view = requireView(ctx);
  const account = resolveAccount(view, String(input.account ?? ''));
  const name = String(input.name ?? '').trim();
  if (!name) throw new Error('Which name for the account?');
  if (name.includes('`')) throw new Error('An account name can’t contain “`”.');
  const dryRun = Boolean(input.dryRun);
  if (account.name === name)
    return {
      summary: `Account “${name}” is already called that. Nothing changed.`,
      dryRun,
      changed: false,
      id: account.id,
      name,
    };
  if (
    [...view.accounts, ...view.hiddenAccounts].some(
      (a) => a.id !== account.id && a.name.toLowerCase() === name.toLowerCase(),
    )
  )
    throw new Error(`An account named “${name}” already exists.`);
  if (dryRun)
    return {
      summary: `Dry run: would rename account “${account.name}” to “${name}”. Nothing written.`,
      dryRun,
      changed: true,
      id: account.id,
      name: account.name,
    };
  return saveOne(ctx, {
    command: 'rename-account',
    account,
    name,
    change: { editAccount: account.id, set: { name } },
    made: () => ctx.budget.ledger().account(account.id)?.name === name,
    summary: `Renamed account “${account.name}” to “${name}”`,
    undo: {
      kind: 'change',
      change: { editAccount: account.id, set: { name: account.name } },
      description: `Rename account “${name}” back to “${account.name}”`,
    },
  });
}

/** Closes an account (desktop's hidden account), or opens it again. Its transactions and balance stay in the budget. */
export async function closeAccount(
  ctx: AgentContext,
  input: { account: string; reopen?: boolean; dryRun?: boolean },
): Promise<ChangeAccountResult> {
  const view = requireView(ctx);
  const account = resolveAccount(view, String(input.account ?? ''));
  const closing = !input.reopen;
  const dryRun = Boolean(input.dryRun);
  const closed = view.hiddenAccounts.some((a) => a.id === account.id);
  if (closed === closing)
    return {
      summary: `Account “${account.name}” is already ${closing ? 'closed' : 'open'}. Nothing changed.`,
      dryRun,
      changed: false,
      id: account.id,
      name: account.name,
    };
  const left =
    view.currency.sign(account.balance) !== 0 && closing
      ? ` It still has ${view.currency.format(account.balance)}, which stays in the budget.`
      : '';
  if (dryRun)
    return {
      summary: `Dry run: would ${closing ? 'close' : 'reopen'} account “${account.name}”.${left} Nothing written.`,
      dryRun,
      changed: true,
      id: account.id,
      name: account.name,
    };
  return saveOne(ctx, {
    command: closing ? 'close-account' : 'reopen-account',
    account,
    change: { editAccount: account.id, set: { hidden: closing } },
    made: () => ctx.budget.ledger().account(account.id)?.hidden === closing,
    summary: `${closing ? 'Closed' : 'Reopened'} account “${account.name}”.${left}`,
    undo: {
      kind: 'change',
      change: { editAccount: account.id, set: { hidden: !closing } },
      description: `${closing ? 'Reopen' : 'Close'} account “${account.name}”`,
    },
  });
}

export interface SetOpeningBalanceInput {
  account: string;
  /** What the account holds on `date`, or for a card or loan what is owed, as its bank or app shows it. */
  balance: string | number;
  /** The day the balance is of; today by default. */
  date?: string;
  /** A card or loan paid beyond what was owed. */
  overpaid?: boolean;
  dryRun?: boolean;
}

/**
 * Sets an account's Starting Balance so that it and the rows up to a day add up to the balance the bank shows for that
 * day: for when that balance is known and the one before the first row is not.
 */
export async function setOpeningBalance(
  ctx: AgentContext,
  input: SetOpeningBalanceInput,
): Promise<ChangeAccountResult & { before: number; after: number }> {
  const view = requireView(ctx);
  const { digits, format, sign } = view.currency;
  const account = resolveAccount(view, String(input.account ?? ''));
  const date = input.date === undefined ? view.today : parseDay(input.date);
  const wanted = statementBalance(
    account,
    parseSigned(input.balance, view.currency, 'balance'),
    Boolean(input.overpaid),
  );
  const rows = ctx.budget.ledger().transactions.filter((r) => r.accountId === account.id);
  const starting = rows.filter((r) => r.payee === STARTING_BALANCE_PAYEE);
  if (starting.length !== 1)
    throw new Error(
      `“${account.name}” has ${starting.length ? 'more than one' : 'no'} Starting Balance transaction, so there is none to set.`,
    );
  const [start] = starting;
  // The budget edits a transaction only once it has gone up (record.ts), so not in the plan that made it.
  if (
    ctx.group?.steps.some((s) =>
      s.actions.some((a) => a.kind === 'change' && 'remove' in a.change && a.change.remove === start.id),
    )
  )
    throw new Error(
      `“${account.name}” is added by this same plan. Apply the plan without this step, then set the opening balance after it (in a second plan for several accounts).`,
    );
  if (start.date > date) throw new Error(`“${account.name}” starts on ${start.date}, after ${date}.`);
  if (start.reconciled)
    throw new Error(
      `“${account.name}”’s Starting Balance is reconciled, so it stays as it is. Reconcile the account against ${format(wanted)} to find the difference.`,
    );
  const others = rows.filter((r) => r.id !== start.id && r.date <= date);
  const after = roundAmount(wanted - others.reduce((sum, r) => roundAmount(sum + r.amount, digits), 0), digits);
  // Add Account puts money held in income and money owed in the account's Pre-YNAB Debt; an amount of the other kind
  // would sit in the wrong one.
  if (account.onBudget && (isLiability(account) ? sign(after) > 0 : sign(after) < 0))
    throw new Error(
      `“${account.name}” would have to start at ${format(after)}, which a ${isLiability(account) ? 'card or loan' : 'bank account'} doesn’t: a row before ${date} is missing or entered twice, or a sign is the wrong way round.`,
    );
  const dryRun = Boolean(input.dryRun);
  const same = { id: account.id, name: account.name, before: start.amount, after };
  const what = `“${account.name}” Starting Balance on ${start.date}: ${format(start.amount)} → ${format(after)}, so it has ${format(wanted)} on ${date}`;
  if (sign(after - start.amount) === 0)
    return {
      summary: `“${account.name}” already has ${format(wanted)} on ${date}. Nothing changed.`,
      dryRun,
      changed: false,
      ...same,
    };
  if (dryRun) return { summary: `Dry run: ${what}. Nothing written.`, dryRun, changed: true, ...same };
  const result = await saveOne(ctx, {
    command: 'set-opening-balance',
    account,
    change: { edit: start.id, set: { amount: after } },
    made: () => ctx.budget.ledger().transaction(start.id)?.amount === after,
    summary: what,
    undo: {
      kind: 'change',
      change: { edit: start.id, set: { amount: start.amount } },
      description: `Set “${account.name}” Starting Balance back to ${format(start.amount)}`,
    },
  });
  return { ...result, ...same };
}
