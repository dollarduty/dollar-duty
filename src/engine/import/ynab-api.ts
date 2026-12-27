// New YNAB's own API, read with the person's personal access token (https://api.ynab.com): the list of their plans,
// and one plan whole, as the import reads an export file. The token is used for these calls only and goes nowhere but
// api.ynab.com: nothing here keeps it, and the host's fetch is passed in, so the engine itself makes no request.
// YNAB answers browsers directly (Access-Control-Allow-Origin: *), so no server of ours sees the token.
import { NotNynabError, parseNynab } from './nynab';
import type { NynabBudget } from '../core/nynab-types';

const API = 'https://api.ynab.com/v1';

export interface YnabPlan {
  id: string;
  name: string;
  /** ISO time, when YNAB gives it. */
  lastModified: string | null;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'text'>>;

/** A call to YNAB that failed, in words for the person. */
export class YnabApiError extends Error {}

async function get(token: string, path: string, fetchFn: FetchLike): Promise<{ status: number; text: string }> {
  const t = token.trim();
  if (!t) throw new YnabApiError('Paste your YNAB personal access token first.');
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchFn(`${API}${path}`, {
      headers: { Authorization: `Bearer ${t}`, Accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new YnabApiError('Couldn’t reach YNAB. Check the connection and try again.');
  }
  if (res.status === 401 || res.status === 403)
    throw new YnabApiError(
      'YNAB didn’t accept that token. Copy the whole token from YNAB’s Developer Settings, or make a new one.',
    );
  if (res.status === 429)
    throw new YnabApiError('YNAB is limiting requests from this token for now (200 an hour). Try again later.');
  return { status: res.status, text: await res.text() };
}

/** The person's plans (budgets), newest first. */
export async function listPlans(token: string, fetchFn: FetchLike): Promise<YnabPlan[]> {
  // "plans" since API v1.78; "budgets" before it, which YNAB may still answer.
  let r = await get(token, '/plans', fetchFn);
  if (r.status === 404) r = await get(token, '/budgets', fetchFn);
  if (r.status !== 200) throw new YnabApiError(`YNAB answered with an error (${r.status}). Try again later.`);
  const data = (JSON.parse(r.text) as { data?: { plans?: unknown[]; budgets?: unknown[] } }).data;
  const list = (data?.plans ?? data?.budgets ?? []) as { id: string; name: string; last_modified_on?: string | null }[];
  return list
    .map((p) => ({ id: p.id, name: p.name, lastModified: p.last_modified_on ?? null }))
    .sort((a, b) => (b.lastModified ?? '').localeCompare(a.lastModified ?? ''));
}

/** One plan whole: its accounts, categories, months, transactions and schedules. */
export async function getPlan(token: string, id: string, fetchFn: FetchLike): Promise<NynabBudget> {
  const path = encodeURIComponent(id);
  let r = await get(token, `/plans/${path}`, fetchFn);
  if (r.status === 404) r = await get(token, `/budgets/${path}`, fetchFn);
  if (r.status !== 200) throw new YnabApiError(`YNAB answered with an error (${r.status}). Try again later.`);
  try {
    return parseNynab(r.text);
  } catch (e) {
    throw new YnabApiError(
      e instanceof NotNynabError ? 'YNAB sent something that isn’t a whole plan. Try again later.' : String(e),
    );
  }
}
