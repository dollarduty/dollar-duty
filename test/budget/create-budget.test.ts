// Creating a budget through the budgets the screens use (Budgets.create): the new budget, opened, is this phone's device A,
// syncs its changes as diffs every device reads, and every file it writes passes the protocol validator.
import { describe, expect, it } from 'vitest';
import { ProtocolViolation, ValidatingIO } from '../../harness/validator';
import { MemoryIO, openFolder } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const PERSONAL = { name: 'Home', type: 'Personal', currencyLocale: 'hi_IN', dateLocale: 'en_GB' } as const;

function setup() {
  const store = new MemoryIO();
  const io = new ValidatingIO(store, { shapes: null, unverified: 'collect', may: { create: true } });
  const origin = new Origin(store);
  const budget = createBudget(origin.tab(io));
  return { store, io, origin, budget };
}

describe('creating a budget', () => {
  it('opens it as device A with the starting categories, and its changes reach desktop as diffs', async () => {
    const { store, io, budget } = setup();
    const opened = await budget.open(await budget.create(PERSONAL));
    expect(opened.path).toMatch(/^\/YNAB\/Home~[0-9A-F]{8}\.ynab4$/);
    expect(budget.view()).toMatchObject({
      path: opened.path,
      name: 'Home',
      loaded: true,
      device: 'A',
      waiting: 0,
      status: { kind: 'ok' },
    });
    expect(budget.view().groups.map((g) => g.name)).toEqual(
      expect.arrayContaining(['Bills', 'Daily Life', 'Not Every Month', 'Saving Up', 'Paying Off', 'Giving']),
    );
    const month = budget.view().today.slice(0, 7);
    budget.change({ budget: 1234, month, categoryId: 'A16' });
    await budget.sync();
    expect(budget.view().waiting).toBe(0);
    const desktop = await openFolder(store, opened.path, { as: 'desktop' });
    const cell = [...desktop.entities.values()].find(
      (e) => e.entityType === 'monthlyCategoryBudget' && e.categoryId === 'A16' && !e.isTombstone,
    );
    expect(cell?.budgeted).toBe(1234);
    expect(io.writes.slice(0, 4).map((w) => w.path.split('/').at(-1))).toEqual([
      'A.ydevice',
      'Budget.yfull',
      'readme.txt',
      'Budget.ymeta',
    ]);
    expect(io.writes.every((w) => w.op !== 'write' || w.path.endsWith('A.ydevice'))).toBe(true);
  });

  it('lists the new budget with the others, and a second one with the same name as "(2)"', async () => {
    // A ValidatingIO watches one device in one budget; here the phone is a device in two.
    const budget = createBudget(new Origin(new MemoryIO()).tab());
    await budget.create(PERSONAL);
    const second = await budget.open(await budget.create({ ...PERSONAL, name: 'home' }));
    expect(second.view().name).toBe('home (2)');
    expect((await budget.find()).choices.map((c) => c.name)).toEqual(['Home', 'home (2)']);
  });

  it('refuses a name or locale desktop refuses, or no connection, writing nothing', async () => {
    const { store, origin, budget } = setup();
    await expect(budget.create({ ...PERSONAL, name: 'A/B' })).rejects.toThrow('cannot contain');
    await expect(budget.create({ ...PERSONAL, currencyLocale: 'en_IN' })).rejects.toThrow('no currency format');
    await expect(budget.create({ ...PERSONAL, dateLocale: 'xx_XX' })).rejects.toThrow('no date format');
    origin.online = false;
    await expect(budget.create(PERSONAL)).rejects.toThrow('needs a connection');
    expect(store.files.size).toBe(0);
    expect(budget.view().path).toBe('');
  });

  it('is refused by the validator without may.create', async () => {
    const store = new MemoryIO();
    const budget = createBudget(
      new Origin(store).tab(new ValidatingIO(store, { shapes: null, unverified: 'collect' })),
    );
    await expect(budget.create(PERSONAL)).rejects.toBeInstanceOf(ProtocolViolation);
    expect([...store.files.keys()].some((p) => p.endsWith('Budget.ymeta'))).toBe(false);
  });
});
