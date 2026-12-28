// What a person calls each flag, through the budgets the screens use: brought over from new YNAB, kept in each device's own
// flags file and never in YNAB 4's, found by the search, and carried into a fresh start.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { flagNameChanges, flagNames, flagsCalled, flagWords } from '../../src/engine/core/flag-names';
import { chipWords } from '../../src/engine/budget/view';
import { importSource, nynabToBudget, parseNynab } from '../../src/engine/import';
import { MemoryIO } from '../../src/engine/sync';
import { ValidatingIO } from '../harness/validator';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };

/** The DD Eval plan, its blue flag called Tax, and Orange named on a scheduled transaction alone. */
function plan() {
  const src = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/dd-eval-plan.json'), 'utf8'));
  for (const t of src.transactions) if (t.flag_color === 'blue') t.flag_name = 'Tax';
  for (const t of src.transactions) if (t.flag_color === 'orange') t.flag_color = null;
  Object.assign(src.scheduled_transactions[0], { flag_color: 'orange', flag_name: ' Ask  Sam ' });
  return src;
}
function device(store: MemoryIO) {
  const io = new ValidatingIO(store, {
    shapes: null,
    unverified: 'collect',
    may: { create: true, rules: true, targets: true, loans: true, payees: true, flags: true },
  });
  const origin = new Origin(store);
  origin.now = new Date(2026, 11, 22, 12).getTime();
  return { origin, budget: createBudget(origin.tab(io)) };
}
async function imported() {
  const store = new MemoryIO();
  const first = device(store);
  const path = await first.budget.importBudget(importSource({ name: 'Eval', budget: plan(), formats: FORMATS }));
  await first.budget.open(path);
  return { store, path, ...first };
}

describe('the names of flags', () => {
  it('come across from nYNAB, a schedule’s too, and are not reported left out', async () => {
    const { budget } = await imported();
    expect(budget.view().flagNames).toEqual({ Blue: 'Tax', Orange: 'Ask Sam' });
    expect(nynabToBudget(plan(), FORMATS, '2026-12-22').report.dropped.join()).not.toMatch(/flag/i);
  });

  it('find their transactions by name and by colour, and are suggested by either', async () => {
    const { budget } = await imported();
    const found = (q: string) =>
      budget
        .opened()
        .search('all', q)
        .rows.map((r) => r.id);
    expect(found('Flag: Blue')).toHaveLength(plan().transactions.filter((t) => t.flag_color === 'blue').length);
    expect(found('flag: tax')).toEqual(found('Flag: Blue'));
    for (const typed of ['tax', 'blu', 'flag: t'])
      expect(budget.opened().searchSuggestions('all', typed)).toContainEqual({
        prefix: 'Flag: ',
        description: 'Tax',
        text: 'Flag: Blue',
      });
  });

  it('change for every device, writing only this device’s flags file', async () => {
    const { store, path, budget } = await imported();
    const other = device(store);
    await other.budget.open(path);
    await budget.sync();
    const before = store.snapshot();
    await budget.opened().setFlagNames({ Blue: '', Orange: 'Ask Sam', Red: 'Refund due' });
    const after = store.snapshot();
    const changed = [...after.keys()].filter((k) => after.get(k) !== before.get(k));
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatch(/\.ynab4\/dollar-duty\.flags\.[0-9A-F-]+\.json$/i);
    await other.budget.sync();
    expect(other.budget.view().flagNames).toEqual({ Orange: 'Ask Sam', Red: 'Refund due' });
  });

  it('are refused offline, changing nothing', async () => {
    const { store, budget, origin } = await imported();
    const before = store.snapshot();
    origin.online = false;
    await expect(budget.opened().setFlagNames({ Blue: 'Work' })).rejects.toThrow('connection');
    expect(store.snapshot()).toEqual(before);
    expect(budget.view().flagNames.Blue).toBe('Tax');
  });

  it('go with a fresh start', async () => {
    const { store, budget } = await imported();
    const start = budget.opened().freshStart();
    if (!start) throw new Error('no fresh start');
    const fresh = device(store).budget;
    await fresh.open(await fresh.importBudget(importSource(start)));
    expect(fresh.view().flagNames).toEqual({ Blue: 'Tax', Orange: 'Ask Sam' });
  });
});

describe('a flag’s words', () => {
  it('keep no blank name, nor one that is only the colour', () => {
    expect(flagNames({ Red: '  ', Blue: 'blue', Green: ' Bills  due ', Pink: 'x', Yellow: 4 })).toEqual({
      Green: 'Bills due',
    });
    expect(flagNameChanges({ Red: 'A', Blue: 'B' }, { Red: '', Blue: 'B', Green: 'C' })).toEqual({
      Red: null,
      Green: 'C',
    });
  });
  it('say the name with the colour, and the colour alone without one', () => {
    expect([flagWords('Red', { Red: 'Tax' }), flagWords('Red', {}), flagWords(null, {})]).toEqual([
      'Tax (Red flag)',
      'Red flag',
      'No flag',
    ]);
    expect(chipWords('Flag: Red', { Red: 'Tax' })).toEqual({ kind: null, value: 'Tax', flag: 'Red' });
  });
  it('mean every flag of a shared name, but a colour’s own word first', () => {
    const names = { Red: 'Tax', Green: 'tax', Purple: 'Blue' };
    expect(flagsCalled('TAX', names)).toEqual(['Red', 'Green']);
    expect(flagsCalled('blue', names)).toEqual(['Blue']);
  });
});
