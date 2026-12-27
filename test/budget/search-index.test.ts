// The search's index of a budget's transactions is made once for each state of the budget: the desktop's sidebar counts
// what needs the person with two searches after every change, and on a long budget making it is most of a search.
import { expect, it, vi } from 'vitest';
import { emptyLog, type Ids, record } from '../../src/engine/budget/changes';
import type { Entity } from '../../src/engine/sync';

const { made } = vi.hoisted(() => ({ made: { times: 0 } }));
vi.mock('../../src/engine/budget/view/search', async (original) => {
  const real = await original<typeof import('../../src/engine/budget/view/search')>();
  return {
    ...real,
    searchables: (live: Iterable<Entity>) => {
      made.times++;
      return real.searchables(live);
    },
  };
});
const { searchRows } = await import('../../src/engine/budget/view');

const TODAY = '2026-10-20';
const tx = (entityId: string, memo: string) => ({
  entityType: 'transaction',
  entityId,
  accountId: 'CHK',
  date: '2026-10-01',
  amount: -10,
  memo,
  cleared: 'Uncleared',
  accepted: true,
});
const SYNCED = new Map(
  [
    { entityType: 'account', entityId: 'CHK', accountName: 'Checking', accountType: 'Checking', onBudget: true },
    tx('T1', 'apples'),
    tx('T2', 'pears'),
  ].map((e) => [e.entityId, e as unknown as Entity]),
);

it('two searches of one budget share the index, and a change makes it anew', () => {
  const find = (log: Parameters<typeof searchRows>[1], query: string) =>
    searchRows(SYNCED, log, 'all', query, TODAY).rows.map((t) => t.id);
  expect(find(emptyLog(), 'apples')).toEqual(['T1']);
  expect(find(emptyLog(), 'pears')).toEqual(['T2']);
  expect(made.times).toBe(1);
  let n = 0;
  const ids: Ids = { entityId: () => `E${n++}`, actId: () => `A${n++}`, now: () => Date.parse(TODAY) };
  const { log } = record(emptyLog(), { edit: 'T1', set: { memo: 'pears too' } }, SYNCED, ids);
  expect(find(log, 'apples')).toEqual([]);
  expect(find(log, 'pears').sort()).toEqual(['T1', 'T2']);
  expect(made.times).toBe(2);
});
