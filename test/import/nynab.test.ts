// An nYNAB budget made into a YNAB 4 budget (src/engine/import/nynab.ts): its accounts come out with the balances and
// transactions YNAB has, transfers of every kind are pairs, and an account that wouldn't come out right refuses the import.
import { describe, expect, it } from 'vitest';
import { computeBudget } from '../../src/engine/core/math';
import { HIDDEN_MASTER, IMMEDIATE_INCOME, PRE_YNAB_DEBT_MASTER, SPLIT } from '../../src/engine/core/schema';
import { NotNynabError, nynabFormats, nynabToBudget, parseNynab } from '../../src/engine/import';
import { budget } from './household';
import type { Entity } from '../../src/engine/sync';
import { parseFull, serializeFull } from '../../src/engine/sync/model';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const TODAY = '2026-02-15';

const live = (entities: Map<string, Entity>, type: string) =>
  [...entities.values()].filter((e) => e.entityType === type && !e.isTombstone);

describe('importing an nYNAB budget', () => {
  it('reads the API reply, the older wrapper and the budget alone, and refuses what isn’t a budget', () => {
    const b = budget();
    expect(parseNynab(JSON.stringify({ data: { plan: b, server_knowledge: 1 } })).name).toBe('Household');
    expect(parseNynab(JSON.stringify({ data: { budget: b } })).name).toBe('Household');
    expect(parseNynab(JSON.stringify(b)).name).toBe('Household');
    expect(() => parseNynab('not json')).toThrow('isn’t JSON');
    expect(() => parseNynab(JSON.stringify({ data: { plans: [] } }))).toThrow('isn’t a whole YNAB budget');
  });

  it('names YNAB’s spreadsheet export (the Export plan zip, or either CSV in it) for what it is', () => {
    const spreadsheet = (text: string) => {
      try {
        parseNynab(text);
      } catch (e) {
        return e instanceof NotNynabError && e.spreadsheet && e.message;
      }
      return false;
    };
    expect(spreadsheet('PK\u0003\u0004\u0014\u0000rest of a zip')).toMatch('spreadsheet export');
    expect(
      spreadsheet(
        '\uFEFF"Month","Category Group/Category","Category Group","Category","Assigned","Activity","Available"\n',
      ),
    ).toMatch('spreadsheet export');
    expect(spreadsheet('\uFEFF"Account","Flag","Date","Payee","Category Group/Category"\n')).toMatch(
      'spreadsheet export',
    );
    expect(spreadsheet('not json')).toBe(false);
  });

  it('suggests the source’s currency and date format among desktop’s', () => {
    expect(nynabFormats(budget(), 'en-US').formats).toEqual({ currencyLocale: 'en_US', dateLocale: 'en_US' });
    expect(
      nynabFormats({ ...budget(), currency_format: { iso_code: 'XXX', decimal_digits: 2 } }, 'en-US').formats,
    ).toBeNull();
  });

  it('comes out with every account’s balances and transactions as YNAB has them', () => {
    const { report } = nynabToBudget(budget(), FORMATS, TODAY);
    expect(report.problems).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.accounts.map((a) => [a.name, a.ours.cleared, a.ours.uncleared, a.ours.transactions, a.ok])).toEqual([
      ['Checking', 500, -260, 5, true],
      ['Card', -100, -100, 4, true],
      ['House', 0, 50, 1, true],
      ['Wallet', 100, 0, 1, true],
    ]);
  });

  it('makes each kind of transfer a pair, with each side’s own state', () => {
    const { entities } = nynabToBudget(budget(), FORMATS, TODAY);
    const t4 = entities.get('T4A');
    expect(t4).toMatchObject({
      accountId: 'CHECKING',
      targetAccountId: 'CARD',
      transferTransactionId: 'T4A_T_0',
      cleared: 'Uncleared',
      memo: 'pay card',
    });
    expect(entities.get('T4A_T_0')).toMatchObject({
      accountId: 'CARD',
      amount: 100,
      transferTransactionId: 'T4A',
      cleared: 'Cleared',
    });
    expect(entities.has('T4B')).toBe(false);
    // A split's line to the wallet, named by both sides; and one to the house matched by accounts, date, amount and memo.
    for (const [split, to, cleared] of [
      ['T5', 'WALLET', 'Cleared'],
      ['T7', 'HOUSE', 'Uncleared'],
    ] as const) {
      const e = entities.get(split);
      expect(e?.categoryId).toBe(SPLIT);
      const line = ((e?.subTransactions ?? []) as Entity[]).find((s) => s.targetAccountId === to);
      expect(entities.get(String(line?.transferTransactionId))).toMatchObject({
        accountId: to,
        transferTransactionId: line?.entityId,
        cleared,
      });
    }
    expect(entities.has('T6')).toBe(false);
    expect(entities.has('T8')).toBe(false);
    // A transfer whose other side isn't in the export is a plain transaction.
    expect(entities.get('T9')).toMatchObject({ amount: -10, targetAccountId: null, transferTransactionId: null });
  });

  it('carries categories, starting debt, flags, approval and bank ids as YNAB4 holds them', () => {
    const { entities, report } = nynabToBudget(budget(), FORMATS, TODAY);
    expect(entities.get('T1')?.categoryId).toBe(IMMEDIATE_INCOME);
    expect(entities.get('T2')?.categoryId).toBe('Category/PreYNABDebt/CARD');
    expect(live(entities, 'masterCategory').map((m) => m.name)).toEqual(
      expect.arrayContaining(['Bills- Monthly', 'Pre-YNAB Debt']),
    );
    expect(entities.get(PRE_YNAB_DEBT_MASTER)?.isTombstone).toBeFalsy();
    const hidden = live(entities, 'category')
      .filter((e) => e.masterCategoryId === HIDDEN_MASTER)
      .map((e) => String(e.name));
    expect(hidden).toEqual([
      expect.stringMatching(/^Bills- Monthly ` Phone ` /),
      expect.stringMatching(/^Fun ` Games ` /),
    ]);
    expect(live(entities, 'masterCategory').some((m) => m.name === 'Fun')).toBe(false);
    expect(live(entities, 'masterCategory').some((m) => m.name === 'Credit Card Payments')).toBe(false);
    expect(entities.get('T10')).toMatchObject({
      flag: 'Red',
      accepted: false,
      YNABID: 'YNAB:-20000:2026-01-12:1',
      importedPayee: 'SHOP 123',
    });
    expect(entities.get('WALLET')).toMatchObject({ hidden: true });
    expect(entities.has('GONE')).toBe(false);
    // "Shop" and "shop" are one payee in YNAB 4.
    expect(live(entities, 'payee').filter((p) => String(p.name).toLowerCase() === 'shop')).toHaveLength(1);
    const rent = live(entities, 'monthlyCategoryBudget').find((e) => e.budgeted === 550);
    expect(rent?.entityId).toMatch(/^MCB\/2026-01\//);
    expect(entities.get('MB/2026-01')?.note).toBe('First month');
    expect(live(entities, 'scheduledTransaction').map((s) => [s.date, s.frequency, s.amount])).toEqual([
      ['2026-03-05', 'Monthly', -500],
      ['2026-02-20', 'TwiceAMonth', -100],
    ]);
    // Targets come across, kept beside the budget (nynab-targets.test.ts), so they are not among what is left behind.
    expect(report.dropped.join(' ')).not.toMatch(/Targets/);
    expect(report.dropped.join(' ')).toMatch(
      /1 payee location.*Payees of 1 split line.*Flag names on 1 transaction.*credit card payment categories in 1 category-month/,
    );
    expect(report.changed.join(' ')).toMatch(/1 transfer whose other side.*different memo/);
  });

  it('writes a full file that reads back as the same budget', () => {
    const { entities, knowledge } = nynabToBudget(budget(), FORMATS, TODAY);
    const back = parseFull(serializeFull(entities, knowledge));
    expect(back.knowledge).toBe(knowledge);
    const before = computeBudget(entities.values(), 2, '2026-02');
    const after = computeBudget(back.entities.values(), 2, '2026-02');
    expect([...after.accounts]).toEqual([...before.accounts]);
    expect(after.months.map((m) => m.available)).toEqual(before.months.map((m) => m.available));
  });

  it('refuses an account that wouldn’t come out as YNAB has it, and money the format can’t write', () => {
    const b = budget();
    b.accounts[0].cleared_balance += 10;
    const { report } = nynabToBudget(b, FORMATS, TODAY);
    expect(report.ok).toBe(false);
    expect(report.problems.join(' ')).toContain('1 account wouldn’t come out as YNAB has it: Checking');
    expect(report.accounts[0]).toMatchObject({ ok: false, source: { cleared: 500.01 }, ours: { cleared: 500 } });

    const yen = nynabToBudget(budget(), { currencyLocale: 'ja_JP', dateLocale: 'ja_JP' }, TODAY).report;
    expect(yen.ok).toBe(false);
    expect(yen.problems[0]).toContain('2 decimal places');
  });

  it('gives the same budget for the same source and day', () => {
    const a = nynabToBudget(budget(), FORMATS, TODAY);
    const b = nynabToBudget(budget(), FORMATS, TODAY);
    expect(serializeFull(a.entities, a.knowledge)).toBe(serializeFull(b.entities, b.knowledge));
  });
});
