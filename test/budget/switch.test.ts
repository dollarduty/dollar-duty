// Switching budgets does not cancel another budget's scheduled sync. A change made in one budget less than a
// second before the person opens another is still sent by its own timer, not left until the next sync of everything.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBudget } from '../support/one-budget';
import { BUDGET } from '../support/fixture';
import { add } from '../support/phone';
import { Origin } from '../support/origin';
import { sampleBudget } from '../support/sample-budget';

const OTHER = '/YNAB/Other~11111111.ynab4';

/** The waiting steps the phone keeps for a budget, as the journal holds them on this origin. */
const stepsWaiting = (origin: Origin, path: string) =>
  JSON.parse(origin.data.get(`dollar-duty.phone:${path}`) ?? '{"log":{"steps":[]}}').log.steps.length;

describe('switching budgets', () => {
  afterEach(() => vi.useRealTimers());

  it('still sends a change made in the budget being left, when another is opened within a second of it', async () => {
    vi.useFakeTimers();
    const io = sampleBudget();
    for (const [k, v] of [...io.files]) io.files.set(k.replace(BUDGET, OTHER), v);
    const origin = new Origin(io);
    const budget = createBudget(origin.tab());
    budget.open(BUDGET);
    // Its first sync, which backs the budget up before its first full file.
    while (!budget.view().loaded) await vi.advanceTimersByTimeAsync(0);
    budget.change(add({ amount: -5 }));
    expect(stepsWaiting(origin, BUDGET)).toBe(1);

    budget.open(OTHER);
    await vi.advanceTimersByTimeAsync(2000);
    // The clock stays at two seconds: only work already started (a backup takes many steps) is let finish.
    // The backup's compression runs outside the test's clock, so the wait is in real time: a busy machine takes longer.
    const until = vi.getRealSystemTime() + 4000;
    while (stepsWaiting(origin, BUDGET) && vi.getRealSystemTime() < until) await vi.advanceTimersByTimeAsync(0);

    expect(stepsWaiting(origin, BUDGET)).toBe(0);
  });
});
