// Importing a bank's "Transfer : <account>" rows as YNAB 4 desktop does: a payee naming
// another account of the budget makes a transfer, its other side waiting for review in that account; when that account
// already has the matching import, the other side is matched with it. A payee naming this account, or none of the
// budget's, stays a plain "Transfer (Name)" row.
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids, type Log } from '../../src/engine/budget/changes/log';
import { previewImport } from '../../src/engine/budget/changes/matching';
import { record, toggle } from '../../src/engine/budget/changes/record';
import { transferCounts } from '../../src/engine/budget/changes/importing';
import { readImportFile } from '../../src/engine/core/import-file';
import { defaultChoices, importPlan, importResults } from '../../src/engine/edit';
import type { Entity } from '../../src/engine/sync';

const base = (extra: Record<string, unknown>[] = []): Map<string, Entity> =>
  new Map(
    [
      { entityType: 'budgetMetaData', entityId: 'META', currencyLocale: 'en_US', dateLocale: 'en_US' },
      {
        entityType: 'account',
        entityId: 'CHK',
        accountName: 'Checking',
        accountType: 'Checking',
        onBudget: true,
        sortableIndex: 1,
      },
      {
        entityType: 'account',
        entityId: 'SAV',
        accountName: 'Emergency Savings',
        accountType: 'Savings',
        onBudget: true,
        sortableIndex: 2,
      },
      {
        entityType: 'account',
        entityId: 'LOAN',
        accountName: 'Car Loan',
        accountType: 'OtherLiability',
        onBudget: false,
        sortableIndex: 3,
      },
      { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', type: 'OUTFLOW', sortableIndex: 1 },
      {
        entityType: 'category',
        entityId: 'CAR',
        name: 'Car Payment',
        type: 'OUTFLOW',
        masterCategoryId: 'BILLS',
        sortableIndex: 1,
      },
      {
        entityType: 'payee',
        entityId: 'Payee/Transfer:SAV',
        name: 'Transfer : Emergency Savings',
        targetAccountId: 'SAV',
        enabled: true,
      },
      {
        entityType: 'payee',
        entityId: 'Payee/Transfer:CHK',
        name: 'Transfer : Checking',
        targetAccountId: 'CHK',
        enabled: true,
      },
      {
        entityType: 'transaction',
        entityId: 'OPEN',
        accountId: 'CHK',
        date: '2026-10-01',
        amount: 1000,
        categoryId: 'Category/__ImmediateIncome__',
        cleared: 'Cleared',
        accepted: true,
      },
      {
        entityType: 'transaction',
        entityId: 'SOPEN',
        accountId: 'SAV',
        date: '2026-10-01',
        amount: 500,
        categoryId: 'Category/__ImmediateIncome__',
        cleared: 'Cleared',
        accepted: true,
      },
      ...extra,
    ].map((e) => [String(e.entityId), e as Entity]),
  );

let n = 0;
const ids = (): Ids => ({ entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 });
const entities = (synced: Map<string, Entity>, log: Log) => fold(synced, log).entities;
const live = (e: Map<string, Entity>, id: string) => {
  const x = e.get(id);
  return x && !x.isTombstone ? x : undefined;
};

const csv = (rows: string[], accountId = 'CHK', kind: 'csv' | 'ofx' = 'csv') => {
  const a = readImportFile(`Date,Payee,Category,Memo,Outflow,Inflow\n${rows.join('\n')}\n`, 'csv').accounts[0];
  const p = importPlan(a, 'csv', defaultChoices(a, 'MDY'), accountId, 'en_US', 2)!;
  return kind === 'ofx' ? { ...p, ofx: true } : p;
};
const ID = (amount: string, date: string, k = 1) => `Transaction/YNAB:${amount}:${date}:${k}`;

describe('a payee naming another account', () => {
  it('makes a transfer, the other side waiting for review in that account', () => {
    const synced = base();
    const plan = csv(['10/07/2026,Transfer : Emergency Savings,,top up,100.00,']);
    expect(previewImport(synced, emptyLog(), plan)!.rows.map((r) => r.outcome.kind)).toEqual(['transfer']);
    const out = record(emptyLog(), { import: plan }, synced, ids());
    const e = entities(synced, out.log);
    const id = ID('-100.00', '2026-10-07');
    expect(live(e, id)).toMatchObject({
      accountId: 'CHK',
      amount: -100,
      payeeId: 'Payee/Transfer:SAV',
      targetAccountId: 'SAV',
      transferTransactionId: `${id}_T_0`,
      categoryId: null,
      memo: 'top up',
      source: 'Imported',
      cleared: 'Cleared',
      accepted: false,
      YNABID: 'YNAB:-100.00:2026-10-07:1',
      importedPayee: 'Transfer : Emergency Savings',
    });
    const other = live(e, `${id}_T_0`)!;
    expect(other).toMatchObject({
      entityType: 'transaction',
      accountId: 'SAV',
      date: '2026-10-07',
      amount: 100,
      payeeId: 'Payee/Transfer:CHK',
      targetAccountId: 'CHK',
      transferTransactionId: id,
      categoryId: null,
      memo: 'top up',
      source: 'Imported',
      cleared: 'Uncleared',
      accepted: false,
    });
    expect(other.YNABID ?? null).toBe(null);
    expect(out.imported).toMatchObject({ imported: 1 });
  });

  it('reads the name as desktop does: spaces and case aside', () => {
    const p = previewImport(base(), emptyLog(), csv(['10/07/2026,transfer:emergency savings,,,100.00,']))!;
    expect(p.rows[0].outcome).toMatchObject({ kind: 'transfer', to: 'SAV' });
  });

  it('keeps the category only on the budget side of money leaving the budget', () => {
    const synced = base();
    const out = record(
      emptyLog(),
      { import: csv(['10/09/2026,Transfer : Car Loan,Bills:Car Payment,,300.00,']) },
      synced,
      ids(),
    );
    const e = entities(synced, out.log);
    const id = ID('-300.00', '2026-10-09');
    expect(live(e, id)).toMatchObject({ categoryId: 'CAR', targetAccountId: 'LOAN' });
    expect(live(e, `${id}_T_0`)).toMatchObject({ accountId: 'LOAN', amount: 300, categoryId: null });
  });

  it('stays a plain "Transfer (Name)" row when the name is this account or none of the budget\'s', () => {
    const synced = base();
    const out = record(
      emptyLog(),
      { import: csv(['10/07/2026,Transfer : Unknown,,,5.00,', '10/08/2026,Transfer : Checking,,,6.00,']) },
      synced,
      ids(),
    );
    const e = entities(synced, out.log);
    for (const [id, name] of [
      [ID('-5.00', '2026-10-07'), 'Transfer (Unknown)'],
      [ID('-6.00', '2026-10-08'), 'Transfer (Checking)'],
    ]) {
      const t = live(e, id)!;
      expect(t).toMatchObject({ targetAccountId: null, transferTransactionId: null });
      expect(e.get(String(t.payeeId))?.name).toBe(name);
      expect(e.has(`${id}_T_0`)).toBe(false);
    }
  });

  it('is left alone when the same file is imported again', () => {
    const synced = base();
    const plan = csv(['10/07/2026,Transfer : Emergency Savings,,,100.00,']);
    const out = record(emptyLog(), { import: plan }, synced, ids());
    const again = record(out.log, { import: plan }, synced, ids());
    expect(again.done).toBe('nothing-imported');
    expect(previewImport(synced, out.log, plan)!.rows.map((r) => r.outcome.kind)).toEqual(['already']);
  });

  it('undoes whole: both sides gone', () => {
    const synced = base();
    const out = record(
      emptyLog(),
      { import: csv(['10/07/2026,Transfer : Emergency Savings,,,100.00,']) },
      synced,
      ids(),
    );
    const back = toggle(out.log, out.entry, synced, ids())!;
    const e = entities(synced, back.log);
    const id = ID('-100.00', '2026-10-07');
    expect(live(e, id)).toBeUndefined();
    expect(live(e, `${id}_T_0`)).toBeUndefined();
  });
});

describe('the other account already imported', () => {
  const imported = {
    entityType: 'transaction',
    entityId: 'SAVIMP',
    accountId: 'SAV',
    date: '2026-10-08',
    amount: 100,
    payeeId: null,
    categoryId: null,
    memo: 'from chk',
    cleared: 'Cleared',
    accepted: false,
    source: 'Imported',
    YNABID: 'YNAB:100.00:2026-10-08:1',
    importedPayee: 'ONLINE TRANSFER',
  };

  it('matches the other side with that import, as one transaction', () => {
    const synced = base([imported]);
    const plan = csv(['10/07/2026,Transfer : Emergency Savings,,top up,100.00,']);
    const preview = previewImport(synced, emptyLog(), plan)!;
    expect(preview.rows[0].outcome).toMatchObject({ kind: 'transfer-merged', to: 'SAV', mergedWith: 'SAVIMP' });
    expect(transferCounts(preview, (id) => (id === 'SAV' ? 'Emergency Savings' : id))).toEqual({
      transfers: 1,
      merged: [{ accountId: 'SAV', name: 'Emergency Savings', count: 1 }],
    });
    const out = record(emptyLog(), { import: plan }, synced, ids());
    const e = entities(synced, out.log);
    const id = ID('-100.00', '2026-10-07');
    expect(live(e, id)).toMatchObject({ targetAccountId: 'SAV', transferTransactionId: 'SAVIMP' });
    const merged = live(e, 'SAVIMP')!;
    expect(merged).toMatchObject({
      accountId: 'SAV',
      amount: 100,
      date: '2026-10-07',
      payeeId: 'Payee/Transfer:CHK',
      targetAccountId: 'CHK',
      transferTransactionId: id,
      memo: 'top up',
      cleared: 'Cleared',
      accepted: false,
      source: 'Imported',
      YNABID: 'YNAB:100.00:2026-10-08:1',
      importedPayee: 'ONLINE TRANSFER',
    });
    expect((merged.matchedTransactions as Entity[]).map((m) => m.entityId)).toEqual([
      'MT/SAVIMP/MatchedTransaction/SAVIMP',
      `MT/SAVIMP/MatchedTransaction/${id}_T_0`,
    ]);
    expect(live(e, `${id}_T_0`)).toBeUndefined();
    // One transaction in Savings for the transfer: no duplicate.
    expect(
      [...e.values()].filter(
        (t) => t.entityType === 'transaction' && !t.isTombstone && t.accountId === 'SAV' && t.amount === 100,
      ),
    ).toHaveLength(1);
  });

  it("undoes whole: the other account's import as it was", () => {
    const synced = base([imported]);
    const out = record(
      emptyLog(),
      { import: csv(['10/07/2026,Transfer : Emergency Savings,,top up,100.00,']) },
      synced,
      ids(),
    );
    const back = toggle(out.log, out.entry, synced, ids())!;
    const e = entities(synced, back.log);
    const back0 = live(e, 'SAVIMP')!;
    expect(back0).toMatchObject({ date: '2026-10-08', payeeId: null, memo: 'from chk', amount: 100 });
    expect([
      back0.targetAccountId ?? null,
      back0.transferTransactionId ?? null,
      (back0.matchedTransactions as unknown[] | undefined)?.length ?? 0,
    ]).toEqual([null, null, 0]);
    const id = ID('-100.00', '2026-10-07');
    expect(live(e, id)).toBeUndefined();
    expect(live(e, `${id}_T_0`)).toBeUndefined();
  });

  it('is not matched when more than 10 days apart, or already a transfer', () => {
    const far = { ...imported, date: '2026-10-20' };
    expect(
      previewImport(base([far]), emptyLog(), csv(['10/07/2026,Transfer : Emergency Savings,,,100.00,']))!.rows[0]
        .outcome.kind,
    ).toBe('transfer');
    const transfer = {
      ...imported,
      targetAccountId: 'LOAN',
      transferTransactionId: 'X',
      payeeId: 'Payee/Transfer:LOAN',
    };
    expect(
      previewImport(base([transfer]), emptyLog(), csv(['10/07/2026,Transfer : Emergency Savings,,,100.00,']))!.rows[0]
        .outcome.kind,
    ).toBe('transfer');
  });

  it('says what was made and matched', () => {
    expect(
      importResults({ imported: 2, matched: 0, already: 0, beforeStart: 0 }, false, {
        transfers: 2,
        merged: [{ accountId: 'SAV', name: 'Emergency Savings', count: 1 }],
      }),
    ).toEqual([
      '2 transactions have been imported.',
      '2 transfers were made.',
      '1 was matched with a transaction already imported into Emergency Savings.',
    ]);
  });
});

describe('the other account imported afterwards', () => {
  const first = () => {
    const synced = base();
    const out = record(
      emptyLog(),
      { import: csv(['10/07/2026,Transfer : Emergency Savings,,top up,100.00,']) },
      synced,
      ids(),
    );
    return { synced, log: out.log, id: ID('-100.00', '2026-10-07') };
  };

  it('from an OFX file, matches the waiting other side (desktop matches imports with no id there)', () => {
    const { synced, log, id } = first();
    const plan = csv(['10/08/2026,ONLINE TRANSFER,,,,100.00'], 'SAV', 'ofx');
    expect(previewImport(synced, log, plan)!.rows[0].outcome).toMatchObject({ kind: 'matched', userId: `${id}_T_0` });
    const out = record(log, { import: plan }, synced, ids());
    const e = entities(synced, out.log);
    const savId = ID('100.00', '2026-10-08');
    expect(live(e, savId)).toMatchObject({
      accountId: 'SAV',
      payeeId: 'Payee/Transfer:CHK',
      targetAccountId: 'CHK',
      transferTransactionId: id,
      date: '2026-10-07',
      accepted: false,
    });
    expect(live(e, id)).toMatchObject({ transferTransactionId: savId });
    expect(live(e, `${id}_T_0`)).toBeUndefined();
    expect(
      [...e.values()].filter(
        (t) => t.entityType === 'transaction' && !t.isTombstone && t.accountId === 'SAV' && t.amount === 100,
      ),
    ).toHaveLength(1);
  });

  it('from a CSV or QIF file, is a new one for review, as desktop leaves it', () => {
    const { synced, log } = first();
    expect(previewImport(synced, log, csv(['10/08/2026,ONLINE TRANSFER,,,,100.00'], 'SAV'))!.rows[0].outcome.kind).toBe(
      'new',
    );
  });
});

describe('a transfer entered by hand', () => {
  const hand = [
    {
      entityType: 'transaction',
      entityId: 'TR',
      accountId: 'CHK',
      date: '2026-10-06',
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
      date: '2026-10-06',
      amount: 50,
      payeeId: 'Payee/Transfer:CHK',
      categoryId: null,
      memo: 'save',
      cleared: 'Uncleared',
      accepted: true,
      targetAccountId: 'CHK',
      transferTransactionId: 'TR',
    },
  ];

  it("is matched by the bank's row, staying a transfer", () => {
    const synced = base(hand);
    const plan = csv(['10/07/2026,ONLINE TRANSFER,,,50.00,']);
    expect(previewImport(synced, emptyLog(), plan)!.rows[0].outcome).toMatchObject({ kind: 'matched', userId: 'TR' });
    const out = record(emptyLog(), { import: plan }, synced, ids());
    const e = entities(synced, out.log);
    const id = ID('-50.00', '2026-10-07');
    expect(live(e, id)).toMatchObject({
      payeeId: 'Payee/Transfer:SAV',
      targetAccountId: 'SAV',
      transferTransactionId: 'TR_T_0',
      date: '2026-10-06',
      memo: 'save',
      cleared: 'Cleared',
      accepted: false,
    });
    expect(live(e, 'TR_T_0')).toMatchObject({ transferTransactionId: id });
    expect(live(e, 'TR')).toBeUndefined();
    // Unmatching it is left to desktop.
    expect(record(out.log, { unmatch: id }, synced, ids()).done).toBe('match-on-desktop');
    // Undo brings the hand-entered transfer back whole.
    const back = toggle(out.log, out.entry, synced, ids())!;
    const b = entities(synced, back.log);
    expect(live(b, 'TR')).toMatchObject({ targetAccountId: 'SAV', transferTransactionId: 'TR_T_0' });
    expect(live(b, 'TR_T_0')).toMatchObject({ transferTransactionId: 'TR' });
    expect(live(b, id)).toBeUndefined();
  });
});

describe('a QIF split line naming an account', () => {
  it("stays a line with no transfer, as desktop's QIF import leaves it (the name goes to the memo)", () => {
    const synced = base();
    const a = readImportFile(
      '!Type:Bank\nD10/07/2026\nT-30\nPShop\nLSplit\nSBills:Car Payment\n$-10\nS[Emergency Savings]\n$-20\n^\n',
      'qif',
    ).accounts[0];
    const plan = importPlan(a, 'qif', defaultChoices(a, 'MDY'), 'CHK', 'en_US', 2)!;
    const out = record(emptyLog(), { import: plan }, synced, ids());
    const t = live(entities(synced, out.log), ID('-30.00', '2026-10-07'))!;
    expect(
      (t.subTransactions as Entity[]).map((s) => [s.categoryId, s.amount, s.targetAccountId, s.transferTransactionId]),
    ).toEqual([
      ['CAR', -10, null, null],
      [null, -20, null, null],
    ]);
  });
});

describe('undone after it was uploaded (the facts written back)', () => {
  /** The import as the synced budget, its act still in the log to undo. */
  const uploaded = (extra: Record<string, unknown>[], rows: string[]) => {
    const synced = base(extra);
    const out = record(emptyLog(), { import: csv(rows) }, synced, ids());
    const now = new Map([...entities(synced, out.log)].map(([k, v]) => [k, { ...v }]));
    const back = toggle({ ...out.log, steps: [] }, out.entry, now, ids())!;
    expect(back.refused).toBeUndefined();
    return entities(now, back.log);
  };

  it("a transfer matched with the other account's import: both apart again, then both sides of the transfer gone", () => {
    const imported = {
      entityType: 'transaction',
      entityId: 'SAVIMP',
      accountId: 'SAV',
      date: '2026-10-08',
      amount: 100,
      payeeId: null,
      categoryId: null,
      memo: 'from chk',
      cleared: 'Cleared',
      accepted: false,
      source: 'Imported',
      YNABID: 'YNAB:100.00:2026-10-08:1',
    };
    const e = uploaded([imported], ['10/07/2026,Transfer : Emergency Savings,,top up,100.00,']);
    const id = ID('-100.00', '2026-10-07');
    expect(live(e, 'SAVIMP')).toMatchObject({
      date: '2026-10-08',
      memo: 'from chk',
      amount: 100,
      targetAccountId: null,
      transferTransactionId: null,
      matchedTransactions: [],
    });
    expect(live(e, id)).toBeUndefined();
    expect(live(e, `${id}_T_0`)).toBeUndefined();
  });

  it('a hand-entered transfer matched: it comes back with its other side pointing at it', () => {
    const e = uploaded(
      [
        {
          entityType: 'transaction',
          entityId: 'TR',
          accountId: 'CHK',
          date: '2026-10-06',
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
          date: '2026-10-06',
          amount: 50,
          payeeId: 'Payee/Transfer:CHK',
          categoryId: null,
          memo: 'save',
          cleared: 'Uncleared',
          accepted: true,
          targetAccountId: 'CHK',
          transferTransactionId: 'TR',
        },
      ],
      ['10/07/2026,ONLINE TRANSFER,,,50.00,'],
    );
    expect(live(e, 'TR')).toMatchObject({
      targetAccountId: 'SAV',
      transferTransactionId: 'TR_T_0',
      date: '2026-10-06',
    });
    expect(live(e, 'TR_T_0')).toMatchObject({ transferTransactionId: 'TR', date: '2026-10-06' });
    expect(live(e, ID('-50.00', '2026-10-07'))).toBeUndefined();
  });
});

describe("the preview's category", () => {
  it("names the budget's category, or the file's that the budget hasn't, or nothing", async () => {
    const { importCategory, missingCategory } = await import('../../src/engine/edit');
    const synced = base();
    const p = previewImport(
      synced,
      emptyLog(),
      csv([
        '10/07/2026,Garage,Bills:Car Payment,,10.00,',
        '10/08/2026,Shop,Fun:Games,hi,11.00,',
        '10/09/2026,Shop,,,12.00,',
      ]),
    )!;
    const categories = [{ id: 'CAR', name: 'Car Payment', group: 'Bills' }];
    expect(p.rows.map((r) => importCategory(r.row, r.outcome, categories))).toEqual([
      { name: 'Bills: Car Payment' },
      { missing: 'Fun:Games' },
      null,
    ]);
    expect(missingCategory('Fun:Games')).toBe("“Fun:Games” isn't in this budget");
  });
});
