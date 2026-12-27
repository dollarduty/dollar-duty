// The choices this phone keeps for the budget: the name it is listed under in YNAB 4, and the account each budget's new
// transactions start in. They live in the budget's journal, so a new tab, a new page load or a sign-out keeps them.
import { describe, expect, it, vi } from 'vitest';
import { phoneChoices } from '../../src/engine/budget/session/journal';
import { memoryKeyValue } from '../../src/engine/kv';
import { openFolder } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { BUDGET } from '../support/fixture';
import { Origin } from '../support/origin';
import { sampleBudget } from '../support/sample-budget';

const OTHER = '/YNAB/Other~AAAAAAAA.ynab4';

describe('phoneChoices, the choices kept in the journal', () => {
  it('gives the defaults when nothing is saved', () => {
    expect(phoneChoices(memoryKeyValue(), 'choices').get()).toEqual({
      deviceName: 'iPhone (web)',
      defaultAccounts: {},
    });
  });
  it('keeps a change across a new reader of the same storage, and leaves the other field as it was', () => {
    const storage = memoryKeyValue();
    phoneChoices(storage, 'choices').set({ deviceName: 'Pocket' });
    phoneChoices(storage, 'choices').set({ defaultAccounts: { [BUDGET]: 'VISA' } });
    expect(phoneChoices(storage, 'choices').get()).toEqual({
      deviceName: 'Pocket',
      defaultAccounts: { [BUDGET]: 'VISA' },
    });
  });
  it('does not throw when the phone refuses the write', () => {
    const full = {
      ...memoryKeyValue(),
      setItem: () => {
        throw new Error('storage full');
      },
    };
    expect(() => phoneChoices(full, 'choices').set({ deviceName: 'Pocket' })).not.toThrow();
  });
});

describe('the device name and default accounts belong to the budget', () => {
  it('the name this phone is listed under is the one set, and it reaches the device file the sync publishes', async () => {
    const io = sampleBudget();
    const origin = new Origin(io);
    const budgets = createBudget(origin.tab());
    budgets.setDeviceName('Pocket');
    expect(budgets.deviceName()).toBe('Pocket');
    budgets.open(BUDGET);
    await budgets.sync();
    const letter = budgets.view().device;
    const row = (await openFolder(io, BUDGET, { as: 'phone' })).devices.find((d) => d.letter === letter)!;
    expect(row.name).toBe('Pocket');
  });

  it('a default account is set for the open budget, shown by its view, and cleared by null for that budget only', () => {
    const origin = new Origin(sampleBudget());
    const budgets = createBudget(origin.tab());
    budgets.open(BUDGET);
    budgets.opened().setDefaultAccount('VISA');
    expect(budgets.view().defaultAccount).toBe('VISA');

    budgets.open(OTHER);
    budgets.opened().setDefaultAccount('CHK');
    budgets.open(BUDGET);
    budgets.opened().setDefaultAccount(null);
    expect(budgets.view().defaultAccount).toBeNull();
    budgets.open(OTHER);
    expect(budgets.view().defaultAccount).toBe('CHK');
  });

  it('a default account survives a new budget object on the same journal, and signing out', () => {
    const origin = new Origin(sampleBudget());
    createBudget(origin.tab()).open(BUDGET);
    const first = createBudget(origin.tab());
    first.open(BUDGET);
    first.opened().setDefaultAccount('VISA');

    const later = createBudget(origin.tab());
    later.open(BUDGET);
    expect(later.view().defaultAccount).toBe('VISA');
    later.forget();
    later.open(BUDGET);
    expect(later.view().defaultAccount).toBe('VISA');
  });

  it("another tab's budget object is told when the choices change", () => {
    const origin = new Origin(sampleBudget());
    const here = createBudget(origin.tab());
    const there = createBudget(origin.tab());
    const heard = vi.fn();
    there.watch(heard);
    here.setDeviceName('Pocket');
    expect(heard).toHaveBeenCalled();

    heard.mockClear();
    here.open(BUDGET);
    here.opened().setDefaultAccount('VISA');
    expect(heard).toHaveBeenCalled();
  });
});
