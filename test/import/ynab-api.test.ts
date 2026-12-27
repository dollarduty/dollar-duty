// Reading plans from new YNAB's API (src/engine/import/ynab-api.ts) with a fake fetch: the token goes only to
// api.ynab.com, as a bearer header, and YNAB's refusals come back in words.
import { describe, expect, it } from 'vitest';
import { type FetchLike, getPlan, listPlans } from '../../src/engine/import';
import { budget } from './household';

function fake(routes: Record<string, { status: number; body: unknown }>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const r = routes[url] ?? { status: 404, body: {} };
    return { ok: r.status === 200, status: r.status, text: async () => JSON.stringify(r.body) };
  };
  return { calls, fetchFn };
}

describe('reading plans from YNAB', () => {
  it('lists plans newest first, sending the token only to api.ynab.com and nothing else of the browser’s', async () => {
    const { calls, fetchFn } = fake({
      'https://api.ynab.com/v1/plans': {
        status: 200,
        body: {
          data: {
            plans: [
              { id: 'a', name: 'Old', last_modified_on: '2025-01-01T00:00:00Z' },
              { id: 'b', name: 'New', last_modified_on: '2026-01-01T00:00:00Z' },
            ],
          },
        },
      },
    });
    expect((await listPlans(' tok ', fetchFn)).map((p) => p.name)).toEqual(['New', 'Old']);
    expect(calls).toHaveLength(1);
    expect(calls[0].init).toMatchObject({
      headers: { Authorization: 'Bearer tok' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  });

  it('reads one plan whole, falling back to the older "budgets" path', async () => {
    const { calls, fetchFn } = fake({
      'https://api.ynab.com/v1/budgets/x%2Fy': { status: 200, body: { data: { budget: budget() } } },
    });
    expect((await getPlan('tok', 'x/y', fetchFn)).name).toBe('Household');
    expect(calls.map((c) => c.url)).toEqual([
      'https://api.ynab.com/v1/plans/x%2Fy',
      'https://api.ynab.com/v1/budgets/x%2Fy',
    ]);
  });

  it('says why when there is no token, YNAB refuses it, limits it, or can’t be reached', async () => {
    await expect(listPlans('  ', fake({}).fetchFn)).rejects.toThrow('Paste your YNAB personal access token');
    await expect(
      listPlans('t', fake({ 'https://api.ynab.com/v1/plans': { status: 401, body: {} } }).fetchFn),
    ).rejects.toThrow('didn’t accept that token');
    await expect(
      listPlans('t', fake({ 'https://api.ynab.com/v1/plans': { status: 429, body: {} } }).fetchFn),
    ).rejects.toThrow('limiting requests');
    await expect(listPlans('t', async () => Promise.reject(new TypeError('Failed to fetch')))).rejects.toThrow(
      'Couldn’t reach YNAB',
    );
  });
});
