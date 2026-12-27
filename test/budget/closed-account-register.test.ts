// A closed account's register can be read, and All Accounts lists its rows, as desktop's holds every transaction
// (Account.as:137-143: the all-accounts account takes the context's transactions, closed accounts' included).
import { expect, it } from 'vitest';
import { registerBalances } from '../../src/desktop/model/register';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { olderRows, readBudget } from '../../src/engine/budget/view/view';
import type { Entity } from '../../src/engine/sync';

const tx = (id: string, accountId: string, amount: number, extra: Record<string, unknown> = {}) =>
  ({
    entityId: id,
    entityType: 'transaction',
    accountId,
    date: '2026-10-02',
    amount,
    cleared: 'Cleared',
    categoryId: null,
    ...extra,
  }) as Entity;

const base = [
  { entityId: 'MB/2026-10', entityType: 'monthlyBudget', month: '2026-10-01' },
  { entityId: 'CHK', entityType: 'account', accountName: 'Checking', onBudget: true, sortableIndex: 0 },
  { entityId: 'OLD', entityType: 'account', accountName: 'Old Card', onBudget: true, hidden: true, sortableIndex: 1 },
] as Entity[];
const read = (entities: Entity[]) => new Map(entities.map((e) => [e.entityId, e]));
const view = (entities: Entity[]) => readBudget(read(entities), undefined, {}, '2026-10');

it("gives a closed account its rows, and lists them in All Accounts, leaving open accounts' as they were", () => {
  const open = [tx('T1', 'CHK', 100)];
  const closed = [
    tx('T2', 'OLD', -40, { date: '2026-09-01' }),
    tx('T3', 'OLD', -5, { cleared: 'Uncleared' }),
    // A transfer between an open and a closed account: one side in each register.
    tx('T4', 'CHK', -45, { date: '2026-10-03', targetAccountId: 'OLD', transferTransactionId: 'T5' }),
    tx('T5', 'OLD', 45, { date: '2026-10-03', targetAccountId: 'CHK', transferTransactionId: 'T4' }),
  ];
  const before = view([...base, ...open]);
  const after = view([...base, ...open, ...closed]);
  const old = after.hiddenAccounts[0];
  expect(old?.transactions.map((t) => t.id)).toEqual(['T5', 'T3', 'T2']);
  expect(old).toMatchObject({ more: false, cleared: 5, uncleared: -5, balance: 0 });
  expect(after.accounts[0]?.transactions.map((t) => t.id)).toEqual(['T4', 'T1']);
  expect(after.activity.map((t) => t.id).sort()).toEqual(['T1', 'T2', 'T3', 'T4', 'T5']);
  const all = registerBalances(after, null);
  expect(all.cleared + all.uncleared).toBe(all.working);
  // The closed account moves nothing of the open ones' totals: All Accounts' header is theirs, as before.
  expect(after.accountTotals.onBudget).toBe(before.accountTotals.onBudget - 45);
  expect(after.accountTotals.hidden).toBe(0);
});

it('pages a closed account register older than its first rows', () => {
  const entities = [...base, ...Array.from({ length: 80 }, (_, i) => tx(`T${i}`, 'OLD', 1))];
  const old = view(entities).hiddenAccounts[0];
  expect(old?.more).toBe(true);
  const page = olderRows(read(entities), emptyLog(), 'OLD', old?.transactions.at(-1)?.id ?? null, 100);
  expect((old?.transactions.length ?? 0) + page.rows.length).toBe(80);
  expect(page.more).toBe(false);
});
