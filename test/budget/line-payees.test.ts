// The payees split lines have of their own, through the budgets the screens use: brought over from new YNAB, kept in each
// device's own file and never in YNAB 4's, found by the search and counted by the reports, and still right after YNAB 4
// has changed the budget (engine/budget/view/line-payees.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { enteredLinePayees, linePayeesOf } from '../../src/engine/budget/view';
import type { Line } from '../../src/engine/budget/model';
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
async function imported(checked = true) {
  const store = new MemoryIO();
  const io = new ValidatingIO(store, {
    shapes: null,
    unverified: 'collect',
    may: { create: true, rules: true, targets: true, loans: true, payees: true, flags: true, lines: true },
  });
  const origin = new Origin(store);
  origin.now = new Date(2026, 11, 22, 12).getTime();
  const budget = createBudget(origin.tab(checked ? io : store));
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

describe('a line’s payee picked here', () => {
  const FOOD_AND_FUEL = (lines: Partial<Line>[]) =>
    lines.map((l, i): Line => ({ id: null, categoryId: null, amount: [-20, -5][i], memo: '', ...l }));
  /** The imported budget, and the split `add` put in it. */
  async function withSplit(payees: Line['payee'][], checked = false) {
    const at = await imported(checked);
    const open = at.budget.opened();
    const account = open.view().accounts.find((a) => a.onBudget)?.id ?? '';
    open.change({
      add: {
        accountId: account,
        transferAccountId: null,
        date: TODAY,
        amount: -25,
        payee: { id: null, name: 'Corner Shop' },
        categoryId: null,
        memo: 'two shops',
        cleared: false,
        flag: null,
        lines: FOOD_AND_FUEL(payees.map((payee) => ({ payee }))),
      },
    });
    const find = () => open.search('all', 'two shops').rows;
    const names = (row = find()[0]) => (row?.lines ?? []).map((l) => open.view().linePayees[l.id]?.name ?? null);
    const last = () => open.view().history[0].id;
    const sync = async () => {
      await at.budget.sync();
      expect(open.view().status).toMatchObject({ kind: 'ok', problem: null });
    };
    return { ...at, sync, open, find, names, last };
  }
  const file = (store: MemoryIO) => {
    const [name, text] = [...store.snapshot()].find(([n]) => n.includes('dollar-duty.lines.')) ?? [];
    if (!name) throw new Error('no file');
    return JSON.parse(String(text)).lines as Record<string, { value: { name: string } | null }>;
  };

  it('is kept with a new split, a new payee made for it, and written by the next sync', async () => {
    const { store, sync, open, find, names } = await withSplit([{ id: null, name: 'Bakery' }, null], true);
    expect(names()).toEqual(['Bakery', null]);
    expect(open.view().payees.map((p) => p.name)).toContain('Bakery');
    const id = find()[0].lines?.[0].id ?? '';
    expect(file(store)[id]).toBeUndefined();
    await sync();
    expect(names()).toEqual(['Bakery', null]);
    expect(file(store)[id].value?.name).toBe('Bakery');
  });

  it('changes alone, and is undone and redone, sent or not', async () => {
    const { store, sync, open, find, names, last } = await withSplit([null, null]);
    await sync();
    const [row] = find();
    const lines = (payee: Line['payee']) =>
      (row.lines ?? []).map(({ id, categoryId, amount, memo }, i) => ({
        id,
        categoryId,
        amount,
        memo,
        ...(i === 1 && { payee }),
      }));
    open.change({ edit: row.id, set: { lines: lines({ id: null, name: 'Bakery' }) } });
    expect(names()).toEqual([null, 'Bakery']);
    const act = last();
    open.undoOrRedo(act);
    expect(names()).toEqual([null, null]);
    open.undoOrRedo(act);
    await sync();
    expect(names()).toEqual([null, 'Bakery']);
    open.undoOrRedo(act);
    await sync();
    expect(names()).toEqual([null, null]);
    expect(file(store)[row.lines?.[1].id ?? ''].value).toBeNull();
    // Sent as it already is, it is no change.
    open.change({ edit: row.id, set: { lines: lines(null) } });
    expect(last()).toBe(act);
  });

  it('stays through an edit of something else, a delete undone, and goes with a copy', async () => {
    const { sync, open, find, names, last } = await withSplit([{ id: null, name: 'Bakery' }, null]);
    await sync();
    const [row] = find();
    open.change({
      edit: row.id,
      set: {
        lines: (row.lines ?? []).map((l) => ({ id: l.id, categoryId: l.categoryId, amount: l.amount, memo: 'x' })),
      },
    });
    expect(names()).toEqual(['Bakery', null]);
    await sync();
    open.change({ remove: row.id });
    await sync();
    expect(find()).toEqual([]);
    open.undoOrRedo(last());
    await sync();
    expect(names()).toEqual(['Bakery', null]);
    open.change({ duplicate: [find()[0].id], today: TODAY });
    expect(find().map((r) => names(r))).toEqual([
      ['Bakery', null],
      ['Bakery', null],
    ]);
  });

  it('follows a payee renamed, and one combined into another', async () => {
    const { sync, open, names } = await withSplit([{ id: null, name: 'Bakery' }, null]);
    await sync();
    const id = open.view().payees.find((p) => p.name === 'Bakery')?.id ?? '';
    open.change({ renamePayee: id, name: 'Old Bakery' });
    expect(names()).toEqual(['Old Bakery', null]);
    await sync();
    open.change({ renamePayee: id, name: 'Etsy' });
    expect(names()).toEqual(['Etsy', null]);
    await sync();
    expect(names()).toEqual(['Etsy', null]);
  });

  it('goes when the line moves money to an account, and comes back when that is undone', async () => {
    const { sync, open, find, names, last } = await withSplit([{ id: null, name: 'Bakery' }, null]);
    await sync();
    const [row] = find();
    const to = open.view().accounts.find((a) => a.onBudget && a.id !== row.accountId)?.id ?? '';
    const lines = (row.lines ?? []).map(({ id, categoryId, amount, memo }) => ({ id, categoryId, amount, memo }));
    open.change({ edit: row.id, set: { lines: [{ ...lines[0], transferAccountId: to }, lines[1]] } });
    expect(names()).toEqual([null, null]);
    open.change({ edit: row.id, set: { lines } });
    expect(names()).toEqual([null, null]);
    open.undoOrRedo(last());
    open.undoOrRedo(open.view().history[1].id);
    expect(names()).toEqual(['Bakery', null]);
  });

  it('on a schedule is what the next one entered takes, those entered before keeping theirs', async () => {
    const { sync, open, find, names } = await withSplit([{ id: null, name: 'Bakery' }, null]);
    await sync();
    open.change({ toSchedule: find()[0].id, today: TODAY, move: false });
    const schedule = () => open.view().scheduled.find((s) => s.memo === 'two shops');
    const named = () => (schedule()?.lines ?? []).map((l) => open.view().linePayees[l.id]?.name ?? null);
    expect(named()).toEqual(['Bakery', null]);
    await sync();
    open.change({ enterSchedule: schedule()?.id ?? '', today: TODAY });
    await sync();
    const entered = () => find().find((r) => r.id.startsWith(schedule()?.id ?? '-'));
    expect(names(entered())).toEqual(['Bakery', null]);
    const lines = (schedule()?.lines ?? []).map(({ id, categoryId, amount, memo }) => ({
      id,
      categoryId,
      amount,
      memo,
    }));
    open.change({
      editSchedule: schedule()?.id ?? '',
      set: { lines: [{ ...lines[0], payee: { id: null, name: 'Florist' } }, lines[1]] },
    });
    expect(named()).toEqual(['Florist', null]);
    expect(names(entered())).toEqual(['Bakery', null]);
    await sync();
    expect(names(entered())).toEqual(['Bakery', null]);
  });

  it('waits on the device while the files can’t be written', async () => {
    const { store, sync, names } = await withSplit([{ id: null, name: 'Bakery' }, null]);
    const write = store.write.bind(store);
    store.write = async (path, ...rest) => {
      if (path.includes('dollar-duty.lines.')) throw new Error('no connection');
      return write(path, ...rest);
    };
    await sync();
    expect(names()).toEqual(['Bakery', null]);
    store.write = write;
    await sync();
    expect(Object.values(file(store)).map((e) => e.value?.name)).toContain('Bakery');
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
