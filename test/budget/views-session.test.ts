// Custom views through the budgets the screens use: a device saves, reorders and removes them writing only its own
// views file beside the budget, which the protocol validator allows; every other device takes them in at its next sync.
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import { MemoryIO } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

function phone(store: MemoryIO) {
  const io = new ValidatingIO(store, { shapes: null, unverified: 'collect', may: { create: true, views: true } });
  const origin = new Origin(store);
  origin.now = new Date(2026, 11, 11, 12).getTime();
  return { io, origin, budget: createBudget(origin.tab(io)) };
}

const viewFiles = (store: MemoryIO, path: string) =>
  [...store.files.keys()].filter((k) => k.startsWith(`${path}/dollar-duty.views.`));

describe('custom views on the budgets the screens use', () => {
  it('reach another device at its next sync: saved, reordered, removed, each device writing only its own file', async () => {
    const store = new MemoryIO();
    const first = phone(store);
    const path = await first.budget.create({
      name: 'Home',
      type: 'Personal',
      currencyLocale: 'en_US',
      dateLocale: 'en_US',
    });
    await first.budget.open(path);
    await first.budget.sync();
    const other = phone(store);
    await other.budget.open(path);
    await other.budget.sync();
    const group = first.budget.view().groups[0];
    const cat = group.categories[0].id;

    await first.budget.opened().setViews({
      views: {
        v1: { name: 'Bills', groups: [group.id], categories: [] },
        v2: { name: 'One', groups: [], categories: [cat] },
      },
    });
    expect(first.budget.view().customViews.views.map((v) => v.name)).toEqual(['Bills', 'One']);
    await other.budget.sync();
    expect(other.budget.view().customViews.views.map((v) => v.name)).toEqual(['Bills', 'One']);

    await other.budget.opened().setViews({ order: ['all', 'view:v2', 'overspent', 'view:v1'] });
    await first.budget.sync();
    expect(first.budget.view().customViews.order.slice(0, 4)).toEqual(['all', 'view:v2', 'overspent', 'view:v1']);

    await first.budget.opened().setViews({ views: { v2: null } });
    await other.budget.sync();
    expect(other.budget.view().customViews.views.map((v) => v.id)).toEqual(['v1']);
    expect(viewFiles(store, path)).toHaveLength(2);
  });

  it('are refused, changing nothing, while offline', async () => {
    const store = new MemoryIO();
    const first = phone(store);
    const path = await first.budget.create({
      name: 'Home',
      type: 'Personal',
      currencyLocale: 'en_US',
      dateLocale: 'en_US',
    });
    await first.budget.open(path);
    await first.budget.sync();
    first.origin.online = false;
    await expect(
      first.budget.opened().setViews({ views: { v1: { name: 'Bills', groups: [], categories: ['x'] } } }),
    ).rejects.toThrow(/connection to Dropbox/);
    expect(viewFiles(store, path)).toEqual([]);
  });
});
