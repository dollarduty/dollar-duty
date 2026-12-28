// The payees split lines have of their own, through the budgets the screens use: brought over from new YNAB, kept in each
// device's own file and never in YNAB 4's, found by the search and counted by the reports, and still right after YNAB 4
// has changed the budget (engine/budget/view/line-payees.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { enteredLinePayees, linePayeesOf } from '../../src/engine/budget/view';
import { SPLIT } from '../../src/engine/core/schema';
import { importSource, nynabToBudget, parseNynab } from '../../src/engine/import';
import { type Entity, type Entries, MemoryIO } from '../../src/engine/sync';
import { ValidatingIO } from '../harness/validator';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const TODAY = '2026-12-22';

/** The DD Eval plan, the first line of its first split and of its scheduled split paid to Etsy. */
function plan() {
  const src = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/dd-eval-plan.json'), 'utf8'));
  const etsy = src.payees.find((p) => p.name === 'Etsy')?.id ?? '';
  src.subtransactions[0].payee_id = etsy;
  src.scheduled_subtransactions[0].payee_id = etsy;
  return { src, paid: src.subtransactions[0] };
}
async function imported() {
  const store = new MemoryIO();
  const io = new ValidatingIO(store, {
    shapes: null,
    unverified: 'collect',
    may: { create: true, rules: true, targets: true, loans: true, payees: true, flags: true, lines: true },
  });
  const origin = new Origin(store);
  origin.now = new Date(2026, 11, 22, 12).getTime();
  const budget = createBudget(origin.tab(io));
  const path = await budget.importBudget(importSource({ name: 'Eval', budget: plan().src, formats: FORMATS }));
  await budget.open(path);
  return { store, path, budget };
}

describe('the payees of split lines', () => {
  it('come across from nYNAB, a schedule’s too, in our own file alone', async () => {
    const { store, budget } = await imported();
    expect(Object.values(budget.view().linePayees).map((p) => p.name)).toEqual(['Etsy', 'Etsy']);
    expect(nynabToBudget(plan().src, FORMATS, TODAY).report.dropped.join()).not.toMatch(/split line/i);
    const etsy = Object.values(budget.view().linePayees)[0].id;
    for (const [name, text] of store.snapshot())
      if (/\.(yfull|ydiff)$/.test(name)) {
        const file = JSON.parse(String(text)) as { transactions?: Entity[] };
        for (const t of file.transactions ?? [])
          for (const l of (t.subTransactions as Entity[] | null) ?? []) expect(l.payeeId ?? null).not.toBe(etsy);
      }
  });

  it('are found by the search, counting those lines alone', async () => {
    const { budget } = await imported();
    const { paid } = plan();
    const id = paid.transaction_id.toUpperCase();
    for (const query of ['Payee: Etsy', 'Etsy'])
      expect(budget.opened().search('all', query).amounts[id]).toBeCloseTo(paid.amount / 1000);
    // The rest of the split goes by the transaction's payee, without that line.
    const whole = budget
      .opened()
      .search('all', '')
      .rows.find((r) => r.id === id);
    if (!whole) throw new Error('no split');
    expect(budget.opened().search('all', `Payee: ${whole.payee}`).amounts[id]).toBeCloseTo(
      whole.amount - paid.amount / 1000,
    );
  });

  it('are who the reports count the lines under', async () => {
    const { budget } = await imported();
    const { src, paid } = plan();
    const month = src.transactions.find((t) => t.id === paid.transaction_id)?.date.slice(0, 7) ?? '';
    const filter = { from: month, to: month, accounts: null, categories: null, payees: null };
    const items = budget.opened().reportItems('spending-by-payee', filter);
    const line = items.filter((i) => i.parentId === paid.transaction_id.toUpperCase() && i.key === 'Etsy');
    expect(line.map((i) => i.amount)).toEqual([-paid.amount / 1000]);
    const row = budget
      .opened()
      .report('spending-by-payee', filter)
      ?.rows.find((r) => r.key === 'Etsy');
    const all = items.filter((i) => i.key === 'Etsy').reduce((n, i) => n + i.amount, 0);
    expect(row?.total).toBeCloseTo(all);
  });
});

const entity = (entityId: string, entityType: string, rest: object = {}): Entity => ({
  entityId,
  entityType,
  isTombstone: false,
  ...rest,
});
const kept = (lines: Record<string, unknown>): Entries =>
  Object.fromEntries(Object.entries(lines).map(([id, value]) => [id, { value, stamp: '2026-01-01', by: 'A' }]));
const toEtsy = { payeeId: 'ETSY', name: 'Etsy' };
const line = (id: string, rest: object = {}) => entity(id, 'subTransaction', { categoryId: 'FOOD', ...rest });
const split = (id: string, ...lines: Entity[]) =>
  entity(id, 'transaction', { categoryId: SPLIT, subTransactions: lines });

describe('a line’s payee after YNAB 4 changed the budget', () => {
  const etsy = entity('ETSY', 'payee', { name: 'Etsy' });

  it('goes by the payee’s name now, and is found by its name when the payee is another', () => {
    const t = split('T', line('L'));
    const names = (p: Entity[]) => linePayeesOf([t, ...p], kept({ L: toEtsy }));
    expect(names([{ ...etsy, name: 'Etsy Shop' }])).toEqual({ L: { id: 'ETSY', name: 'Etsy Shop' } });
    expect(names([{ ...etsy, isTombstone: true }, entity('E2', 'payee', { name: 'ETSY' })])).toEqual({
      L: { id: 'E2', name: 'ETSY' },
    });
    expect(names([{ ...etsy, isTombstone: true }])).toEqual({});
  });

  it('is left alone on a line that is gone, moves money to an account, or is in a split no more', () => {
    const of = (t: Entity) => linePayeesOf([t, etsy], kept({ L: toEtsy }));
    expect(of(split('T', line('L', { targetAccountId: 'SAVINGS' })))).toEqual({});
    expect(of(split('T', line('L', { isTombstone: true })))).toEqual({});
    expect(of({ ...split('T', line('L')), categoryId: 'FOOD' })).toEqual({});
  });

  it('comes with an entered schedule, one that is over too, until the line has something of its own kept', () => {
    const schedule = entity('S', 'scheduledTransaction', {
      categoryId: SPLIT,
      isTombstone: true,
      subTransactions: [line('S1', { categoryId: 'RENT' }), line('S2')],
    });
    const id = 'S_2026-12-01_0';
    const entered = split(id, line(`${id}_0`, { categoryId: 'RENT' }), line(`${id}_1`));
    const all = [schedule, entered, etsy];
    expect(enteredLinePayees(all, kept({ S2: toEtsy }))).toEqual({ [`${id}_1`]: toEtsy });
    expect(linePayeesOf(all, kept({ S2: toEtsy }))).toEqual({ [`${id}_1`]: { id: 'ETSY', name: 'Etsy' } });
    // Taken away here, it stays away.
    expect(linePayeesOf(all, kept({ S2: toEtsy, [`${id}_1`]: null }))).toEqual({});
    // The schedule's lines changed places since: not another line's payee.
    expect(linePayeesOf(all, kept({ S1: toEtsy }))).toEqual({ [`${id}_0`]: { id: 'ETSY', name: 'Etsy' } });
    const moved = { ...schedule, subTransactions: [line('S2'), line('S1', { categoryId: 'RENT' })] };
    expect(linePayeesOf([moved, entered, etsy], kept({ S2: toEtsy }))).toEqual({});
  });
});
