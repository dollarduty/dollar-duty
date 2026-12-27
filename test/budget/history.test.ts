// Undo and redo as new edits, and the guard that keeps them from overwriting desktop (docs/undo-redo-spec.md).
//
// A phone with a small budget open, driven through the budget's public door. It stays offline between uploads,
// so changes wait as on a phone with no signal; `flush` is a sync. A desktop edit is a diff desktop writes after
// taking in everything in the folder, with a value the phone never uses (7000+), so any overwrite of it shows.
// What the budget holds is what YNAB 4 desktop loads from the folder.
import { runs } from '../support/runs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { BudgetData, Draft, HistoryRow } from '../../src/engine/budget/model';
import type { Change } from '../../src/engine/budget/changes';
import { readBudget } from '../../src/engine/budget/view/view';
import type { Budget } from '../support/one-budget';
import { createBudget } from '../support/one-budget';
import { type Entity, type MemoryIO, openFolder } from '../../src/engine/sync';
import { BUDGET, DESKTOP } from '../support/fixture';
import { desktopBudget, desktopEdits } from '../support/phone';
import { Origin, ORIGIN_MONTH } from '../support/origin';
import { listen, receiptOf } from '../support/receipts';

const MONTH = '2026-10';
const C1 = 'C1';
const C2 = 'C2';

const INITIAL: Record<string, unknown>[] = [
  { entityType: 'account', entityId: 'CHK', accountName: 'Checking', onBudget: true },
  { entityType: 'account', entityId: 'SAV', accountName: 'Savings', onBudget: true },
  { entityType: 'payee', entityId: 'P1', name: 'Shop' },
  { entityType: 'payee', entityId: 'P2', name: 'Cafe' },
  { entityType: 'payee', entityId: 'Payee/Transfer:SAV', name: 'Transfer : Savings', targetAccountId: 'SAV' },
  { entityType: 'payee', entityId: 'Payee/Transfer:CHK', name: 'Transfer : Checking', targetAccountId: 'CHK' },
  {
    entityType: 'transaction',
    entityId: 'T1',
    accountId: 'CHK',
    date: '2026-10-01',
    amount: -10,
    payeeId: 'P1',
    categoryId: C1,
    memo: 'a',
    cleared: 'Uncleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'T2',
    accountId: 'CHK',
    date: '2026-10-02',
    amount: -20,
    payeeId: 'P2',
    categoryId: C2,
    memo: null,
    cleared: 'Cleared',
    accepted: true,
  },
  {
    entityType: 'transaction',
    entityId: 'TR',
    accountId: 'CHK',
    date: '2026-10-03',
    amount: -50,
    payeeId: 'Payee/Transfer:SAV',
    categoryId: null,
    memo: 'save',
    cleared: 'Uncleared',
    accepted: true,
    targetAccountId: 'SAV',
    transferTransactionId: 'TR_T_0',
  },
  {
    entityType: 'transaction',
    entityId: 'TR_T_0',
    accountId: 'SAV',
    date: '2026-10-03',
    amount: 50,
    payeeId: 'Payee/Transfer:CHK',
    categoryId: null,
    memo: 'save',
    cleared: 'Uncleared',
    accepted: true,
    targetAccountId: 'CHK',
    transferTransactionId: 'TR',
  },
  { entityType: 'monthlyBudget', entityId: `MB/${MONTH}`, month: `${MONTH}-01`, note: null },
  {
    entityType: 'monthlyCategoryBudget',
    entityId: `MCB/${MONTH}/${C1}`,
    categoryId: C1,
    parentMonthlyBudgetId: `MB/${MONTH}`,
    budgeted: 100,
    note: null,
  },
  {
    entityType: 'monthlyCategoryBudget',
    entityId: `MCB/${MONTH}/${C2}`,
    categoryId: C2,
    parentMonthlyBudgetId: `MB/${MONTH}`,
    budgeted: 200,
    note: null,
  },
];

/** The budget as a user would compare it: no ids, since a transaction created again has a new one. */
function observe(entities: ReadonlyMap<string, Entity>) {
  const name = (id: unknown) => String(entities.get(String(id))?.name ?? '');
  const txs: string[] = [];
  const budgets: Record<string, unknown> = {};
  for (const e of entities.values()) {
    if (e.isTombstone) continue;
    if (e.entityType === 'transaction') {
      const partner = e.transferTransactionId ? entities.get(String(e.transferTransactionId)) : undefined;
      const linked = e.transferTransactionId
        ? Boolean(partner && !partner.isTombstone && partner.transferTransactionId === e.entityId)
        : true;
      txs.push(
        [
          e.accountId,
          e.date,
          e.amount,
          name(e.payeeId),
          e.categoryId ?? '',
          e.memo ?? '',
          e.cleared !== 'Uncleared',
          e.targetAccountId ?? '',
          linked,
        ].join('|'),
      );
    }
    if (e.entityType === 'monthlyCategoryBudget') budgets[e.entityId] = [e.budgeted, e.note ?? null];
    if (e.entityType === 'monthlyBudget') budgets[e.entityId] = e.note ?? null;
  }
  return { txs: txs.sort(), budgets };
}

/** What the screens show, as a user compares it: every transaction's values, every budgeted amount and note. */
function onScreen(v: BudgetData) {
  const txs = v.accounts
    .flatMap((a) =>
      a.transactions.map((t) =>
        [
          t.accountId,
          t.date,
          t.amount,
          t.payee,
          t.categoryId ?? '',
          t.memo ?? '',
          t.cleared,
          t.transferAccountId ?? '',
        ].join('|'),
      ),
    )
    .sort();
  const months = v.months.map((m) => [m.month, m.categories, m.note, m.notes]);
  return { txs, months };
}

/** What YNAB 4 desktop loads from the folder. */
const holds = async (io: MemoryIO) => (await openFolder(io, BUDGET, { as: 'desktop' })).entities;
const phoneDiffs = (io: MemoryIO) =>
  [...io.files.keys()].filter((k) => k.endsWith('.ydiff') && !k.startsWith(DESKTOP)).length;

class Phone {
  readonly io = desktopBudget(INITIAL);
  readonly origin = new Origin(this.io);
  readonly budget: Budget = createBudget(this.origin.tab());
  /** How many waiting undos and redos the uploads refused, to keep from overwriting desktop. */
  refusals = 0;
  /** Every receipt this phone's budget makes, in order. */
  readonly receipts = listen(this.budget);
  private desktopWrites = 0;

  async open() {
    this.budget.receipts((r) => {
      if (r.kind === 'desktop-changed' && r.verb === 'undo') this.refusals += r.count;
    });
    this.budget.open(BUDGET);
    await this.budget.sync();
    this.origin.online = false;
    return this;
  }

  /** What the screens show now. */
  shown() {
    return this.budget.view();
  }

  /** One upload, then offline again. */
  async flush() {
    this.origin.online = true;
    await this.budget.sync();
    this.origin.online = false;
  }

  /** Desktop takes in everything in the folder, then changes this entity. */
  desktop(entityId: string, patch: Record<string, unknown>) {
    this.desktopWrites++;
    return desktopEdits(this.io, entityId, patch);
  }
  desktopValue() {
    return 7000 + ++this.desktopWrites;
  }

  change(c: Change) {
    const before = this.receipts.all.length;
    this.budget.change(c);
    const r = this.receipts.all.slice(before).at(-1);
    return { entry: r && 'entry' in r ? r.entry : '' };
  }
  setBudget(c: string, amount: number) {
    return this.change({ budget: amount, month: MONTH, categoryId: c });
  }
  move(from: string, to: string, amount: number) {
    return this.change({ move: amount, month: MONTH, from, to });
  }
  setNote(c: string | null, text: string | null) {
    return this.change({ note: text ?? '', month: MONTH, categoryId: c });
  }
  edit(id: string, set: Partial<Draft>) {
    return this.change({ edit: id, set });
  }
  delete(id: string) {
    return this.change({ remove: id });
  }
  add(d: Partial<Draft>) {
    return this.change({
      add: {
        accountId: 'CHK',
        transferAccountId: null,
        date: '2026-10-05',
        amount: -1,
        payee: null,
        categoryId: null,
        memo: '',
        cleared: false,
        flag: null,
        ...d,
      },
    });
  }

  get history(): HistoryRow[] {
    return this.budget.view().history;
  }
  /** Things waiting to upload. */
  get waiting() {
    return this.budget.view().waiting;
  }
  /** The history entries an upload refused to undo or redo over desktop. */
  get refused() {
    return this.history.filter((h) => h.blocked === 'Changed on desktop');
  }
  /** Undo or redo one entry, then (unless told not to) upload. Whether the phone refused it at once. */
  async toggle(entry: string, upload = true) {
    const before = this.receipts.all.length;
    this.budget.undoOrRedo(entry);
    const r = this.receipts.all.slice(before).at(-1);
    expect(r).toBeDefined();
    if (upload) await this.flush();
    return { refused: r?.kind === 'refused' ? r.verb : undefined };
  }
  nextUndo() {
    return this.history.find((a) => !a.undone && !a.blocked);
  }
  /** The entry undone last: undos go newest first, so it is the oldest one undone. */
  nextRedo() {
    return [...this.history].reverse().find((a) => a.undone && !a.blocked);
  }
  undo(upload = true) {
    const a = this.nextUndo();
    expect(a).toBeDefined();
    return this.toggle(a!.id, upload);
  }
  redo(upload = true) {
    const a = this.nextRedo();
    expect(a).toBeDefined();
    return this.toggle(a!.id, upload);
  }
  entry(i = 0) {
    return this.history[i];
  }
}

// The memory IO resolves everything as microtasks, so a property run never lets the worker's event loop turn;
// vitest's reply to the worker's progress report then waits past its 60s RPC timeout. One macrotask per phone lets it through.
const phone = async () => {
  await new Promise((resolve) => setImmediate(resolve));
  return new Phone().open();
};
const budgeted = async (p: Phone, c: string) => (await holds(p.io)).get(`MCB/${MONTH}/${c}`)?.budgeted;
const entity = async (p: Phone, id: string) => (await holds(p.io)).get(id);

describe('budget amounts', () => {
  it('undo and redo write ordinary edits that match what desktop would show', async () => {
    const p = await phone();
    p.setBudget(C1, 150);
    await p.flush();
    expect(await budgeted(p, C1)).toBe(150);
    await p.undo();
    expect(await budgeted(p, C1)).toBe(100);
    await p.redo();
    expect(await budgeted(p, C1)).toBe(150);
    expect(p.refusals).toBe(0);
  });

  it('an undo of a change not yet uploaded writes nothing new and reports no conflict', async () => {
    const p = await phone();
    p.setBudget(C1, 150);
    p.setBudget(C1, 200);
    await p.undo(false); // back to 150, still waiting
    await p.flush();
    expect(await budgeted(p, C1)).toBe(150);
    await p.undo();
    expect(await budgeted(p, C1)).toBe(100);
    expect(p.refusals).toBe(0);
  });

  it('an undo straight after the change cancels it: nothing waits, nothing is written', async () => {
    const p = await phone();
    const before = (await entity(p, `MCB/${MONTH}/${C1}`))?.entityVersion;
    p.setBudget(C1, 150);
    await p.undo(false);
    expect(p.waiting).toBe(0);
    await p.flush();
    expect(phoneDiffs(p.io)).toBe(0);
    expect((await entity(p, `MCB/${MONTH}/${C1}`))?.entityVersion).toBe(before);
  });

  it("refuses to overwrite what desktop set after the phone's change", async () => {
    const p = await phone();
    p.setBudget(C1, 150);
    await p.flush();
    await p.desktop(`MCB/${MONTH}/${C1}`, { budgeted: 7001 });
    await p.undo();
    expect(await budgeted(p, C1)).toBe(7001);
    expect(p.refusals).toBe(1);
    expect(p.refused.map((a) => a.label)).toEqual(['a category: $100.00 to $150.00']);
    // The history is put right: still in effect, marked, and not offered again.
    expect(p.entry().undone).toBe(false);
    expect(p.entry().blocked).toBe('Changed on desktop');
    expect(p.nextUndo()).toBeUndefined();
  });

  it('stamps an offline undo as newer than a later desktop edit, so the guard is what protects it', async () => {
    // Phone: 100 -> 150 uploaded. Offline, the user undoes it. Meanwhile desktop sets 7002. Syncing
    // must not turn desktop's value back into 100.
    const p = await phone();
    p.setBudget(C1, 150);
    await p.flush();
    await p.undo(false);
    await p.desktop(`MCB/${MONTH}/${C1}`, { budgeted: 7002 });
    await p.flush();
    expect(await budgeted(p, C1)).toBe(7002);
  });

  it('a change never uploaded and undone, with desktop changing the amount meanwhile, leaves desktop alone', async () => {
    const p = await phone();
    p.setBudget(C1, 150);
    await p.undo(false);
    await p.desktop(`MCB/${MONTH}/${C1}`, { budgeted: 7003 });
    await p.flush();
    expect(await budgeted(p, C1)).toBe(7003);
  });

  it('moving money is all or nothing', async () => {
    const p = await phone();
    p.move(C1, C2, 30);
    await p.flush();
    expect([await budgeted(p, C1), await budgeted(p, C2)]).toEqual([70, 230]);
    await p.desktop(`MCB/${MONTH}/${C2}`, { budgeted: 7004 });
    await p.undo();
    expect([await budgeted(p, C1), await budgeted(p, C2)]).toEqual([70, 7004]);
    expect(p.entry().blocked).toBeDefined();
  });

  it('undoing a move out of order never overwrites a later change; the phone refuses at once', async () => {
    const p = await phone();
    p.move(C1, C2, 30);
    p.setBudget(C2, 500);
    await p.flush();
    const r = await p.toggle(p.history[1].id);
    expect(r.refused).toBeDefined();
    expect(await budgeted(p, C2)).toBe(500);
    expect(p.waiting).toBe(0);
  });

  it('two later changes that land back on the same amount do not let an earlier undo be cancelled', async () => {
    const p = await phone();
    p.setBudget(C1, 150);
    p.setBudget(C1, 200);
    p.setBudget(C1, 150);
    await p.toggle(p.history[2].id, false); // undo the first change: 150 back to 100
    await p.flush();
    expect(await budgeted(p, C1)).toBe(100);
  });
});

describe('notes', () => {
  it('undo restores the old note, and refuses over desktop edits', async () => {
    const p = await phone();
    const note = async () => (await entity(p, `MCB/${MONTH}/${C1}`))?.note;
    p.setNote(C1, 'first');
    await p.flush();
    p.setNote(C1, 'second');
    await p.flush();
    await p.undo();
    expect(await note()).toBe('first');
    await p.redo();
    expect(await note()).toBe('second');
    await p.desktop(`MCB/${MONTH}/${C1}`, { note: 'from desktop' });
    await p.undo();
    expect(await note()).toBe('from desktop');
    expect(p.refusals).toBe(1);
  });

  it('works for the month note', async () => {
    const p = await phone();
    p.setNote(null, 'month');
    await p.flush();
    await p.undo();
    expect((await entity(p, `MB/${MONTH}`))?.note).toBeNull();
  });
});

describe('transaction edits', () => {
  it('undo and redo move amount, memo, category, cleared and payee', async () => {
    const p = await phone();
    p.edit('T1', { amount: -12.5, memo: 'b', categoryId: C2, cleared: true, payee: { id: null, name: 'Bakery' } });
    await p.flush();
    let all = await holds(p.io);
    let T1 = all.get('T1')!;
    expect([T1.amount, T1.memo, T1.categoryId, T1.cleared]).toEqual([-12.5, 'b', C2, 'Cleared']);
    expect(all.get(String(T1.payeeId))?.name).toBe('Bakery');
    await p.undo();
    T1 = (await entity(p, 'T1'))!;
    expect([T1.amount, T1.memo, T1.categoryId, T1.cleared, T1.payeeId]).toEqual([-10, 'a', C1, 'Uncleared', 'P1']);
    await p.redo();
    all = await holds(p.io);
    expect(all.get('T1')!.amount).toBe(-12.5);
    expect(p.refusals).toBe(0);
  });

  it('keeps a field desktop changed, and still undoes the others', async () => {
    const p = await phone();
    p.edit('T1', { amount: -12.5, memo: 'b' });
    await p.flush();
    await p.desktop('T1', { memo: 'desktop memo' });
    await p.undo();
    expect((await entity(p, 'T1'))?.amount).toBe(-10);
    expect((await entity(p, 'T1'))?.memo).toBe('desktop memo');
    expect(p.refusals).toBe(1);
  });

  it('desktop clearing the transaction is not a conflict', async () => {
    const p = await phone();
    p.edit('T1', { amount: -12.5 });
    await p.flush();
    await p.desktop('T1', { cleared: 'Cleared' });
    await p.undo();
    expect((await entity(p, 'T1'))?.amount).toBe(-10);
    expect(p.refusals).toBe(0);
  });

  it('a transaction deleted on desktop makes the undo a conflict, not a crash', async () => {
    const p = await phone();
    p.edit('T1', { amount: -12.5 });
    await p.flush();
    await p.desktop('T1', { isTombstone: true });
    await p.undo();
    expect(p.refusals).toBe(1);
    expect((await entity(p, 'T1'))?.isTombstone).toBe(true);
  });

  it('a plain edit after an undo is applied whatever the undo found', async () => {
    const p = await phone();
    p.edit('T1', { amount: -12.5 });
    await p.flush();
    await p.undo(false);
    p.edit('T1', { amount: -99 });
    await p.flush();
    expect((await entity(p, 'T1'))?.amount).toBe(-99);
  });
});

describe('adding and deleting', () => {
  const grocery: Partial<Draft> = {
    accountId: 'CHK',
    date: '2026-10-05',
    amount: -42,
    payee: { id: null, name: 'Market' },
    categoryId: C1,
    memo: 'm',
    cleared: false,
  };
  const addedId = (p: Phone) => p.shown().unsent[0].id;

  it('undoing an add that was never uploaded just forgets it, payee and all', async () => {
    const p = await phone();
    const start = observe(await holds(p.io));
    p.add(grocery);
    await p.undo(false);
    expect(p.waiting).toBe(0);
    await p.flush();
    const after = await holds(p.io);
    expect(observe(after)).toEqual(start);
    expect([...after.values()].some((e) => e.name === 'Market')).toBe(false);
  });

  it('undoing an uploaded add deletes it; redo creates it again under a new id', async () => {
    const p = await phone();
    p.add(grocery);
    const id = addedId(p);
    await p.flush();
    expect((await entity(p, id))?.amount).toBe(-42);
    await p.undo();
    expect((await entity(p, id))?.isTombstone).toBe(true);
    await p.redo();
    const all = await holds(p.io);
    const live = [...all.values()].filter((e) => e.entityType === 'transaction' && !e.isTombstone && e.amount === -42);
    expect(live).toHaveLength(1);
    expect(live[0].entityId).not.toBe(id);
    expect(all.get(id)?.isTombstone).toBe(true); // never revived
  });

  it('refuses to delete an added transaction desktop has since changed', async () => {
    const p = await phone();
    p.add(grocery);
    const id = addedId(p);
    await p.flush();
    await p.desktop(id, { amount: -7005 });
    await p.undo();
    expect((await entity(p, id))?.isTombstone).toBeFalsy();
    expect(p.refusals).toBe(1);
  });

  it('undoing a delete creates the transaction again', async () => {
    const p = await phone();
    const before = observe(await holds(p.io));
    p.delete('T2');
    await p.flush();
    expect(observe(await holds(p.io))).not.toEqual(before);
    await p.undo();
    expect(observe(await holds(p.io))).toEqual(before);
    await p.redo();
    expect(observe(await holds(p.io))).not.toEqual(before);
  });

  it('undoing the delete of a transfer brings back both sides, linked the way desktop links them', async () => {
    const p = await phone();
    const before = observe(await holds(p.io));
    p.delete('TR');
    await p.flush();
    expect((await entity(p, 'TR_T_0'))?.isTombstone).toBe(true);
    await p.undo();
    const all = await holds(p.io);
    expect(observe(all)).toEqual(before);
    const back = [...all.values()].find(
      (e) => e.entityType === 'transaction' && !e.isTombstone && e.targetAccountId === 'SAV',
    )!;
    expect(back.transferTransactionId).toBe(`${back.entityId}_T_0`);
  });

  it('undoing a delete that was never uploaded cancels it', async () => {
    const p = await phone();
    p.delete('T2');
    await p.undo(false);
    expect(p.waiting).toBe(0);
  });

  it('earlier entries follow a transaction that was created again', async () => {
    const p = await phone();
    p.edit('T2', { amount: -21 });
    await p.flush();
    p.delete('T2');
    await p.flush();
    await p.undo(); // creates it again under a new id
    await p.undo(); // the edit, on that new transaction
    expect(p.refusals).toBe(0);
    expect(observe(await holds(p.io)).txs.some((t) => t.includes('|-20|'))).toBe(true);
  });

  it('deleting a waiting transaction undoes its add, and its new payee goes with it', async () => {
    const p = await phone();
    p.add(grocery);
    p.delete(addedId(p));
    expect(p.waiting).toBe(0);
  });
});

describe('history', () => {
  it('keeps the last 50, and any older act a waiting step needs', async () => {
    const p = await phone();
    // An add into an account desktop then deletes: it can't be written, so it waits.
    p.add({ accountId: 'SAV', amount: -3 });
    await p.desktop('SAV', { isTombstone: true });
    for (let i = 0; i < 60; i++) {
      p.setNote(null, `n${i}`);
      await p.flush();
    }
    expect(p.history).toHaveLength(51);
    expect(p.history[50].label).toBe('Added transaction −$3.00');
    expect(p.waiting).toBe(1);
  });

  it('ids of acts are never reused, so an old one finds nothing', async () => {
    const p = await phone();
    const first = p.setBudget(C1, 1).entry;
    expect(p.setBudget(C1, 2).entry).not.toBe(first);
    expect(receiptOf(p.budget, () => p.budget.undoOrRedo('no such act'))).toBeUndefined();
  });
});

// ---- Properties ----

type Cmd =
  | { t: 'budget'; c: 0 | 1; v: number }
  | { t: 'move'; v: number }
  | { t: 'note'; c: 0 | 1 | 2; v: number }
  | { t: 'edit'; w: number; field: number; v: number }
  | { t: 'add'; v: number; transfer: boolean }
  | { t: 'delete'; w: number }
  | { t: 'flush' };

const cmdArb: fc.Arbitrary<Cmd> = fc.oneof(
  fc.record({
    t: fc.constant('budget' as const),
    c: fc.constantFrom(0 as const, 1 as const),
    v: fc.integer({ min: 0, max: 900 }),
  }),
  fc.record({ t: fc.constant('move' as const), v: fc.integer({ min: 1, max: 90 }) }),
  fc.record({
    t: fc.constant('note' as const),
    c: fc.constantFrom(0 as const, 1 as const, 2 as const),
    v: fc.integer({ min: 0, max: 50 }),
  }),
  fc.record({ t: fc.constant('edit' as const), w: fc.nat(20), field: fc.nat(4), v: fc.integer({ min: 1, max: 900 }) }),
  fc.record({ t: fc.constant('add' as const), v: fc.integer({ min: 1, max: 900 }), transfer: fc.boolean() }),
  fc.record({ t: fc.constant('delete' as const), w: fc.nat(20) }),
  fc.record({ t: fc.constant('flush' as const) }),
);

/** Runs one command the way the screens would: edit or delete what the screens show as synced. */
async function run(p: Phone, cmd: Cmd) {
  const cats = [C1, C2];
  switch (cmd.t) {
    case 'budget':
      p.setBudget(cats[cmd.c], cmd.v);
      return;
    case 'move':
      p.move(C1, C2, cmd.v);
      return;
    case 'note':
      p.setNote(cmd.c === 2 ? null : cats[cmd.c], cmd.v === 0 ? null : `note ${cmd.v}`);
      return;
    case 'flush':
      await p.flush();
      return;
    case 'add':
      p.add({
        date: '2026-10-09',
        amount: -cmd.v,
        payee: { id: null, name: 'New' },
        categoryId: C1,
        memo: `add ${cmd.v}`,
        transferAccountId: cmd.transfer ? 'SAV' : null,
      });
      return;
  }
  const live = p
    .shown()
    .accounts.flatMap((a) => a.transactions)
    .filter((t) => t.state !== 'waiting')
    // A transfer is edited from one side only.
    .filter((t) => !t.id.endsWith('_T_0'));
  if (!live.length) return;
  const t = live[cmd.w % live.length];
  if (cmd.t === 'delete') return p.delete(t.id);
  const set: Partial<Draft> =
    cmd.field === 0
      ? { amount: -cmd.v }
      : cmd.field === 1
        ? { memo: `memo ${cmd.v}` }
        : cmd.field === 2
          ? { date: `2026-10-${String((cmd.v % 27) + 1).padStart(2, '0')}` }
          : cmd.field === 3 && !t.transferAccountId
            ? { categoryId: cmd.v % 2 ? C1 : C2 }
            : { cleared: !t.cleared };
  p.edit(t.id, set);
}

describe('regressions found by the properties', () => {
  it('two undos queued on the same unsent transaction both hold', async () => {
    const p = await phone();
    p.edit('T1', { memo: 'memo 1' });
    p.edit('T1', { memo: 'memo 2' });
    p.delete('T1');
    await p.flush();
    while (p.nextUndo()) await p.undo(false); // re-creates it, then undoes both edits before anything uploads
    await p.flush();
    expect(p.refusals).toBe(0);
    expect(observe(await holds(p.io)).txs).toContain('CHK|2026-10-01|-10|Shop|C1|a|false||true');
  });
});

describe('properties', () => {
  it('undoing everything, with uploads in between, gives back the budget as it was', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(cmdArb, { minLength: 1, maxLength: 24 }),
        fc.array(fc.boolean(), { maxLength: 40 }),
        async (cmds, uploads) => {
          const p = await phone();
          const start = observe(await holds(p.io));
          for (const c of cmds) await run(p, c);
          await p.flush();
          let i = 0;
          while (p.nextUndo()) await p.undo(uploads[i++ % Math.max(1, uploads.length)] ?? true);
          await p.flush();
          expect(p.refusals).toBe(0);
          expect(observe(await holds(p.io))).toEqual(start);
        },
      ),
      { numRuns: runs(4000) },
    );
  }, 600_000);

  it('undo, then redo, then undo again is the same as undo', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(cmdArb, { minLength: 1, maxLength: 14 }), async (cmds) => {
        const p = await phone();
        for (const c of cmds) await run(p, c);
        await p.flush();
        const done = observe(await holds(p.io));
        const n = p.history.length;
        for (let i = 0; i < n; i++) await p.undo();
        for (let i = 0; i < n; i++) await p.redo();
        expect(observe(await holds(p.io))).toEqual(done);
        expect(p.refusals).toBe(0);
      }),
      { numRuns: runs(3000) },
    );
  }, 600_000);

  it('what the screens show is what the upload writes', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(cmdArb, { minLength: 1, maxLength: 20 }), async (cmds) => {
        const p = await phone();
        for (const c of cmds) await run(p, c);
        const shown = onScreen(p.shown());
        await p.flush();
        expect(onScreen(readBudget(await holds(p.io), undefined, {}, ORIGIN_MONTH))).toEqual(shown);
      }),
      { numRuns: runs(3000) },
    );
  }, 600_000);

  it('never overwrites a value desktop wrote between the change and the undo or redo', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(cmdArb, { minLength: 1, maxLength: 14 }),
        fc.array(fc.nat(30), { minLength: 1, maxLength: 6 }),
        fc.array(fc.boolean(), { maxLength: 30 }),
        async (cmds, hits, redoNow) => {
          const p = await phone();
          const start = await holds(p.io);
          for (const c of cmds) await run(p, c);
          await p.flush();
          // Desktop changes some of the things the phone changed, to values the phone never uses.
          const now = await holds(p.io);
          const changed = (id: string, field: string) =>
            JSON.stringify(now.get(id)?.[field] ?? null) !== JSON.stringify(start.get(id)?.[field] ?? null);
          const targets = [...now.values()].flatMap((e): [string, string][] =>
            e.entityType === 'monthlyCategoryBudget' || e.entityType === 'monthlyBudget'
              ? (['budgeted', 'note'] as const)
                  .filter((f) => f in e && changed(e.entityId, f))
                  .map((f) => [e.entityId, f])
              : // A transfer is changed, on desktop as on the phone, from the side it was changed from: both sides move together.
                e.entityType === 'transaction' &&
                  !e.entityId.endsWith('_T_0') &&
                  (changed(e.entityId, 'amount') || changed(e.entityId, 'memo') || !start.has(e.entityId))
                ? [
                    [e.entityId, 'amount'],
                    [e.entityId, 'memo'],
                  ]
                : [],
          );
          const mine = new Map<string, unknown>();
          for (const i of hits) {
            if (!targets.length) break;
            const [id, field] = targets[i % targets.length];
            const e = (await holds(p.io)).get(id);
            if (!e || e.isTombstone) continue;
            const value = field === 'budgeted' || field === 'amount' ? p.desktopValue() : `desktop ${p.desktopValue()}`;
            await p.desktop(id, { [field]: value });
            mine.set(`${id}.${field}`, value);
          }
          // Now undo everything, redoing some of it again.
          let step = 0;
          while (p.nextUndo() && step < 60) {
            await p.undo();
            if (redoNow[step % Math.max(1, redoNow.length)] && p.nextRedo()) await p.redo();
            step++;
          }
          const after = await holds(p.io);
          for (const [key, value] of mine) {
            const dot = key.lastIndexOf('.');
            const e = after.get(key.slice(0, dot));
            if (!e || e.isTombstone) continue;
            expect(e[key.slice(dot + 1)], key).toBe(value);
          }
          // A refused undo or redo left the history as it was, and nothing of it waits.
          if (p.history.some((a) => a.blocked))
            expect(p.history.filter((a) => a.blocked).every((a) => !a.pending)).toBe(true);
        },
      ),
      { numRuns: runs(4000) },
    );
  }, 600_000);
});
