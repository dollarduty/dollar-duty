// The flight is written down before its diff is created. A sync cut off after the diff went up then still
// knows what it sent, so it never sends a transaction twice into the YNAB 4 budget. Characterization: this holds today.
import { describe, expect, it } from 'vitest';
import { createBudget } from '../support/one-budget';
import { BUDGET } from '../support/fixture';
import { add } from '../support/phone';
import { Origin } from '../support/origin';
import { sampleBudget } from '../support/sample-budget';

/** Whether the phone's record for the budget holds a flight, as the journal keeps it on this origin. */
const flightKept = (origin: Origin) => {
  const record = origin.data.get(`dollar-duty.phone:${BUDGET}`);
  return !!record && JSON.parse(record).log.flight != null;
};

describe('a diff is written only after its flight is kept', () => {
  it('has the flight on the phone at the moment each diff file is created', async () => {
    const io = sampleBudget();
    const origin = new Origin(io);
    const budget = createBudget(origin.tab());
    budget.open(BUDGET);
    await budget.sync();
    budget.change(add({ amount: -5 }));

    const kept: boolean[] = [];
    const create = io.create.bind(io);
    io.create = async (path, content) => {
      if (path.endsWith('.ydiff')) kept.push(flightKept(origin));
      return create(path, content);
    };
    await budget.sync();

    expect(kept.length).toBeGreaterThan(0);
    expect(kept.every(Boolean)).toBe(true);
  });
});
