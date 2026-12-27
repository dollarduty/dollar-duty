// A value that is not a number cannot be shown as a number: it is reported as irregular, not silently taken as 0.
import { expect, it } from 'vitest';
import { computeBudget } from '../../src/engine/core/math';
import type { Entity } from '../../src/engine/sync';

it('reports an amount that is not a number as irregular, rather than counting it as 0', () => {
  const entities = [
    { entityId: 'MB/2026-10', entityType: 'monthlyBudget', month: '2026-10-01' },
    {
      entityId: 'T1',
      entityType: 'transaction',
      accountId: 'CHK',
      date: '2026-10-02',
      amount: 'abc',
      categoryId: null,
    },
  ] as Entity[];
  const { irregular } = computeBudget(entities);
  expect(irregular).toEqual([expect.stringContaining('T1')]);
});
