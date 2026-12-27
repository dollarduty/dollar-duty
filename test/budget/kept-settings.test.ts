// How a person works with a budget (what a payee fills in, Enter saves, progress bars…) is kept with the budget, so it
// survives signing out and reaches every device: written only to this device's own settings file beside the budget.
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import { memoryKeyValue } from '../../src/engine/kv';
import { createSettings } from '../../src/engine/prefs';
import { keepWithBudget } from '../../src/engine/prefs/with-budget';
import { MemoryIO } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

function phone(store: MemoryIO) {
  const io = new ValidatingIO(store, { shapes: null, unverified: 'collect', may: { create: true, settings: true } });
  const origin = new Origin(store);
  origin.now = new Date(2026, 11, 23, 12).getTime();
  const budget = createBudget(origin.tab(io));
  const settings = createSettings(memoryKeyValue(), { prefix: 't.', defaultAppKey: '' });
  keepWithBudget(settings, {
    settings: () => budget.opened().settings(),
    keep: (c, o) => budget.opened().keepSettings(c, o),
    watch: budget.watch,
  });
  return { origin, budget, settings };
}
const bars = (p: ReturnType<typeof phone>) => p.settings.section('budget-tab', { bars: true, filter: 'all' });
const files = (store: MemoryIO, path: string) =>
  [...store.files.keys()].filter((k) => k.startsWith(`${path}/dollar-duty.settings.`));

async function home() {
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
  const join = async () => {
    const p = phone(store);
    await p.budget.open(path);
    await p.budget.sync();
    return p;
  };
  return { store, first, path, join };
}

describe('settings kept with the budget', () => {
  it('come back on a device that starts with nothing, as one does after signing out', async () => {
    const { first, join } = await home();
    first.settings.prefs.set({ saveOnEnter: true, autofill: { category: false, memo: true, amount: false } });
    bars(first).set({ ...bars(first).get(), bars: false, filter: 'overspent' });
    await first.budget.sync();

    const again = await join();
    expect(again.settings.prefs.get()).toMatchObject({
      saveOnEnter: true,
      deselectOnSave: false,
      autofill: { category: false, memo: true, amount: false },
    });
    expect(bars(again).get()).toEqual({ bars: false, filter: 'all' });
  });

  it('leave what belongs to the device on it, and write nothing until a shared one is chosen', async () => {
    const { store, first, path, join } = await home();
    first.settings.prefs.set({ haptics: false, openToEntry: true });
    await first.budget.sync();
    expect(files(store, path)).toEqual([]);
    first.settings.prefs.set({ mathKeys: true });
    await first.budget.sync();
    expect(files(store, path)).toHaveLength(1);
    expect((await join()).settings.prefs.get()).toMatchObject({ mathKeys: true, haptics: true, openToEntry: false });
  });

  it('take a device’s earlier choices along with the first one kept, but never over another device’s', async () => {
    const { store, first, path, join } = await home();
    // Chosen before the budget kept any: only this device has them.
    first.settings.shared.adopt({ saveOnEnter: true });
    first.settings.prefs.set({ mathKeys: true });
    await first.budget.sync();
    const other = phone(store);
    other.settings.shared.adopt({ deselectOnSave: true });
    await other.budget.open(path);
    // Before this device has read the budget: its choice goes along, its other settings don't.
    other.settings.prefs.set({ mathKeys: false });
    await other.budget.sync();
    expect((await join()).settings.prefs.get()).toMatchObject({
      saveOnEnter: true,
      mathKeys: false,
      deselectOnSave: false,
    });
  });

  it('reach a device already open at its next sync, and tell its screens', async () => {
    const { first, join } = await home();
    const other = await join();
    let told = 0;
    other.settings.shared.onAdopted(() => told++);
    first.settings.prefs.set({ deselectOnSave: true });
    await first.budget.sync();
    await other.budget.sync();
    expect(other.settings.prefs.get().deselectOnSave).toBe(true);
    expect(told).toBe(1);
  });

  it('work offline, and are sent by the next sync', async () => {
    const { store, first, path, join } = await home();
    first.origin.online = false;
    first.settings.prefs.set({ mathKeys: true });
    expect(first.settings.prefs.get().mathKeys).toBe(true);
    expect(files(store, path)).toEqual([]);
    first.origin.online = true;
    await first.budget.sync();
    expect((await join()).settings.prefs.get().mathKeys).toBe(true);
  });

  it('are left alone when a later version wrote them, and the budget still opens', async () => {
    const { store, first, path } = await home();
    const later = `${path}/dollar-duty.settings.CCCCCCCC-0000-0000-0000-000000000003.json`;
    store.files.set(later, '{"version":2,"settings":{}}');
    first.settings.prefs.set({ mathKeys: true });
    await first.budget.sync();
    expect(first.budget.view().status.kind).toBe('ok');
    expect(files(store, path)).toEqual([later]);
    expect(first.settings.prefs.get().mathKeys).toBe(true);
  });
});
