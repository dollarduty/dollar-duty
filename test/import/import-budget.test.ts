// Importing new YNAB's export through the budgets the screens use (Budgets.importBudget): the budget is written as
// Create New Budget writes one, every file passes the protocol validator, desktop reads it with the export's balances,
// and an import that wouldn't come out right writes nothing.
import { importSource } from '../../src/engine/import';
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../harness/validator';
import { computeBudget } from '../../src/engine/core/math';
import { MemoryIO, openFolder } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';
import { budget as household } from './household';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };

function setup() {
  const store = new MemoryIO();
  const io = new ValidatingIO(store, {
    shapes: null,
    unverified: 'collect',
    may: { create: true, targets: true, flags: true, lines: true },
  });
  const origin = new Origin(store);
  return { store, io, origin, budget: createBudget(origin.tab(io)) };
}

describe('importing a budget from nYNAB', () => {
  it('writes a budget desktop reads with the export’s balances, and opens it as device A', async () => {
    const { store, io, budget } = setup();
    const path = await budget.importBudget(importSource({ name: 'Household', budget: household(), formats: FORMATS }));
    expect(path).toMatch(/^\/YNAB\/Household~[0-9A-F]{8}\.ynab4$/);
    expect(io.writes.slice(0, 4).map((w) => w.path.split('/').at(-1))).toEqual([
      'A.ydevice',
      'Budget.yfull',
      'readme.txt',
      'Budget.ymeta',
    ]);
    const desktop = await openFolder(store, path, { as: 'desktop' });
    const accounts = computeBudget(desktop.entities.values(), 2).accounts;
    expect(
      ['CHECKING', 'CARD', 'HOUSE', 'WALLET'].map((id) => [accounts.get(id)?.cleared, accounts.get(id)?.uncleared]),
    ).toEqual([
      [50000, -26000],
      [-10000, -10000],
      [0, 5000],
      [10000, 0],
    ]);

    const opened = await budget.open(path);
    expect(budget.view()).toMatchObject({
      path: opened.path,
      name: 'Household',
      loaded: true,
      device: 'A',
      waiting: 0,
      status: { kind: 'ok' },
    });
  });

  it('refuses an export whose accounts wouldn’t come out right, a bad name, or no connection, writing nothing', async () => {
    const { store, origin, budget } = setup();
    const wrong = household();
    wrong.accounts[1].uncleared_balance -= 1000;
    await expect(
      budget.importBudget(importSource({ name: 'Household', budget: wrong, formats: FORMATS })),
    ).rejects.toThrow('wouldn’t come out as YNAB has it: Card');
    await expect(
      budget.importBudget(importSource({ name: 'A/B', budget: household(), formats: FORMATS })),
    ).rejects.toThrow('cannot contain');
    origin.online = false;
    await expect(
      budget.importBudget(importSource({ name: 'Household', budget: household(), formats: FORMATS })),
    ).rejects.toThrow('needs a connection');
    expect(store.files.size).toBe(0);
  });
});
