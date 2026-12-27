// Import Transactions, as YNAB 4 desktop imports: the file read (QIF, OFX, CSV), the rows and their
// YNABIDs, what is left out, renamed and matched, and the entities written, in the shapes desktop writes (taken from real budgets' ydiffs).
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids, type Log } from '../../src/engine/budget/changes/log';
import { previewImport } from '../../src/engine/budget/changes/matching';
import { record, toggle } from '../../src/engine/budget/changes/record';
import { importCounts } from '../../src/engine/budget/changes/importing';
import { parseAmount, parseDate, readImportFile } from '../../src/engine/core/import-file';
import { defaultChoices, importPlan, importRows, rememberKey, ynabAmount } from '../../src/engine/edit';
import type { Entity } from '../../src/engine/sync';

const base = (): Map<string, Entity> =>
  new Map(
    [
      { entityType: 'budgetMetaData', entityId: 'META', currencyLocale: 'en_US', dateLocale: 'en_US' },
      {
        entityType: 'account',
        entityId: 'ACC',
        accountName: 'Bank',
        accountType: 'Checking',
        onBudget: true,
        sortableIndex: 1,
      },
      { entityType: 'masterCategory', entityId: 'BILLS', name: 'Bills', type: 'OUTFLOW', sortableIndex: 1 },
      {
        entityType: 'category',
        entityId: 'RENT',
        name: 'Rent',
        type: 'OUTFLOW',
        masterCategoryId: 'BILLS',
        sortableIndex: 1,
      },
      {
        entityType: 'category',
        entityId: 'FOOD',
        name: 'Groceries',
        type: 'OUTFLOW',
        masterCategoryId: 'BILLS',
        sortableIndex: 2,
      },
      { entityType: 'payee', entityId: 'LANDLORD', name: 'Landlord', enabled: true },
      { entityType: 'payee', entityId: 'SB', name: 'Starting Balance', enabled: true },
      {
        entityType: 'transaction',
        entityId: 'OPEN',
        accountId: 'ACC',
        date: '2026-10-01',
        amount: 1000,
        payeeId: 'SB',
        categoryId: 'Category/__ImmediateIncome__',
        cleared: 'Cleared',
        accepted: true,
      },
      // Entered by hand: the rent, which the bank's file will match.
      {
        entityType: 'transaction',
        entityId: 'HAND',
        accountId: 'ACC',
        date: '2026-10-05',
        amount: -700,
        payeeId: 'LANDLORD',
        categoryId: 'RENT',
        memo: 'October',
        cleared: 'Uncleared',
        accepted: true,
        flag: 'Red',
      },
    ].map((e) => [e.entityId, e as Entity]),
  );

let n = 0;
function ids(): Ids {
  return { entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 };
}

const QIF = `!Type:Bank
D10/07/2026
T-700.00
PLANDLORD LLC
MRent
^
D10/08/2026
T-42.10
PCorner Shop
LBills:Groceries
^
D10/08/2026
T-42.10
PCorner Shop
^
D09/20/2026
T-5.00
PEarly
^
`;

const plan = (text = QIF, include = false) => {
  const file = readImportFile(text, 'qif');
  const a = file.accounts[0];
  return importPlan(a, 'qif', { ...defaultChoices(a, 'MDY'), includeBeforeStart: include }, 'ACC', 'en_US', 2)!;
};

const entities = (synced: Map<string, Entity>, log: Log) => fold(synced, log).entities;

describe('reading the file', () => {
  it('reads dates strictly and amounts with thousands', () => {
    expect(parseDate('10/07/2026', 'MDY')).toBe('2026-10-07');
    expect(parseDate('13/40/2026', 'MDY')).toBe(null);
    expect(parseDate('31.12.26', 'DMY')).toBe('2026-12-31');
    expect(parseAmount('1,234', 2)).toBe(1234);
    expect(parseAmount('-1.234,56', 2)).toBe(-1234.56);
    expect(parseAmount('0.500', 2)).toBe(0.5);
  });

  it('reads whole thousands in a file as thousands, not as a decimal', () => {
    const amounts = (text: string, kind: 'csv' | 'qif' | 'ofx', digits?: number) =>
      readImportFile(text, kind, digits).accounts[0].transactions.map((t) => t.amount);
    const csv = 'Date,Payee,Amount\n10/07/2026,Rent,"-1,234"\n10/08/2026,Gas,1234.500\n';
    expect(amounts(csv, 'csv')).toEqual([-1234, 1234.5]);
    // A currency with three decimal places writes 1,234 for one and a bit.
    expect(amounts(csv, 'csv', 3)).toEqual([-1.234, 1234.5]);
    expect(amounts('!Type:Bank\nD10/07/2026\nT-1,234\n^\n', 'qif')).toEqual([-1234]);
    expect(amounts('<OFX><STMTRS><STMTTRN><DTPOSTED>20261007<TRNAMT>-12.500</STMTTRN></STMTRS></OFX>', 'ofx')).toEqual([
      -12.5,
    ]);
  });

  it('reads a QIF split, an OFX file and a CSV file', () => {
    const qif = readImportFile(
      '!Type:Bank\nD10/07/2026\nT-30\nPShop\nLSplit\nSBills:Rent\n$-10\nSBills:Groceries\nEfood\n$-20\n^\n',
      'qif',
    );
    expect(qif.accounts[0].transactions[0].lines).toEqual([
      { category: 'Bills:Rent', memo: null, amount: -10 },
      { category: 'Bills:Groceries', memo: 'food', amount: -20 },
    ]);
    const ofx = readImportFile(
      'OFXHEADER:100\nDATA:OFXSGML\n\n<OFX><SIGNONMSGSRSV1><SONRS><FI><FID>123</FI></SONRS></SIGNONMSGSRSV1><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><ACCTID>99887766<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261007120000<TRNAMT>-700.00<FITID>A1<NAME>LANDLORD LLC</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>',
      'ofx',
    );
    expect(ofx.accounts[0]).toMatchObject({ fid: '123', bankAccountId: '99887766' });
    expect(ofx.accounts[0].transactions[0]).toMatchObject({
      date: '2026-10-07',
      amount: -700,
      fitId: 'A1',
      payee: 'LANDLORD LLC',
    });
    expect(rememberKey(ofx.accounts[0])).toBe('123|99887766');
    const csv = readImportFile('Date,Payee,Category,Memo,Outflow,Inflow\n10/07/2026,Shop,,hi,"$1,200.00",\n', 'csv');
    expect(csv.accounts[0].transactions[0]).toMatchObject({ payee: 'Shop', memo: 'hi', amount: -1200 });
  });
});

describe('rows and YNABIDs', () => {
  it('formats the amount as desktop does, per culture', () => {
    expect(ynabAmount(-3300, 'en_US', 2)).toBe('-3,300.00');
    expect(ynabAmount(-3300, 'de_DE', 2)).toBe('-3.300,00');
    expect(ynabAmount(1234567.5, 'fr_FR', 2)).toMatch(/^1\s234\s567,50$/u);
    expect(ynabAmount(-3300, 'ja_JP', 0)).toBe('-3,300');
  });

  it('counts the same amount on the same day, and swaps payee and memo when asked or when only memos exist', () => {
    const a = readImportFile(QIF, 'qif').accounts[0];
    const rows = importRows(a, 'qif', defaultChoices(a, 'MDY'), 'en_US', 2)!;
    expect(rows.map((r) => r.ynabId)).toEqual([
      'YNAB:-700.00:2026-10-07:1',
      'YNAB:-42.10:2026-10-08:1',
      'YNAB:-42.10:2026-10-08:2',
      'YNAB:-5.00:2026-09-20:1',
    ]);
    const memosOnly = readImportFile('!Type:Bank\nD10/07/2026\nT-1\nMShop\n^\n', 'qif').accounts[0];
    expect(defaultChoices(memosOnly, 'MDY').swap).toBe(true);
    expect(importRows(memosOnly, 'qif', defaultChoices(memosOnly, 'MDY'), 'en_US', 2)![0]).toMatchObject({
      payee: 'Shop',
      memo: null,
    });
    expect(importRows(a, 'qif', { ...defaultChoices(a, 'MDY'), order: 'DMY' }, 'en_US', 2)).toBe(null);
  });
});

describe('importing', () => {
  it('previews new, matched and before-start rows', () => {
    const p = previewImport(base(), emptyLog(), plan())!;
    expect(p.rows.map((r) => r.outcome.kind)).toEqual(['matched', 'new', 'new', 'before-start']);
    expect(importCounts(p)).toEqual({ imported: 3, matched: 1, already: 0, beforeStart: 1 });
  });

  it('writes imports as desktop does, matches the rent, and leaves a re-import alone', () => {
    const synced = base();
    const out = record(emptyLog(), { import: plan() }, synced, ids());
    expect(out.done).toBe('transactions-imported');
    const e = entities(synced, out.log);
    const shop = e.get('Transaction/YNAB:-42.10:2026-10-08:1')!;
    expect(shop).toMatchObject({
      entityType: 'transaction',
      source: 'Imported',
      accepted: false,
      cleared: 'Cleared',
      importedPayee: 'Corner Shop',
      YNABID: 'YNAB:-42.10:2026-10-08:1',
      categoryId: 'FOOD',
      amount: -42.1,
    });
    expect(e.get(String(shop.payeeId))?.name).toBe('Corner Shop');
    const rent = e.get('Transaction/YNAB:-700.00:2026-10-07:1')!;
    expect(rent).toMatchObject({
      date: '2026-10-05',
      payeeId: 'LANDLORD',
      categoryId: 'RENT',
      memo: 'October',
      flag: 'Red',
      amount: -700,
      cleared: 'Cleared',
      accepted: false,
      importedPayee: 'LANDLORD LLC',
      source: 'Imported',
    });
    const copies = rent.matchedTransactions as Entity[];
    expect(copies.map((m) => [m.entityId, m.entityType, m.parentTransactionIdIfMatched])).toEqual([
      [
        'MT/Transaction/YNAB:-700.00:2026-10-07:1/MatchedTransaction/Transaction/YNAB:-700.00:2026-10-07:1',
        'matchedTransaction',
        'Transaction/YNAB:-700.00:2026-10-07:1',
      ],
      [
        'MT/Transaction/YNAB:-700.00:2026-10-07:1/MatchedTransaction/HAND',
        'matchedTransaction',
        'Transaction/YNAB:-700.00:2026-10-07:1',
      ],
    ]);
    expect(e.get('HAND')?.isTombstone).toBe(true);
    expect(e.has('Transaction/YNAB:-5.00:2026-09-20:1')).toBe(false);
    const again = record(out.log, { import: plan() }, synced, ids());
    expect(again.done).toBe('nothing-imported');
    expect(again.imported).toMatchObject({ imported: 0, already: 3 });
  });

  it('undoes an import whole, bringing the hand-entered one back', () => {
    const synced = base();
    const out = record(emptyLog(), { import: plan() }, synced, ids());
    const back = toggle(out.log, out.entry, synced, ids())!;
    const e = entities(synced, back.log);
    expect(e.get('HAND')?.isTombstone ?? false).toBe(false);
    expect(e.get('HAND')).toMatchObject({ amount: -700, categoryId: 'RENT' });
    for (const id of ['Transaction/YNAB:-700.00:2026-10-07:1', 'Transaction/YNAB:-42.10:2026-10-08:1'])
      expect(e.get(id)?.isTombstone ?? true).toBe(true);
  });

  it('approving a match writes accepted and empties the copies; unmatching restores both', () => {
    const synced = base();
    const id = 'Transaction/YNAB:-700.00:2026-10-07:1';
    const out = record(emptyLog(), { import: plan() }, synced, ids());
    const ok = record(out.log, { approve: id }, synced, ids());
    expect(ok.log.acts[0].facts.map((f) => f.field)).toEqual(['accepted', 'matchedCopies']);
    expect(entities(synced, ok.log).get(id)).toMatchObject({ accepted: true, matchedTransactions: [] });
    const un = record(out.log, { unmatch: id }, synced, ids());
    expect(un.done).toBe('unmatched');
    const e = entities(synced, un.log);
    expect(e.get(id)).toMatchObject({
      date: '2026-10-07',
      amount: -700,
      accepted: false,
      matchedTransactions: [],
      importedPayee: 'LANDLORD LLC',
    });
    expect(e.get('HAND')).toMatchObject({
      isTombstone: false,
      date: '2026-10-05',
      payeeId: 'LANDLORD',
      categoryId: 'RENT',
      memo: 'October',
    });
  });

  it('includes ones before the start and takes them out of the starting balance', () => {
    const synced = base();
    const out = record(emptyLog(), { import: plan(QIF, true) }, synced, ids());
    const e = entities(synced, out.log);
    expect(e.get('Transaction/YNAB:-5.00:2026-09-20:1')).toBeTruthy();
    expect(e.get('OPEN')).toMatchObject({ amount: 1005, date: '2026-09-20' });
  });
});
