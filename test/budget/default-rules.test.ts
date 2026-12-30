// The rules a new budget is made on: YNAB 4's, unless a budget here is already on new YNAB's.
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../harness/validator';
import { MemoryIO, RULES_FILE } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const HOME = { name: 'Home', type: 'Personal', currencyLocale: 'en_US', dateLocale: 'en_US' } as const;

function device(store: MemoryIO) {
  const origin = new Origin(store);
  const tab = () =>
    createBudget(
      origin.tab(new ValidatingIO(store, { shapes: null, unverified: 'collect', may: { create: true, rules: true } })),
    );
  return { tab, budget: tab() };
}

describe('the rules a new budget starts on', () => {
  it('makes a new budget on nYNAB’s rules, for every device', async () => {
    const store = new MemoryIO();
    const { budget } = device(store);
    const path = await budget.create({ ...HOME, rules: 'nynab' });
    expect(JSON.parse(store.files.get(`${path}/${RULES_FILE}`) ?? '')).toEqual({ rules: 'nynab' });
    await budget.open(path);
    expect(budget.view().rules).toBe('nynab');
    const other = device(store).budget;
    await other.open(path);
    expect(other.view().rules).toBe('nynab');
  });

  it('writes no rules file for a budget on YNAB4’s', async () => {
    const store = new MemoryIO();
    const { budget } = device(store);
    await budget.create({ ...HOME, rules: 'ynab4' });
    expect([...store.files.keys()].some((k) => k.endsWith(RULES_FILE))).toBe(false);
  });

  it('is YNAB4’s with no budget, and with only YNAB4 ones', async () => {
    const { budget } = device(new MemoryIO());
    expect(await budget.newBudgetRules()).toBe('ynab4');
    const old = await budget.create({ ...HOME, rules: 'ynab4' });
    expect(await budget.newBudgetRules()).toBe('ynab4');
    await budget.open(old);
    expect(await budget.newBudgetRules()).toBe('ynab4');
  });

  it('is nYNAB’s once a budget is on them, whichever is open, on a device that never opened it', async () => {
    const store = new MemoryIO();
    const { budget } = device(store);
    const old = await budget.create({ ...HOME, rules: 'ynab4' });
    await device(store).budget.create({ ...HOME, name: 'Fresh', rules: 'nynab' });
    expect(await budget.newBudgetRules()).toBe('nynab');
    await budget.open(old);
    expect(await budget.newBudgetRules()).toBe('nynab');
  });

  it('refuses rather than guess when a budget’s rules are from a later version', async () => {
    const store = new MemoryIO();
    const { budget } = device(store);
    const path = await budget.create({ ...HOME, rules: 'ynab4' });
    store.files.set(`${path}/${RULES_FILE}`, '{"rules":"later"}');
    await expect(budget.newBudgetRules()).rejects.toThrow(/later version/);
  });
});
