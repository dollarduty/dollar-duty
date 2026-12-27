// A store that can say why it failed (signed out, conflict, no space, connection) is reported as that kind, so the person
// reads what failed instead of a browser's "Load failed". What the sync does is the same for every kind.
import { describe, expect, it } from 'vitest';
import { MemoryIO, StoreFailure } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { BUDGET } from '../support/fixture';
import { Origin } from '../support/origin';
import { GROCERIES, sampleBudget } from '../support/sample-budget';

const draft = () => ({
  accountId: 'CHK',
  transferAccountId: null,
  date: '2026-10-20',
  amount: -25,
  payee: { id: null, name: 'Corner Shop' },
  categoryId: GROCERIES,
  memo: 'milk',
  cleared: false,
  flag: null,
});

/** Fails the next device-file write with `failure`. */
class FailingIO extends MemoryIO {
  next: StoreFailure | null = null;
  override async write(path: string, content: string) {
    const f = this.next;
    if (f && path.includes('/devices/')) {
      this.next = null;
      throw f;
    }
    return super.write(path, content);
  }
}

describe('a sync the store refused', () => {
  for (const kind of ['signed-out', 'conflict', 'no-space', 'transport'] as const) {
    it(`is reported as ${kind}, and the change still waits`, async () => {
      const io = new FailingIO(sampleBudget().files);
      const budget = createBudget(new Origin(io).tab());
      budget.open(BUDGET);
      await budget.sync();
      budget.change({ add: draft() });
      io.next = new StoreFailure(kind, 'path/conflict/file/..');
      await budget.sync();
      expect(budget.view().status).toMatchObject({ kind: 'error', problem: { kind } });
      expect(budget.view().waiting).toBe(1);
    });
  }
});
