// The budget says when the phone holds work worth keeping: a budget open, or a change saved on the phone.
// The browser is asked to keep the storage through `durable`, so the budget, not the browser, decides what counts.
import { describe, expect, it } from 'vitest';
import { createBudget } from '../support/one-budget';
import { BUDGET } from '../support/fixture';
import { add } from '../support/phone';
import { Origin } from '../support/origin';
import { sampleBudget } from '../support/sample-budget';

describe('asking the browser to keep the phone\'s storage', () => {
  it('asks once a budget is open, since an open budget is work to keep', async () => {
    const origin = new Origin(sampleBudget());
    const budget = createBudget(origin.tab());
    budget.open(BUDGET);
    await budget.sync();
    expect(origin.asks).toBeGreaterThan(0);
  });

  it('asks again when a change is saved on the phone', async () => {
    const origin = new Origin(sampleBudget());
    const budget = createBudget(origin.tab());
    budget.open(BUDGET);
    await budget.sync();
    origin.asks = 0;
    budget.change(add({ amount: -5 }));
    expect(origin.asks).toBeGreaterThan(0);
  });

  it('asks nothing on a phone with no budget open and nothing waiting', () => {
    const origin = new Origin(sampleBudget());
    createBudget(origin.tab());
    expect(origin.asks).toBe(0);
  });
});
