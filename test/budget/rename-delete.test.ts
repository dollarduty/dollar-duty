// Renaming and deleting a budget (Budgets.rename, Budgets.remove). A rename moves the budget's folder to the new name and
// changes nothing in it, so YNAB 4 opens it as it was; this phone stays the same device in it, and what waits to sync goes
// up to the new path. A delete removes the folder and all this phone kept of it. Neither leaves a sync of the old path
// able to write a file there: that would make a broken budget folder of the old name.
import { describe, expect, it } from 'vitest';
import { createBudgets } from '../../src/engine/budget/session';
import { findBudgets, type MemoryIO, openFolder } from '../../src/engine/sync';
import { BUDGET } from '../support/fixture';
import { Origin } from '../support/origin';
import { add } from '../support/phone';
import { sampleBudget } from '../support/sample-budget';

const OTHER = '/YNAB/Other~11111111.ynab4';
const HOME = '/YNAB/Home~D293CE43.ynab4';
const under = (io: MemoryIO, path: string) => [...io.files.keys()].filter((k) => k.startsWith(`${path}/`));
const memos = async (io: MemoryIO, at: string) =>
  [...(await openFolder(io, at, { as: 'desktop' })).entities.values()]
    .filter((e) => e.entityType === 'transaction' && !e.isTombstone)
    .map((e) => e.memo);

async function phone() {
  const io = sampleBudget();
  for (const [k, v] of [...io.files]) io.files.set(k.replace(BUDGET, OTHER), v);
  const origin = new Origin(io);
  const budgets = createBudgets(origin.tab());
  await budgets.open(BUDGET);
  return { io, origin, budgets };
}

describe('renaming a budget', () => {
  it('moves its folder to the new name, keeping every file as it was', async () => {
    // A budget not open: the open one syncs once renamed, which writes to it.
    const { io, budgets } = await phone();
    const moved = '/YNAB/Home~11111111.ynab4';
    const before = new Map(under(io, OTHER).map((k) => [k.slice(OTHER.length), io.files.get(k)]));
    expect(await budgets.rename(OTHER, 'Home')).toBe(moved);
    expect(under(io, OTHER)).toEqual([]);
    expect(new Map(under(io, moved).map((k) => [k.slice(moved.length), io.files.get(k)]))).toEqual(before);
    expect((await findBudgets(io)).map((c) => c.name)).toEqual(['Home', 'Test']);
    expect((await openFolder(io, moved, { as: 'desktop' })).opens).toBe(true);
    expect(budgets.opened().path).toBe(BUDGET);
  });

  it('keeps the budget open under its new path, this phone the same device in it, and sends what waited there', async () => {
    const { io, budgets } = await phone();
    const devices = under(io, BUDGET).filter((k) => k.endsWith('.ydevice')).length;
    budgets.opened().change(add({ amount: -5, memo: 'before the rename' }));
    await budgets.rename(BUDGET, 'Home');
    expect(budgets.opened().path).toBe(HOME);
    await budgets.opened().sync();
    expect(budgets.opened().view()).toMatchObject({ loaded: true, waiting: 0, status: { kind: 'ok' } });
    expect(await memos(io, HOME)).toContain('before the rename');
    expect(under(io, HOME).filter((k) => k.endsWith('.ydevice')).length).toBe(devices);
    expect(under(io, BUDGET)).toEqual([]);
  });

  it('leaves a sync of the old path that comes after it nothing to write there', async () => {
    const { io, budgets } = await phone();
    const old = budgets.opened();
    old.change(add({ amount: -5, memo: 'queued' }));
    await Promise.all([budgets.rename(BUDGET, 'Home'), old.sync()]);
    await budgets.opened().sync();
    expect(under(io, BUDGET)).toEqual([]);
    expect(await memos(io, HOME)).toContain('queued');
  });

  it('leaves the backup a sync queued just before it nothing to write at the old path', async () => {
    const { io, budgets } = await phone();
    const old = budgets.opened();
    old.change(add({ amount: -5, memo: 'sent first' }));
    const sending = old.sync();
    await budgets.rename(BUDGET, 'Home');
    await sending;
    await budgets.opened().sync();
    expect(under(io, BUDGET)).toEqual([]);
  });

  it('refuses, moving nothing, a name desktop refuses, one another budget has, and any offline', async () => {
    const { io, origin, budgets } = await phone();
    const files = io.snapshot();
    await expect(budgets.rename(BUDGET, 'a/b')).rejects.toThrow(/cannot contain/);
    await expect(budgets.rename(BUDGET, ' ')).rejects.toThrow(/Give the budget a name/);
    await expect(budgets.rename(BUDGET, 'other')).rejects.toThrow(/already a budget named/);
    origin.online = false;
    await expect(budgets.rename(BUDGET, 'Home')).rejects.toThrow(/connection/);
    expect(io.snapshot()).toEqual(files);
    expect(budgets.opened().path).toBe(BUDGET);
  });

  it('is followed by another tab that had the budget open', async () => {
    const { origin, budgets } = await phone();
    const other = createBudgets(origin.tab());
    expect(other.opened().path).toBe(BUDGET);
    await budgets.rename(BUDGET, 'Home');
    expect(other.opened().path).toBe(HOME);
  });
});

describe('deleting a budget', () => {
  it('removes its folder and all this phone kept of it, and opens another when it was open', async () => {
    const { io, origin, budgets } = await phone();
    budgets.opened().change(add({ amount: -5, memo: 'never sent' }));
    await budgets.remove(BUDGET);
    expect(under(io, BUDGET)).toEqual([]);
    expect(under(io, OTHER).length).toBeGreaterThan(0);
    expect(budgets.opened().path).toBe('');
    expect([...origin.data.keys()].filter((k) => k.includes(BUDGET))).toEqual([]);
    expect(origin.data.get('dollar-duty.devices') ?? '').not.toContain(BUDGET);
    expect(await budgets.start()).toBeNull();
    expect(budgets.opened().path).toBe(OTHER);
  });

  it('opens nothing and writes nothing once the last one is deleted', async () => {
    const io = sampleBudget();
    const origin = new Origin(io);
    const budgets = createBudgets(origin.tab());
    expect(await budgets.start()).toBeNull();
    await budgets.remove(budgets.opened().path);
    expect(io.files.size).toBe(0);
    expect(await budgets.start()).toEqual({ kind: 'no-budget' });
    expect(io.files.size).toBe(0);
    expect(budgets.opened().path).toBe('');
  });

  it('writes nothing offline', async () => {
    const { io, origin, budgets } = await phone();
    const files = io.snapshot();
    origin.online = false;
    await expect(budgets.remove(BUDGET)).rejects.toThrow(/connection/);
    expect(io.snapshot()).toEqual(files);
    expect(budgets.opened().path).toBe(BUDGET);
  });
});
