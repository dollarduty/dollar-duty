// Adding an owing account to a budget whose first master category sits at sortableIndex 0, where desktop would have to
// renumber to fit Pre-YNAB Debt in: the whole change is refused, never the account without its starting balance.
import { expect, it } from 'vitest';
import { apply, emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { record } from '../../src/engine/budget/changes/record';
import { type Entity, Replica } from '../../src/engine/sync';

const synced = new Map<string, Entity>(
  [
    { entityType: 'account', entityId: 'CHK', accountName: 'Checking', onBudget: true, sortableIndex: 0 },
    {
      entityType: 'masterCategory',
      entityId: 'MasterCategory/__Hidden__',
      name: 'Hidden Categories',
      sortableIndex: -1073741824,
    },
    { entityType: 'masterCategory', entityId: 'A7', name: 'Bills', sortableIndex: 0 },
    { entityType: 'payee', entityId: 'SB', name: 'Starting Balance', enabled: false },
    { entityType: 'monthlyBudget', entityId: 'MB/2026-10', month: '2026-10-01', note: null },
  ].map((e) => [e.entityId, e as Entity]),
);
let n = 0;
const ids = (): Ids => ({ entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 });

it('refuses the account up front, saying why', () => {
  const out = record(
    emptyLog(),
    { addAccount: { name: 'Visa', type: 'CreditCard', onBudget: true }, balance: -500, date: '2026-10-27' },
    synced,
    ids(),
  );
  expect(out.done).toBe('debt-on-desktop');
  expect(out.log.acts).toHaveLength(0);
});

it('sets a step aside whole when one of its writes cannot be made: never the account without its starting balance', () => {
  // A log recorded before the check (or on another device): the account, then its owed starting balance.
  const roomy = new Map([...synced].map(([id, e]) => [id, id === 'A7' ? { ...e, sortableIndex: 1879048191 } : e]));
  const out = record(
    emptyLog(),
    { addAccount: { name: 'Visa', type: 'CreditCard', onBudget: true }, balance: -500, date: '2026-10-27' },
    roomy,
    ids(),
  );
  expect(out.done).toBe('account-added');
  const replica = new Replica({ device: 'phone' }, new Map([...synced].map(([id, e]) => [id, { ...e }])));
  const counter = replica.ownCounter();
  expect(apply(replica, out.log)).toEqual([
    { aside: 'Desktop would renumber the groups to make room for Pre-YNAB Debt' },
  ]);
  expect([...replica.entities.values()].filter((x) => x.entityType === 'account')).toHaveLength(1);
  expect(replica.entities.has('MasterCategory/__PreYNABDebtMaster__')).toBe(false);
  // Nothing is left to upload, and no counter was spent.
  expect([replica.changed.size, replica.ownCounter()]).toEqual([0, counter]);
  // And with room, the whole step is written.
  const ok = fold(roomy, out.log).entities;
  expect([...ok.values()].filter((x) => x.entityType === 'transaction' && x.amount === -500)).toHaveLength(1);
});
