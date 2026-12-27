// Import from Bank (docs/bank-import.md): a bank's transactions pulled through SimpleFIN Bridge, straight from the
// browser, and handed to Import Transactions as one file account per linked bank account, so a pull writes nothing
// an imported file wouldn't: the person sees the preview and presses Import, and `{ import }` writes the rows,
// unapproved, matched and deduplicated (src/engine/budget/changes/importing.ts, `fromBank`).
//
// The SimpleFIN access URL is a password to the person's bank data. It is kept only on this device (`dd.bankImport` in
// the browser's storage, shared by the phone and desktop views), never in the budget or Dropbox, and never put in a
// URL: requests carry it as an Authorization header. The host's fetch is passed in, so the engine makes no request.
import { BANK_FITID } from '../budget/changes';
import type { RawAccount, RawTransaction } from '../core/import-file';
import { currencyOfFormats } from './formats';
import { type FileAccount, rememberAccount } from './import';

/** The words both views use for it. Desktop writes menu items in sentence case ("Import from bank…"), as its others. */
export const BANK_WORDS = {
  setting: 'Bank Import',
  pull: 'Import from Bank',
  /** Desktop's account menu item, in its sentence case. */
  pullMenu: 'Import from bank…',
  token: 'SimpleFIN Setup Token',
  connect: 'Connect',
  connecting: 'Connecting…',
  disconnect: 'Disconnect',
  refresh: 'Refresh Bank Accounts',
  pulling: 'Importing from Bank…',
  linked: 'Linked Account',
  notLinked: 'Not Linked',
  off: 'Off',
  connected: 'Connected to SimpleFIN.',
  about:
    'Bank Import brings in your bank’s transactions through SimpleFIN Bridge (US and Canadian banks, a small yearly fee paid to SimpleFIN). They wait for your approval, as an imported file’s do. Paste the setup token from SimpleFIN Bridge: it stays in this browser, never in your budget or Dropbox.',
  linkHelp:
    'Link each bank account to the account in this budget its transactions go into. Links are kept in this browser, for this budget.',
  noLinks: 'Connect SimpleFIN and link this budget’s accounts in Settings → Bank Import first.',
  noAccounts: 'SimpleFIN has no bank accounts for this connection yet. Add one at SimpleFIN Bridge, then refresh.',
} as const;

/** A problem talking to SimpleFIN, in words for the person. */
export class BankProblem extends Error {}

export type FetchLike = (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'text'>>;

/** A bank account as SimpleFIN lists it. */
export interface BankAccount {
  id: string;
  name: string;
  /** The bank's name, when SimpleFIN gives it. */
  org: string | null;
  /** ISO 4217, or a URL for a currency of SimpleFIN's own. */
  currency: string;
  transactions: BankTransaction[];
}

/** A transaction as SimpleFIN gives it (protocol 1 and 2). */
export interface BankTransaction {
  id: string;
  /** Unix seconds; 0 while pending. */
  posted: number;
  /** A numeric string: positive is money in. */
  amount: string;
  description: string;
  payee?: string | null;
  memo?: string | null;
  pending?: boolean;
}

/** A bank account as this device remembers it, to show and link without asking SimpleFIN again. */
export type BankAccountInfo = Pick<BankAccount, 'id' | 'name' | 'org' | 'currency'>;

/** "Chase · Checking". */
export const bankLabel = (a: Pick<BankAccount, 'name' | 'org'>) => (a.org ? `${a.org} · ${a.name}` : a.name);

const NOT_A_TOKEN =
  'That isn’t a SimpleFIN setup token. Copy the whole token from SimpleFIN Bridge and paste it again.';

/** The claim URL a setup token (base64 of it) holds. */
export function claimUrl(token: string): string {
  const raw = token.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  let decoded: string;
  try {
    decoded = atob(raw).trim();
  } catch {
    throw new BankProblem(NOT_A_TOKEN);
  }
  let url: URL;
  try {
    url = new URL(decoded);
  } catch {
    throw new BankProblem(NOT_A_TOKEN);
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw new BankProblem(NOT_A_TOKEN);
  return url.href;
}

/** The access URL split for a request: where to send it, and its credentials as the Authorization header. */
export function accessParts(access: string): { base: string; authorization: string } {
  let url: URL;
  try {
    url = new URL(access.trim());
  } catch {
    throw new BankProblem('SimpleFIN answered with something that isn’t an access URL. Try a new setup token.');
  }
  if (url.protocol !== 'https:' || !url.username || !url.password)
    throw new BankProblem('SimpleFIN answered with something that isn’t an access URL. Try a new setup token.');
  const user = decodeURIComponent(url.username);
  const pass = decodeURIComponent(url.password);
  return {
    base: `${url.origin}${url.pathname.replace(/\/+$/, '')}`,
    authorization: `Basic ${btoa(`${user}:${pass}`)}`,
  };
}

/** Only what a request needs: no cookies, no referrer, nothing cached. */
const PRIVATE: RequestInit = { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' };

/**
 * Claims a setup token: SimpleFIN answers once with the access URL, which the caller keeps on this device. A token
 * already claimed is refused (403), which SimpleFIN says may mean someone else has the person's bank data.
 */
export async function claim(token: string, fetchFn: FetchLike): Promise<string> {
  const url = claimUrl(token);
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchFn(url, { ...PRIVATE, method: 'POST' });
  } catch {
    throw new BankProblem('SimpleFIN couldn’t be reached. Check your connection and try again.');
  }
  if (res.status === 403)
    throw new BankProblem(
      'SimpleFIN says this setup token was already used. If it wasn’t you, someone else may have it: disconnect this app at SimpleFIN Bridge and make a new token.',
    );
  if (!res.ok)
    throw new BankProblem(`SimpleFIN couldn’t claim this token (error ${res.status}). Try again, or make a new token.`);
  const access = (await res.text()).trim();
  accessParts(access);
  return access;
}

const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : Number.NaN);

/** SimpleFIN's answer to /accounts, read strictly: what can't be read is left out. */
export function readAccountSet(json: unknown): { accounts: BankAccount[]; errors: string[] } {
  if (!json || typeof json !== 'object')
    throw new BankProblem('SimpleFIN answered with something that couldn’t be read. Try again later.');
  const d = json as Record<string, unknown>;
  const errors = new Set<string>();
  for (const e of Array.isArray(d.errors) ? d.errors : []) if (str(e).trim()) errors.add(str(e).trim());
  for (const e of Array.isArray(d.errlist) ? d.errlist : [])
    if (e && typeof e === 'object' && str((e as Record<string, unknown>).msg).trim())
      errors.add(str((e as Record<string, unknown>).msg).trim());
  const connections = new Map<string, string>();
  for (const c of Array.isArray(d.connections) ? d.connections : []) {
    const r = c as Record<string, unknown>;
    if (str(r?.conn_id) && str(r?.name)) connections.set(str(r.conn_id), str(r.name));
  }
  const accounts: BankAccount[] = [];
  for (const a of Array.isArray(d.accounts) ? d.accounts : []) {
    if (!a || typeof a !== 'object') continue;
    const r = a as Record<string, unknown>;
    const id = str(r.id);
    if (!id) continue;
    const org = r.org && typeof r.org === 'object' ? (r.org as Record<string, unknown>) : null;
    const transactions: BankTransaction[] = [];
    for (const t of Array.isArray(r.transactions) ? r.transactions : []) {
      if (!t || typeof t !== 'object') continue;
      const x = t as Record<string, unknown>;
      if (!str(x.id) || !Number.isFinite(num(x.posted)) || !Number.isFinite(num(x.amount))) continue;
      transactions.push({
        id: str(x.id),
        posted: num(x.posted),
        amount: str(x.amount),
        description: str(x.description),
        payee: str(x.payee) || null,
        memo: str(x.memo) || null,
        pending: x.pending === true || x.pending === 1 || x.pending === 'true',
      });
    }
    accounts.push({
      id,
      name: str(r.name).trim() || 'Account',
      org: (str(org?.name) || connections.get(str(r.conn_id)) || str(r.conn_name) || str(org?.domain)).trim() || null,
      currency: str(r.currency).trim() || 'USD',
      transactions,
    });
  }
  return { accounts, errors: [...errors] };
}

/**
 * GET /accounts: the bank accounts of the connection, with their posted transactions since `startDate` (Unix seconds)
 * unless `balancesOnly`; only `accountIds` when given. One request, as SimpleFIN asks for at most 24 a day.
 */
export async function fetchAccounts(
  access: string,
  opts: { startDate?: number; accountIds?: readonly string[]; balancesOnly?: boolean },
  fetchFn: FetchLike,
): Promise<{ accounts: BankAccount[]; errors: string[] }> {
  const { base, authorization } = accessParts(access);
  const q = new URLSearchParams();
  if (opts.startDate !== undefined) q.set('start-date', String(Math.floor(opts.startDate)));
  if (opts.balancesOnly) q.set('balances-only', '1');
  for (const id of opts.accountIds ?? []) q.append('account', id);
  const query = q.toString();
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchFn(`${base}/accounts${query ? `?${query}` : ''}`, {
      ...PRIVATE,
      method: 'GET',
      headers: { Authorization: authorization, Accept: 'application/json' },
    });
  } catch {
    throw new BankProblem('SimpleFIN couldn’t be reached. Check your connection and try again.');
  }
  if (res.status === 403)
    throw new BankProblem('SimpleFIN refused this connection. Disconnect, then connect again with a new setup token.');
  if (res.status === 402)
    throw new BankProblem(
      'SimpleFIN says your subscription needs paying. Renew it at SimpleFIN Bridge, then try again.',
    );
  if (!res.ok)
    throw new BankProblem(`SimpleFIN couldn’t send your transactions (error ${res.status}). Try again later.`);
  let json: unknown;
  try {
    json = JSON.parse(await res.text());
  } catch {
    throw new BankProblem('SimpleFIN answered with something that couldn’t be read. Try again later.');
  }
  return readAccountSet(json);
}

/** A Unix time's day, in UTC, so every device reads the same day from it. */
export const utcDay = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

const blank = (s: string | null | undefined) => (s?.trim() ? s.trim().replace(/\s+/g, ' ') : null);

/**
 * A bank account's posted transactions as a file account for Import Transactions: dates as UTC days, the bank's id as
 * the FITID, the payee SimpleFIN names (else the bank's description), the description as the memo when it says more.
 * Pending ones are left out: they come once posted. In date order, then by id, so a repeat pull numbers them the same.
 */
export function bankFileAccount(a: BankAccount): FileAccount {
  const transactions: RawTransaction[] = a.transactions
    .filter((t) => !t.pending && t.posted > 0 && Number.isFinite(Number(t.amount)))
    .map((t) => ({ t, date: utcDay(t.posted) }))
    .sort((x, y) => (x.date === y.date ? (x.t.id < y.t.id ? -1 : x.t.id > y.t.id ? 1 : 0) : x.date < y.date ? -1 : 1))
    .map(({ t, date }) => {
      const description = blank(t.description);
      const payee = blank(t.payee) ?? description ?? '';
      const memo = blank(t.memo) ?? (description && description !== payee ? description : null);
      return {
        date,
        amount: Number(t.amount),
        payee,
        memo,
        checkNumber: null,
        category: null,
        fitId: `${BANK_FITID}${t.id}`,
        lines: null,
      };
    });
  const account: RawAccount = {
    fid: 'SimpleFIN',
    bankAccountId: a.id,
    accountType: null,
    transactions,
    orders: [],
    fromBank: true,
  };
  return { fileName: 'SimpleFIN', kind: 'ofx', account, label: bankLabel(a) };
}

// Kept on this device -------------------------------------------------------------------------------------------------

/** What this device keeps for Bank Import. */
export interface BankState {
  /** SimpleFIN's access URL (with its credentials); null when not connected. */
  access: string | null;
  accounts: BankAccountInfo[];
  /** By budget path: each account of the budget linked to one bank account, by id. */
  links: Record<string, Record<string, string>>;
  /** By budget path and bank account id: when it was last imported from (Unix seconds). */
  imported: Record<string, Record<string, number>>;
}

const KEY = 'dd.bankImport';
const EMPTY: BankState = { access: null, accounts: [], links: {}, imported: {} };

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function readBank(store: Pick<Storage, 'getItem'> | null): BankState {
  try {
    const raw = store?.getItem(KEY);
    if (!raw) return EMPTY;
    const s = JSON.parse(raw) as Partial<BankState>;
    return {
      access: typeof s.access === 'string' ? s.access : null,
      accounts: Array.isArray(s.accounts) ? s.accounts : [],
      links: s.links ?? {},
      imported: s.imported ?? {},
    };
  } catch {
    return EMPTY;
  }
}

/** Keeps `state`; disconnected with nothing linked, nothing is kept at all. False when the browser won't keep it. */
export function writeBank(store: Store | null, state: BankState): boolean {
  try {
    if (!store) return false;
    if (!state.access && !Object.keys(state.links).length) store.removeItem(KEY);
    else store.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/** Connected to SimpleFIN with `access`, listing `accounts`; links to bank accounts no longer listed are dropped. */
export function connected(
  state: BankState,
  access: string,
  accounts: readonly BankAccount[] | readonly BankAccountInfo[],
): BankState {
  const listed = accounts.map(({ id, name, org, currency }) => ({ id, name, org, currency }));
  const ids = new Set(listed.map((a) => a.id));
  const links = Object.fromEntries(
    Object.entries(state.links).map(([budget, l]) => [
      budget,
      Object.fromEntries(Object.entries(l).filter(([, bank]) => ids.has(bank))),
    ]),
  );
  return { ...state, access, accounts: listed, links };
}

/** Disconnected: the access URL, the bank accounts and every link are forgotten. */
export const disconnected = (): BankState => EMPTY;

/** The budget's links: its account id → bank account id. */
export const linksOf = (state: BankState, budget: string): Record<string, string> => state.links[budget] ?? {};

/**
 * Links the budget's account `accountId` to the bank account `bankId`, or unlinks it (null). One to one: a bank account
 * linked here is unlinked from any other account of the budget.
 */
export function linkAccount(state: BankState, budget: string, accountId: string, bankId: string | null): BankState {
  const mine = Object.fromEntries(
    Object.entries(linksOf(state, budget)).filter(([id, bank]) => id !== accountId && bank !== bankId),
  );
  if (bankId) mine[accountId] = bankId;
  return { ...state, links: { ...state.links, [budget]: mine } };
}

/** Notes that the bank account `bankId` was imported from at `at` (Unix seconds), which later pulls start from. */
export function importedFrom(state: BankState, budget: string, bankId: string, at: number): BankState {
  return {
    ...state,
    imported: { ...state.imported, [budget]: { ...state.imported[budget], [bankId]: Math.floor(at) } },
  };
}

const DAY = 86400;

/**
 * Where a pull starts (Unix seconds, a UTC midnight): 30 days back for a bank account never imported from, else a week
 * before the last import (SimpleFIN advises overlapping), never more than 90 days back, SimpleFIN's limit.
 */
export function pullStart(lastImported: number | null | undefined, now: number): number {
  const midnight = (s: number) => Math.floor(s / DAY) * DAY;
  const from = lastImported ? lastImported - 7 * DAY : now - 30 * DAY;
  return midnight(Math.max(from, now - 89 * DAY));
}

/** A pull: the file accounts to import, in the order of `accountIds`, and what to tell the person. */
export interface Pulled {
  files: FileAccount[];
  problems: string[];
}

/**
 * Pulls the budget's linked bank accounts, the account `first` first, in one request. A bank account in another
 * currency than the budget's `currency` (ISO 4217) is left out, as are ones with nothing to import.
 */
export async function pull(
  state: BankState,
  budget: string,
  currency: string | null,
  now: number,
  fetchFn: FetchLike,
  first?: string,
): Promise<Pulled> {
  if (!state.access) throw new BankProblem(BANK_WORDS.noLinks);
  const links = Object.entries(linksOf(state, budget)).sort(([a], [b]) => (a === first ? -1 : b === first ? 1 : 0));
  if (!links.length) throw new BankProblem(BANK_WORDS.noLinks);
  const banks = links.map(([, bank]) => bank);
  const start = Math.min(...banks.map((b) => pullStart(state.imported[budget]?.[b], now)));
  const got = await fetchAccounts(state.access, { startDate: start, accountIds: banks }, fetchFn);
  const problems = got.errors.map((e) => `SimpleFIN: ${e}`);
  const files: FileAccount[] = [];
  for (const bank of banks) {
    const known = state.accounts.find((a) => a.id === bank);
    const a = got.accounts.find((x) => x.id === bank);
    if (!a) {
      problems.push(
        `${known ? bankLabel(known) : 'A linked bank account'}: SimpleFIN didn’t send this account. Check it at SimpleFIN Bridge.`,
      );
      continue;
    }
    if (currency && /^[A-Z]{3}$/.test(a.currency) && a.currency !== currency) {
      problems.push(
        `${bankLabel(a)}: this account is in ${a.currency} and the budget is in ${currency}, so it was left out.`,
      );
      continue;
    }
    const file = bankFileAccount(a);
    if (!file.account.transactions.length)
      problems.push(`${bankLabel(a)}: no posted transactions since ${utcDay(start)}.`);
    else files.push(file);
  }
  return { files, problems };
}

/** The browser's storage, or null where it is refused (a private window). */
export function deviceStorage(): Store | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * What both views do for Import from Bank: pulls the budget's linked bank accounts and has Import Transactions start
 * each one in the account it is linked to (desktop's remembered account, rememberAccount).
 */
export async function pullForImport(
  store: Store | null,
  budget: string,
  currency: string | null,
  fetchFn: FetchLike,
  first?: string,
  now = Date.now() / 1000,
): Promise<Pulled> {
  const state = readBank(store);
  const got = await pull(state, budget, currency, now, fetchFn, first);
  const links = linksOf(state, budget);
  for (const f of got.files) {
    const accountId = Object.keys(links).find((id) => links[id] === f.account.bankAccountId);
    if (store && accountId) rememberAccount(store, budget, f.account, accountId);
  }
  return got;
}

/** After Import Transactions imported a pulled bank account: the next pull starts from now (pullStart). */
export function noteBankImport(store: Store | null, budget: string, file: FileAccount, now = Date.now() / 1000): void {
  if (!file.account.fromBank || !file.account.bankAccountId) return;
  writeBank(store, importedFrom(readBank(store), budget, file.account.bankAccountId, now));
}

/**
 * Import from Bank as both views start it, in this browser: the pull, never rejecting; what went wrong comes back as
 * problems for Import Transactions' results to show.
 */
export async function importFromBank(
  budget: string,
  currency: { locale: string; dateLocale: string },
  first?: string,
): Promise<Pulled> {
  try {
    const iso = currencyOfFormats({ currencyLocale: currency.locale }) || null;
    return await pullForImport(deviceStorage(), budget, iso, (url, init) => globalThis.fetch(url, init), first);
  } catch (e) {
    return {
      files: [],
      problems: [e instanceof BankProblem ? e.message : 'Import from Bank didn’t work. Try again later.'],
    };
  }
}

/** Connects with a setup token: claims it, lists the bank accounts, and keeps both on this device. */
export async function connectBank(token: string): Promise<BankState> {
  const fetchFn: FetchLike = (url, init) => globalThis.fetch(url, init);
  const access = await claim(token, fetchFn);
  const store = deviceStorage();
  // The access URL is kept before anything else, so a token claimed is never lost to a later failure.
  let state: BankState = { ...readBank(store), access };
  if (!writeBank(store, state))
    throw new BankProblem(
      'This browser won’t keep the connection (a private window?). Open Dollar Duty in a normal window and try again with a new token.',
    );
  const got = await fetchAccounts(access, { balancesOnly: true }, fetchFn);
  state = connected(state, access, got.accounts);
  writeBank(store, state);
  return state;
}

/** Lists the bank accounts again (SimpleFIN counts it as one request). */
export async function refreshBank(): Promise<BankState> {
  const store = deviceStorage();
  const state = readBank(store);
  if (!state.access) throw new BankProblem(BANK_WORDS.noLinks);
  const got = await fetchAccounts(state.access, { balancesOnly: true }, (url, init) => globalThis.fetch(url, init));
  const next = connected(state, state.access, got.accounts);
  writeBank(store, next);
  return next;
}

/** Links on this device, kept at once. */
export function setBankLink(budget: string, accountId: string, bankId: string | null): BankState {
  const store = deviceStorage();
  const next = linkAccount(readBank(store), budget, accountId, bankId);
  writeBank(store, next);
  return next;
}

/** Forgets the connection on this device. SimpleFIN keeps it until the person removes it there. */
export function disconnectBank(): BankState {
  writeBank(deviceStorage(), disconnected());
  return disconnected();
}
