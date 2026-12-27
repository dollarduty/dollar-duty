// A budget on new YNAB's rules through the budgets the screens use: one file in the budget's folder (dollar-duty.json),
// written as the budget is made and before it can be opened, says so for every device; and every file written passes the
// protocol validator.
import { importSource } from '../../src/engine/import';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ValidatingIO } from '../../harness/validator';
import { parseNynab } from '../../src/engine/import';
import { MemoryIO, RULES_FILE } from '../../src/engine/sync';
import { DEFERRED_INCOME } from '../../src/engine/core/schema';
import type { Rules } from '../../src/engine/budget/model';
import { summaryLines } from '../../src/engine/budget/plan';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const plan = () => parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));

function phone(store: MemoryIO) {
  const io = new ValidatingIO(store, {
    shapes: null,
    unverified: 'collect',
    may: { create: true, rules: true, targets: true, loans: true },
  });
  const origin = new Origin(store);
  // The day the example plan was fetched: the preview compares the phone's own month.
  origin.now = new Date(2026, 10, 21, 12).getTime();
  return { io, origin, budget: createBudget(origin.tab(io)) };
}

/** A budget imported on `rules`, open on one phone. */
async function imported(rules: Rules = 'ynab4') {
  const store = new MemoryIO();
  const first = phone(store);
  const path = await first.budget.importBudget(
    importSource({ name: 'Example', budget: plan(), formats: FORMATS, rules }),
  );
  await first.budget.open(path);
  return { store, path, ...first };
}

const november = (b: ReturnType<typeof createBudget>) => b.view().months.find((m) => m.month === '2026-11');

describe('a budget on nYNAB’s rules', () => {
  it('imports from nYNAB keeping its numbers, the folder saying so for every device', async () => {
    const store = new MemoryIO();
    const { io, budget } = phone(store);
    const path = await budget.importBudget(
      importSource({ name: 'Example', budget: plan(), formats: FORMATS, rules: 'nynab' }),
    );
    // Then its targets and its loans' details, in the importing device's own files (targets-session.test.ts, loans.test.ts).
    expect(
      io.writes.map((w) =>
        w.path
          .split('/')
          .at(-1)
          ?.replace(/^dollar-duty\.(targets|loans)\..*\.json$/, '$1'),
      ),
    ).toEqual(['A.ydevice', 'Budget.yfull', 'readme.txt', RULES_FILE, 'Budget.ymeta', 'targets', 'loans']);
    expect(JSON.parse(store.files.get(`${path}/${RULES_FILE}`) ?? '')).toEqual({ rules: 'nynab' });
    await budget.open(path);
    expect(budget.view().rules).toBe('nynab');
    // YNAB's screen in November: Ready to Assign once later months' 750.00 is taken (December 650.00, January 100.00).
    expect(november(budget)?.availableToBudget).toBe(18192.84);
    // A second phone, never told, takes the rules from the folder.
    const other = phone(store);
    await other.budget.open(path);
    expect(other.budget.view().rules).toBe('nynab');
    expect(november(other.budget)?.availableToBudget).toBe(18192.84);
  });

  it('is not made at all when its rules can’t be written, so none opens on the wrong ones', async () => {
    const store = new MemoryIO();
    const { budget } = phone(store);
    const create = store.create.bind(store);
    store.create = async (path, text) => {
      if (path.endsWith(RULES_FILE)) throw new Error('the connection dropped');
      return create(path, text);
    };
    await expect(
      budget.importBudget(importSource({ name: 'Example', budget: plan(), formats: FORMATS, rules: 'nynab' })),
    ).rejects.toThrow('the connection dropped');
    expect([...store.files.keys()].some((k) => k.endsWith('Budget.ymeta'))).toBe(false);
  });

  it('keeps its numbers and says so when the folder names rules this version doesn’t know', async () => {
    const { store, path, budget } = await imported('nynab');
    store.files.set(`${path}/${RULES_FILE}`, JSON.stringify({ rules: 'something-later' }));
    await budget.sync();
    expect(budget.view().rules).toBe('nynab');
    expect(budget.view().status).toMatchObject({
      kind: 'error',
      problem: { kind: 'failed', reason: expect.stringContaining('something-later') },
    });
  });

  it('gives the screens nYNAB’s choices: no Income for next month, no arrow, a later-months line, card overspending marked', async () => {
    const onYnab4 = (await imported()).budget;
    expect(onYnab4.view().categories.map((c) => c.id)).toContain(DEFERRED_INCOME);
    expect(november(onYnab4)?.assignedLater).toBeUndefined();
    const { budget } = await imported('nynab');
    const view = () => budget.view();
    expect(view().categories.map((c) => c.id)).not.toContain(DEFERRED_INCOME);
    const nov = november(budget);
    if (!nov) throw new Error('no November');
    // Later months' 750.00 (December 650.00, January 100.00), which YNAB's screen takes from November.
    expect(nov.assignedLater).toBe(750);
    const lines = summaryLines(nov, view().currency);
    expect(lines.at(-1)).toEqual({ label: 'Assigned in Future Months', amount: -750, takes: true });
    // The lines add up to Available to Budget, as on YNAB 4's rules.
    expect(lines.reduce((n, l) => n + l.amount, 0)).toBeCloseTo(nov.availableToBudget, 2);
    const marks = view().months.flatMap((m) => Object.values(m.categories).map((c) => c[3]));
    expect(marks).not.toContain('carry');
    expect(marks).toContain('credit');
  });
});
