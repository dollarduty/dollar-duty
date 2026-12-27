// SimpleFIN Bridge's protocol (docs/bank-import.md): a setup token claimed, and the bank accounts asked for. The access
// URL is a password to the person's bank data, so its credentials are never put in a URL: requests carry them as an
// Authorization header.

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

const NOT_A_TOKEN =
  'That isn’t a SimpleFIN setup token. Copy the whole token from SimpleFIN Bridge and paste it again.';

/** The claim URL a setup token (base64 of it) holds. */
function claimUrl(token: string): string {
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
function accessParts(access: string): { base: string; authorization: string } {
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
function readAccountSet(json: unknown): { accounts: BankAccount[]; errors: string[] } {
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
