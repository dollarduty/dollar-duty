// The rules a new budget is made on: the open budget's, else new YNAB's.
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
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

  it('is the open budget’s, asked of nobody, and nYNAB’s with none open', async () => {
    const store = new MemoryIO();
    const { budget } = device(store);
    expect(await budget.newBudgetRules()).toBe('nynab');
    const old = await budget.create({ ...HOME, rules: 'ynab4' });
    const fresh = await device(store).budget.create({ ...HOME, name: 'Fresh', rules: 'nynab' });
    await budget.open(old);
    expect(await budget.newBudgetRules()).toBe('ynab4');
    await budget.open(fresh);
    expect(await budget.newBudgetRules()).toBe('nynab');
    // On a device that has not synced it yet, it is still the budget's own.
    const other = device(store).budget;
    const opening = other.open(fresh);
    expect(await other.newBudgetRules()).toBe('nynab');
    await opening;
  });
});
