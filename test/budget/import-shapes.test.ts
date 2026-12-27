// The import cases import.test.ts leaves out: OFX written as XML, CSV split by ";" with German amounts,
// payee rules applied to imported names, and how a match picks among equal
// candidates (check number, then nearest date, then nearest payee name).
import { describe, expect, it } from 'vitest';
import { emptyLog, fold, type Ids } from '../../src/engine/budget/changes/log';
import { previewImport } from '../../src/engine/budget/changes/matching';
import { record } from '../../src/engine/budget/changes/record';
import { readImportFile } from '../../src/engine/core/import-file';
import { defaultChoices, importPlan } from '../../src/engine/edit';
import type { Entity } from '../../src/engine/sync';

const map = (list: Record<string, unknown>[]) => new Map(list.map((e) => [String(e.entityId), e as Entity]));
const BASE = [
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
    entityId: 'FOOD',
    name: 'Groceries',
    type: 'OUTFLOW',
    masterCategoryId: 'BILLS',
    sortableIndex: 1,
  },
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
];
let n = 0;
const ids = (): Ids => ({ entityId: () => `ID${++n}`, actId: () => `ACT${++n}`, now: () => 0 });

function planOf(text: string, kind: 'qif' | 'ofx' | 'csv', order: 'MDY' | 'DMY' | 'YMD' = 'MDY', locale = 'en_US') {
  const a = readImportFile(text, kind).accounts[0];
  return importPlan(a, kind, defaultChoices(a, order), 'ACC', locale, 2)!;
}

describe('file shapes', () => {
  it('reads OFX written as XML, with its FITIDs and check number', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="220"?>
<OFX><SIGNONMSGSRSV1><SONRS><FI><ORG>Bank</ORG><FID>555</FID></FI></SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><ACCTID>12345</ACCTID><ACCTTYPE>CHECKING</ACCTTYPE></BANKACCTFROM>
<BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261007</DTPOSTED><TRNAMT>-12.50</TRNAMT><FITID>X1</FITID><NAME>Cafe &amp; Co</NAME><MEMO>latte</MEMO></STMTTRN>
<STMTTRN><TRNTYPE>CHECK</TRNTYPE><DTPOSTED>20261008</DTPOSTED><TRNAMT>-100.00</TRNAMT><FITID>X2</FITID><CHECKNUM>1042</CHECKNUM><NAME>Plumber</NAME></STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    const a = readImportFile(xml, 'ofx').accounts[0];
    expect(a).toMatchObject({ fid: '555', bankAccountId: '12345' });
    expect(a.transactions[0]).toMatchObject({
      date: '2026-10-07',
      amount: -12.5,
      fitId: 'X1',
      payee: 'Cafe & Co',
      memo: 'latte',
    });
    expect(a.transactions[1]).toMatchObject({ date: '2026-10-08', amount: -100, fitId: 'X2', checkNumber: '1042' });
  });

  it('reads a CSV split by ";" with German dates and amounts', () => {
    // The header row names the columns desktop knows (Date, Payee, Category, Memo, Outflow, Inflow).
    const text =
      'Date;Payee;Category;Memo;Outflow;Inflow\n07.10.2026;Bäcker;;Brot;"1.234,56";\n08.10.2026;Arbeit;;;;"2.000,00"\n';
    const a = readImportFile(text, 'csv').accounts[0];
    const p = planOf(text, 'csv', 'DMY', 'de_DE');
    expect(a.transactions.map((t) => t.payee)).toEqual(['Bäcker', 'Arbeit']);
    expect(p.rows.map((r) => [r.date, r.amount, r.ynabId])).toEqual([
      ['2026-10-07', -1234.56, 'YNAB:-1.234,56:2026-10-07:1'],
      ['2026-10-08', 2000, 'YNAB:2.000,00:2026-10-08:1'],
    ]);
  });
});

describe('payee rules', () => {
  const withRules = () =>
    map([
      ...BASE,
      { entityType: 'payee', entityId: 'AMZ', name: 'Amazon', enabled: true, autoFillCategoryId: 'FOOD' },
      {
        entityType: 'payeeStringCondition',
        entityId: 'R1',
        parentPayeeId: 'AMZ',
        operator: 'Starts with',
        operand: 'AMZN',
      },
      { entityType: 'payee', entityId: 'OFF', name: 'Old Shop', enabled: false },
      {
        entityType: 'payeeStringCondition',
        entityId: 'R2',
        parentPayeeId: 'OFF',
        operator: 'Contains',
        operand: 'SHOP',
      },
    ]);

  it('renames an imported payee by its rule and fills the payee category, keeping the bank name', () => {
    const synced = withRules();
    const out = record(
      emptyLog(),
      { import: planOf('!Type:Bank\nD10/07/2026\nT-9.99\nPAMZN Mktp US*123\n^\n', 'qif') },
      synced,
      ids(),
    );
    const e = fold(synced, out.log).entities.get('Transaction/YNAB:-9.99:2026-10-07:1')!;
    expect(e).toMatchObject({ payeeId: 'AMZ', categoryId: 'FOOD', importedPayee: 'AMZN Mktp US*123' });
  });

  it('skips a disabled payee and keeps a category the file gives', () => {
    const synced = withRules();
    const out = record(
      emptyLog(),
      {
        import: planOf(
          '!Type:Bank\nD10/07/2026\nT-5\nPCorner SHOP\n^\nD10/08/2026\nT-7\nPAMZN 9\nLBills:Groceries\n^\n',
          'qif',
        ),
      },
      synced,
      ids(),
    );
    const e = fold(synced, out.log).entities;
    const shop = e.get('Transaction/YNAB:-5.00:2026-10-07:1')!;
    expect(shop.payeeId).not.toBe('OFF');
    expect(e.get(String(shop.payeeId))?.name).toBe('Corner SHOP');
    expect(e.get('Transaction/YNAB:-7.00:2026-10-08:1')).toMatchObject({ payeeId: 'AMZ', categoryId: 'FOOD' });
  });
});

describe('match tie-breaks', () => {
  const hand = (id: string, date: string, payee: string, check?: string) => ({
    entityType: 'transaction',
    entityId: id,
    accountId: 'ACC',
    date,
    amount: -50,
    payeeId: payee,
    categoryId: 'FOOD',
    cleared: 'Uncleared',
    accepted: true,
    ...(check ? { checkNumber: check } : {}),
  });
  const payees = [
    { entityType: 'payee', entityId: 'P-GAS', name: 'Gas Station', enabled: true },
    { entityType: 'payee', entityId: 'P-GYM', name: 'Gym', enabled: true },
  ];
  const matchOf = (synced: Map<string, Entity>, qif: string) => {
    const row = previewImport(synced, emptyLog(), planOf(qif, 'qif'))!.rows[0];
    return row.outcome.kind === 'matched' ? row.outcome.userId : row.outcome.kind;
  };

  it('prefers the same check number over a nearer date', () => {
    const synced = map([
      ...BASE,
      ...payees,
      hand('NEAR', '2026-10-10', 'P-GAS', '7'),
      hand('CHECK', '2026-10-03', 'P-GYM', '12'),
    ]);
    expect(matchOf(synced, '!Type:Bank\nD10/10/2026\nT-50\nN12\nPSomeone\n^\n')).toBe('CHECK');
  });

  it('else the nearest date, then the nearest payee name', () => {
    const synced = map([...BASE, ...payees, hand('FAR', '2026-10-02', 'P-GAS'), hand('NEAR', '2026-10-09', 'P-GYM')]);
    expect(matchOf(synced, '!Type:Bank\nD10/10/2026\nT-50\nPGas Station\n^\n')).toBe('NEAR');
    const tied = map([...BASE, ...payees, hand('A', '2026-10-08', 'P-GYM'), hand('B', '2026-10-12', 'P-GAS')]);
    expect(matchOf(tied, '!Type:Bank\nD10/10/2026\nT-50\nPGas Station\n^\n')).toBe('B');
  });

  it('matches nothing beyond 10 days without a shared check number', () => {
    const synced = map([...BASE, ...payees, hand('OLD', '2026-09-28', 'P-GAS')]);
    expect(matchOf(synced, '!Type:Bank\nD10/10/2026\nT-50\nPGas Station\n^\n')).toBe('new');
  });
});
