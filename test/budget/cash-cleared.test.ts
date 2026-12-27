// On new YNAB's rules a transaction added to a cash account is cleared, as YNAB adds it; on YNAB 4's it stays as the
// form had it (session.ts cashCleared).
import { importSource } from '../../src/engine/import';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import { parseNynab } from '../../src/engine/import';
import { MemoryIO } from '../../src/engine/sync';
import type { Draft } from '../../src/engine/budget/model/values';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const plan = () => parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));

async function imported(rules: 'ynab4' | 'nynab') {
  const store = new MemoryIO();
  const io = new ValidatingIO(store, {
    shapes: null,
    unverified: 'collect',
    may: { create: true, rules: true, targets: true, loans: true },
  });
  const origin = new Origin(store);
  origin.now = new Date(2026, 10, 21, 12).getTime();
  const budget = createBudget(origin.tab(io));
  await budget.open(
    await budget.importBudget(importSource({ name: 'Example', budget: plan(), formats: FORMATS, rules })),
  );
  await budget.sync();
  return budget;
}

const spend = (accountId: string): Draft => ({
  accountId,
  transferAccountId: null,
  date: '2026-11-21',
  amount: -3,
  payee: { id: null, name: 'Bakery' },
  categoryId: null,
  memo: 'bread',
  cleared: false,
  flag: null,
});

describe('a transaction added to a cash account', () => {
  it('is cleared on nYNAB’s rules, and a bank account’s is not', async () => {
    const budget = await imported('nynab');
    const of = (name: string) => budget.view().accounts.find((a) => a.name === name)?.id ?? '';
    budget.change({ add: spend(of('Cash')) });
    budget.change({ add: spend(of('Checking')) });
    const bread = budget.view().unsent.filter((t) => t.memo === 'bread');
    expect(bread.map((t) => [t.accountId, t.cleared])).toEqual(
      expect.arrayContaining([
        [of('Cash'), true],
        [of('Checking'), false],
      ]),
    );
    expect(bread).toHaveLength(2);
  });

  it('stays as the form had it on YNAB4’s rules', async () => {
    const budget = await imported('ynab4');
    const cash = budget.view().accounts.find((a) => a.name === 'Cash')?.id ?? '';
    budget.change({ add: spend(cash) });
    expect(budget.view().unsent.find((t) => t.memo === 'bread')?.cleared).toBe(false);
  });
});
