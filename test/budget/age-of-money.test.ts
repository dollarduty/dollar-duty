// Age of Money (src/engine/budget/view/age-of-money.ts) against YNAB's own figure for each month of its example plan
// (test/fixtures/nynab/example-plan.json, the API's months[].age_of_money).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ageOfMoney, ageOfMoneyByMonth } from '../../src/engine/budget/view/age-of-money';
import type { Entity } from '../../src/engine/sync';
import { nynabToBudget, parseNynab } from '../../src/engine/import';

const source = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
const made = nynabToBudget(source, { currencyLocale: 'en_US', dateLocale: 'en_US' }, '2026-11-21', 'nynab');

describe('Age of Money', () => {
  it('is YNAB’s figure for every month it has one, at the month’s end', () => {
    const ynab = (source.months ?? [])
      .filter((m) => m.age_of_money != null)
      .map((m) => [m.month.slice(0, 7), m.age_of_money]);
    const end = (m: string) =>
      m === '2026-11'
        ? '2026-11-21'
        : new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
    expect(ynab.length).toBeGreaterThan(3);
    expect(ynab.map(([m]) => [m, ageOfMoney(made.entities.values(), end(String(m)))])).toEqual(ynab);
  });

  it('gives every month’s figure in one walk, the same as one at a time', () => {
    const months = ['2026-08', '2026-09', '2026-10', '2026-12', '2027-01'];
    const each = months.map((m) =>
      ageOfMoney(
        made.entities.values(),
        new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10),
      ),
    );
    expect([...ageOfMoneyByMonth(made.entities.values(), months).values()]).toEqual(each);
    expect(each.slice(1, 3)).toEqual([18, 38]);
  });

  it('is nothing before anything is spent, and ages money that waited', () => {
    const e = (x: Partial<Entity>) => ({ isTombstone: false, ...x }) as Entity;
    const budget = [
      e({ entityType: 'account', entityId: 'A', accountType: 'Checking', onBudget: true }),
      e({ entityType: 'account', entityId: 'C', accountType: 'CreditCard', onBudget: true }),
      e({ entityType: 'transaction', entityId: 'T1', accountId: 'A', date: '2026-01-01', amount: 100 }),
      e({ entityType: 'transaction', entityId: 'T2', accountId: 'C', date: '2026-01-05', amount: -40 }),
    ];
    expect(ageOfMoney(budget, '2026-01-31')).toBeNull();
    // Paying the card is the outflow: 40 that came in on the 1st, out on the 11th.
    budget.push(
      e({
        entityType: 'transaction',
        entityId: 'T3',
        accountId: 'A',
        date: '2026-01-11',
        amount: -40,
        targetAccountId: 'C',
      }),
    );
    expect(ageOfMoney(budget, '2026-01-31')).toBe(10);
  });
});
