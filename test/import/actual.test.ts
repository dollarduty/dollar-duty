// Reading an Actual Budget export (src/engine/import/actual.ts): a small made-up export (db.sqlite + metadata.json in a
// zip) with two accounts, a transfer, splits (one with a transfer line), merged payee/category mappings, a tombstoned
// row, an orphan split line, a long memo (SQLite overflow page) and monthly budgeted amounts.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
  actualToNynab,
  NOT_YNAB_BUT_ACTUAL,
  looksLikeActualExport,
  NotActualError,
  NotNynabError,
  nynabToBudget,
  parseActualExport,
  parseNynab,
  parseNynabFile,
} from '../../src/engine/import';
import { writeZip } from '../../src/engine/sync/zip';

const LONG_MEMO = 'long memo '.repeat(700);

function sqlValue(value: string | number | null): string {
  if (value === null) return 'null';
  if (typeof value === 'number') return String(value);
  return `'${value.replaceAll("'", "''")}'`;
}

function insert(db: DatabaseSync, table: string, row: Record<string, string | number | null>): void {
  const keys = Object.keys(row);
  db.exec(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((k) => sqlValue(row[k])).join(', ')})`);
}

/** `change` is made to the finished database. */
function buildDatabase(tracking = false, change?: (db: DatabaseSync) => void): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), 'dd-actual-'));
  const path = join(dir, 'db.sqlite');
  try {
    const db = new DatabaseSync(path);
    db.exec(`
      CREATE TABLE accounts (
        id TEXT PRIMARY KEY, name TEXT, offbudget INTEGER DEFAULT 0, closed INTEGER DEFAULT 0,
        sort_order REAL, last_reconciled TEXT, tombstone INTEGER DEFAULT 0
      );
      CREATE TABLE category_groups (
        id TEXT PRIMARY KEY, name TEXT, is_income INTEGER DEFAULT 0, sort_order REAL,
        hidden BOOLEAN NOT NULL DEFAULT 0, tombstone INTEGER DEFAULT 0
      );
      CREATE TABLE categories (
        id TEXT PRIMARY KEY, name TEXT, is_income INTEGER DEFAULT 0, cat_group TEXT, sort_order REAL,
        hidden BOOLEAN NOT NULL DEFAULT 0, goal_def TEXT DEFAULT NULL, tombstone INTEGER DEFAULT 0
      );
      CREATE TABLE payees (
        id TEXT PRIMARY KEY, name TEXT, transfer_acct TEXT, favorite INTEGER DEFAULT 0,
        learn_categories BOOLEAN DEFAULT 1, tombstone INTEGER DEFAULT 0
      );
      CREATE TABLE payee_mapping (id TEXT PRIMARY KEY, targetId TEXT);
      CREATE TABLE category_mapping (id TEXT PRIMARY KEY, transferId TEXT);
      CREATE TABLE transactions (
        id TEXT PRIMARY KEY, isParent INTEGER DEFAULT 0, isChild INTEGER DEFAULT 0, acct TEXT,
        category TEXT, amount INTEGER, description TEXT, notes TEXT, date INTEGER, financial_id TEXT,
        imported_description TEXT, starting_balance_flag INTEGER DEFAULT 0, transferred_id TEXT,
        sort_order REAL, tombstone INTEGER DEFAULT 0, cleared INTEGER DEFAULT 1, pending INTEGER DEFAULT 0,
        parent_id TEXT, schedule TEXT, reconciled INTEGER DEFAULT 0
      );
      CREATE TABLE preferences (id TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE zero_budgets (
        id TEXT PRIMARY KEY, month INTEGER, category TEXT, amount INTEGER DEFAULT 0,
        carryover INTEGER DEFAULT 0, goal INTEGER DEFAULT NULL, long_goal INTEGER DEFAULT NULL
      );
      CREATE TABLE reflect_budgets (
        id TEXT PRIMARY KEY, month INTEGER, category TEXT, amount INTEGER DEFAULT 0,
        carryover INTEGER DEFAULT 0, goal INTEGER DEFAULT NULL, long_goal INTEGER DEFAULT NULL
      );
      CREATE TABLE zero_budget_months (id TEXT PRIMARY KEY, buffered INTEGER DEFAULT 0);
    `);

    insert(db, 'accounts', {
      id: 'acct-checking',
      name: 'Checking',
      offbudget: 0,
      closed: 0,
      sort_order: 1,
      last_reconciled: '1767225600000',
      tombstone: 0,
    });
    insert(db, 'accounts', {
      id: 'acct-savings',
      name: 'Savings',
      offbudget: 0,
      closed: 0,
      sort_order: 2,
      last_reconciled: null,
      tombstone: 0,
    });
    insert(db, 'accounts', {
      id: 'acct-card',
      name: 'Card',
      offbudget: 0,
      closed: 0,
      sort_order: 3,
      last_reconciled: null,
      tombstone: 0,
    });
    insert(db, 'accounts', {
      id: 'acct-old',
      name: 'Old Card',
      offbudget: 1,
      closed: 1,
      sort_order: 4,
      last_reconciled: null,
      tombstone: 0,
    });
    insert(db, 'accounts', {
      id: 'acct-gone',
      name: 'Gone',
      offbudget: 0,
      closed: 1,
      sort_order: 5,
      last_reconciled: null,
      tombstone: 1,
    });

    insert(db, 'category_groups', {
      id: 'grp-bills',
      name: 'Bills',
      is_income: 0,
      sort_order: 1,
      hidden: 0,
      tombstone: 0,
    });
    insert(db, 'category_groups', { id: 'grp-fun', name: 'Fun', is_income: 0, sort_order: 2, hidden: 1, tombstone: 0 });
    insert(db, 'category_groups', {
      id: 'grp-income',
      name: 'Income',
      is_income: 1,
      sort_order: 1,
      hidden: 0,
      tombstone: 0,
    });
    insert(db, 'category_groups', {
      id: 'grp-gone',
      name: 'Gone',
      is_income: 0,
      sort_order: 3,
      hidden: 0,
      tombstone: 1,
    });

    insert(db, 'categories', {
      id: 'cat-income',
      name: 'Inflow',
      is_income: 1,
      cat_group: 'grp-income',
      sort_order: 1,
      hidden: 0,
      tombstone: 0,
    });
    insert(db, 'categories', {
      id: 'cat-rent',
      name: 'Rent',
      is_income: 0,
      cat_group: 'grp-bills',
      sort_order: 1,
      hidden: 0,
      tombstone: 0,
    });
    insert(db, 'categories', {
      id: 'cat-groceries',
      name: 'Groceries',
      is_income: 0,
      cat_group: 'grp-bills',
      sort_order: 2,
      hidden: 0,
      tombstone: 0,
    });
    insert(db, 'categories', {
      id: 'cat-games',
      name: 'Games',
      is_income: 0,
      cat_group: 'grp-fun',
      sort_order: 3,
      hidden: 1,
      tombstone: 0,
    });
    insert(db, 'categories', {
      id: 'cat-old',
      name: 'Old Groceries',
      is_income: 0,
      cat_group: 'grp-bills',
      sort_order: 4,
      hidden: 0,
      tombstone: 1,
    });
    insert(db, 'categories', {
      id: 'cat-gone',
      name: 'Gone',
      is_income: 0,
      cat_group: 'grp-bills',
      sort_order: 5,
      hidden: 0,
      tombstone: 1,
    });
    insert(db, 'category_mapping', { id: 'cat-old', transferId: 'cat-groceries' });

    insert(db, 'payees', {
      id: 'p-shop',
      name: 'Shop',
      transfer_acct: null,
      favorite: 1,
      learn_categories: 1,
      tombstone: 0,
    });
    insert(db, 'payees', {
      id: 'p-employer',
      name: 'Employer',
      transfer_acct: null,
      favorite: 0,
      learn_categories: 1,
      tombstone: 0,
    });
    insert(db, 'payees', {
      id: 'p-old',
      name: 'Old Shop',
      transfer_acct: null,
      favorite: 0,
      learn_categories: 1,
      tombstone: 1,
    });
    insert(db, 'payees', {
      id: 'p-gone',
      name: 'Gone Payee',
      transfer_acct: null,
      favorite: 0,
      learn_categories: 1,
      tombstone: 1,
    });
    insert(db, 'payees', {
      id: 'p-t-checking',
      name: '',
      transfer_acct: 'acct-checking',
      favorite: 0,
      learn_categories: 1,
      tombstone: 0,
    });
    insert(db, 'payees', {
      id: 'p-t-savings',
      name: '',
      transfer_acct: 'acct-savings',
      favorite: 0,
      learn_categories: 1,
      tombstone: 0,
    });
    insert(db, 'payees', {
      id: 'p-t-card',
      name: '',
      transfer_acct: 'acct-card',
      favorite: 0,
      learn_categories: 1,
      tombstone: 0,
    });
    insert(db, 'payee_mapping', { id: 'p-shop', targetId: 'p-shop' });
    insert(db, 'payee_mapping', { id: 'p-employer', targetId: 'p-employer' });
    insert(db, 'payee_mapping', { id: 'p-old', targetId: 'p-shop' });
    insert(db, 'payee_mapping', { id: 'p-gone', targetId: 'p-gone' });
    insert(db, 'payee_mapping', { id: 'p-t-checking', targetId: 'p-t-checking' });
    insert(db, 'payee_mapping', { id: 'p-t-savings', targetId: 'p-t-savings' });
    insert(db, 'payee_mapping', { id: 'p-t-card', targetId: 'p-t-card' });

    insert(db, 'preferences', { id: 'budgetType', value: tracking ? 'tracking' : 'envelope' });
    insert(db, 'preferences', { id: 'defaultCurrencyCode', value: 'USD' });
    insert(db, 'preferences', { id: 'numberFormat', value: 'comma-dot' });
    insert(db, 'preferences', { id: 'dateFormat', value: 'MM/dd/yyyy' });
    insert(db, 'preferences', { id: 'hideFraction', value: 'false' });

    insert(db, 'transactions', {
      id: 't-open',
      acct: 'acct-checking',
      date: 20260101,
      amount: 100000,
      description: 'p-employer',
      category: 'cat-income',
      notes: 'Starting balance',
      starting_balance_flag: 1,
      cleared: 1,
      reconciled: 1,
      tombstone: 0,
    });
    insert(db, 'transactions', {
      id: 't-rent',
      acct: 'acct-checking',
      date: 20260105,
      amount: -55000,
      description: 'p-shop',
      category: 'cat-rent',
      notes: 'January rent',
      cleared: 1,
      reconciled: 0,
      tombstone: 0,
    });
    insert(db, 'transactions', {
      id: 't-groc',
      acct: 'acct-checking',
      date: 20260110,
      amount: -12345,
      description: 'p-old',
      category: 'cat-old',
      notes: 'Groceries',
      financial_id: 'bank-1',
      imported_description: 'SHOP #2',
      cleared: 0,
      reconciled: 0,
      tombstone: 0,
    });
    insert(db, 'transactions', {
      id: 't-xfer-out',
      acct: 'acct-checking',
      date: 20260115,
      amount: -2500,
      description: 'p-t-savings',
      category: null,
      notes: 'To savings',
      transferred_id: 't-xfer-in',
      cleared: 1,
      tombstone: 0,
    });
    insert(db, 'transactions', {
      id: 't-xfer-in',
      acct: 'acct-savings',
      date: 20260115,
      amount: 2500,
      description: 'p-t-checking',
      category: null,
      notes: 'From checking',
      transferred_id: 't-xfer-out',
      cleared: 0,
      tombstone: 0,
    });
    insert(db, 'transactions', {
      id: 't-split',
      acct: 'acct-checking',
      date: 20260120,
      amount: -4000,
      description: 'p-shop',
      isParent: 1,
      category: null,
      notes: 'Target run',
      cleared: 1,
      tombstone: 0,
    });
    insert(db, 'transactions', {
      id: 't-split-1',
      acct: 'acct-checking',
      date: 20260120,
      parent_id: 't-split',
      isChild: 1,
      amount: -3000,
      description: 'p-shop',
      category: 'cat-rent',
      notes: 'Line A',
      cleared: 1,
      sort_order: -1,
      tombstone: 0,
    });
    insert(db, 'transactions', {
      id: 't-split-2',
      acct: 'acct-checking',
      date: 20260120,
      parent_id: 't-split',
      isChild: 1,
      amount: -1000,
      description: 'p-old',
      category: 'cat-old',
      notes: 'Line B',
      cleared: 1,
      sort_order: -2,
      tombstone: 0,
    });
    insert(db, 'transactions', {
      id: 't-splitx',
      acct: 'acct-checking',
      date: 20260122,
      amount: -6000,
      description: 'p-shop',
      isParent: 1,
      category: null,
      notes: 'Mixed',
      cleared: 1,
      tombstone: 0,
    });
    insert(db, 'transactions', {
      id: 't-splitx-1',
      acct: 'acct-checking',
      date: 20260122,
      parent_id: 't-splitx',
      isChild: 1,
      amount: -1000,
      description: 'p-t-savings',
      category: null,
      notes: 'Savings part',
      transferred_id: 't-splitx-other',
      cleared: 1,
      sort_order: -1,
      tombstone: 0,
    });
    insert(db, 'transactions', {
      id: 't-splitx-2',
      acct: 'acct-checking',
      date: 20260122,
      parent_id: 't-splitx',
      isChild: 1,
      amount: -5000,
      description: 'p-shop',
      category: 'cat-rent',
      notes: 'Rent part',
      cleared: 1,
      sort_order: -2,
      tombstone: 0,
    });
    insert(db, 'transactions', {
      id: 't-splitx-other',
      acct: 'acct-savings',
      date: 20260122,
      amount: 1000,
      description: 'p-t-checking',
      category: null,
      notes: 'From checking',
      transferred_id: 't-splitx-1',
      cleared: 1,
      tombstone: 0,
    });
    insert(db, 'transactions', {
      id: 't-long',
      acct: 'acct-savings',
      date: 20260125,
      amount: -100,
      description: null,
      category: null,
      notes: LONG_MEMO,
      cleared: 1,
      tombstone: 0,
    });
    insert(db, 'transactions', {
      id: 't-gone',
      acct: 'acct-checking',
      date: 20260126,
      amount: -999,
      description: 'p-shop',
      category: null,
      notes: 'Deleted',
      cleared: 1,
      tombstone: 1,
    });
    insert(db, 'transactions', {
      id: 't-orphan',
      acct: 'acct-checking',
      date: 20260127,
      parent_id: 'missing-parent',
      isChild: 1,
      amount: -77,
      description: 'p-shop',
      category: 'cat-rent',
      notes: 'Orphan',
      cleared: 1,
      tombstone: 0,
    });
    // Enough rows to make the transactions table an interior B-tree page with leaf children, as a real budget has.
    for (let i = 0; i < 130; i++) {
      insert(db, 'transactions', {
        id: `t-fill-${String(i).padStart(3, '0')}`,
        acct: 'acct-card',
        date: 20240101,
        amount: 0,
        description: 'p-shop',
        category: 'cat-rent',
        notes: '',
        cleared: 1,
        tombstone: 0,
      });
    }

    insert(db, 'zero_budgets', {
      id: '2026-01-cat-rent',
      month: 202601,
      category: 'cat-rent',
      amount: 55000,
      carryover: 0,
    });
    insert(db, 'zero_budgets', {
      id: '2026-01-cat-groceries',
      month: 202601,
      category: 'cat-groceries',
      amount: 20000,
      carryover: 0,
    });
    insert(db, 'zero_budgets', {
      id: '2026-01-cat-old',
      month: 202601,
      category: 'cat-old',
      amount: 9999,
      carryover: 0,
    });
    insert(db, 'zero_budgets', {
      id: '2026-02-cat-rent',
      month: 202602,
      category: 'cat-rent',
      amount: 56000,
      carryover: 1,
    });
    insert(db, 'reflect_budgets', {
      id: '2026-01-cat-rent-reflect',
      month: 202601,
      category: 'cat-rent',
      amount: 111,
      carryover: 0,
    });
    insert(db, 'zero_budget_months', { id: '2026-01', buffered: 5000 });
    change?.(db);
    db.close();
    return new Uint8Array(readFileSync(path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function buildZip(
  options: { tracking?: boolean; folder?: string; change?: (db: DatabaseSync) => void } = {},
): Promise<Uint8Array> {
  const db = buildDatabase(options.tracking ?? false, options.change);
  const metadata = new TextEncoder().encode(JSON.stringify({ id: 'made-up', budgetName: '  Demo Actual Budget  ' }));
  const prefix = options.folder ? `${options.folder}/` : '';
  return writeZip([
    { name: `${prefix}db.sqlite`, data: db, modified: new Date(2026, 0, 1) },
    { name: `${prefix}metadata.json`, data: metadata, modified: new Date(2026, 0, 1) },
  ]);
}

describe('reading an Actual Budget export', () => {
  it('recognises an Actual export zip by its db.sqlite and metadata.json entries, at the root or in a folder', async () => {
    const root = await buildZip();
    const nested = await buildZip({ folder: 'my-budget' });
    const ynab = await writeZip([
      {
        name: 'Plan.csv',
        data: new TextEncoder().encode('"Month","Category Group/Category"'),
        modified: new Date(2026, 0, 1),
      },
      {
        name: 'Register.csv',
        data: new TextEncoder().encode('"Account","Flag","Date"'),
        modified: new Date(2026, 0, 1),
      },
    ]);
    expect(looksLikeActualExport(root)).toBe(true);
    expect(looksLikeActualExport(nested)).toBe(true);
    expect(looksLikeActualExport(ynab)).toBe(false);
    expect(looksLikeActualExport(new Uint8Array([1, 2, 3]))).toBe(false);
    expect((await parseActualExport(nested)).name).toBe('Demo Actual Budget');
  });

  it('reads the accounts, categories, groups and ordinary payees, leaving out deleted rows', async () => {
    const parsed = await parseActualExport(await buildZip());
    expect(parsed.name).toBe('Demo Actual Budget');
    expect(parsed.preferences).toEqual({
      budgetType: 'envelope',
      currencyCode: 'USD',
      numberFormat: 'comma-dot',
      dateFormat: 'MM/dd/yyyy',
      hideFraction: false,
    });
    expect(parsed.accounts.map((a) => [a.id, a.name, a.offBudget, a.closed, a.sortOrder, a.lastReconciled])).toEqual([
      ['acct-checking', 'Checking', false, false, 1, '1767225600000'],
      ['acct-savings', 'Savings', false, false, 2, null],
      ['acct-card', 'Card', false, false, 3, null],
      ['acct-old', 'Old Card', true, true, 4, null],
    ]);
    expect(parsed.categoryGroups.map((g) => [g.id, g.name, g.isIncome, g.hidden])).toEqual([
      ['grp-bills', 'Bills', false, false],
      ['grp-fun', 'Fun', false, true],
      ['grp-income', 'Income', true, false],
    ]);
    expect(parsed.categories.map((c) => [c.id, c.groupId, c.name, c.isIncome, c.hidden])).toEqual([
      ['cat-income', 'grp-income', 'Inflow', true, false],
      ['cat-rent', 'grp-bills', 'Rent', false, false],
      ['cat-groceries', 'grp-bills', 'Groceries', false, false],
      ['cat-games', 'grp-fun', 'Games', false, true],
    ]);
    expect(parsed.payees).toEqual([
      { id: 'p-employer', name: 'Employer' },
      { id: 'p-shop', name: 'Shop' },
    ]);
  });

  it('reads transactions with splits and transfers, mapping merged ids and supporting long values', async () => {
    const parsed = await parseActualExport(await buildZip());
    const ids = parsed.transactions.map((t) => t.id);
    expect(parsed.transactions).toHaveLength(139);
    expect(ids.slice(-9)).toEqual([
      't-open',
      't-rent',
      't-groc',
      't-xfer-in',
      't-xfer-out',
      't-split',
      't-splitx',
      't-splitx-other',
      't-long',
    ]);
    expect(parsed.transactions.every((t, i, all) => i === 0 || all[i - 1].date <= t.date)).toBe(true);
    expect(ids).not.toContain('t-gone');
    expect(ids).not.toContain('t-orphan');
    const byId = new Map(parsed.transactions.map((t) => [t.id, t]));

    expect(byId.get('t-open')).toMatchObject({
      accountId: 'acct-checking',
      date: '2026-01-01',
      amount: 100000,
      payeeId: 'p-employer',
      categoryId: 'cat-income',
      memo: 'Starting balance',
      startingBalance: true,
      cleared: true,
      reconciled: true,
      splits: [],
    });
    expect(byId.get('t-groc')).toMatchObject({
      date: '2026-01-10',
      amount: -12345,
      payeeId: 'p-shop',
      categoryId: 'cat-groceries',
      cleared: false,
      reconciled: false,
      startingBalance: false,
      importedId: 'bank-1',
      importedPayee: 'SHOP #2',
      splits: [],
    });

    expect(byId.get('t-xfer-out')).toMatchObject({
      payeeId: null,
      categoryId: null,
      transferId: 't-xfer-in',
      transferAccountId: 'acct-savings',
    });
    expect(byId.get('t-xfer-in')).toMatchObject({
      accountId: 'acct-savings',
      payeeId: null,
      categoryId: null,
      transferId: 't-xfer-out',
      transferAccountId: 'acct-checking',
      cleared: false,
    });

    expect(byId.get('t-split')).toMatchObject({
      amount: -4000,
      categoryId: null,
      payeeId: 'p-shop',
      memo: 'Target run',
    });
    expect(byId.get('t-split')?.splits).toEqual([
      {
        id: 't-split-1',
        amount: -3000,
        categoryId: 'cat-rent',
        payeeId: 'p-shop',
        memo: 'Line A',
        cleared: true,
        reconciled: false,
        transferId: null,
        transferAccountId: null,
      },
      {
        id: 't-split-2',
        amount: -1000,
        categoryId: 'cat-groceries',
        payeeId: 'p-shop',
        memo: 'Line B',
        cleared: true,
        reconciled: false,
        transferId: null,
        transferAccountId: null,
      },
    ]);
    expect(byId.get('t-splitx')?.splits).toEqual([
      {
        id: 't-splitx-1',
        amount: -1000,
        categoryId: null,
        payeeId: null,
        memo: 'Savings part',
        cleared: true,
        reconciled: false,
        transferId: 't-splitx-other',
        transferAccountId: 'acct-savings',
      },
      {
        id: 't-splitx-2',
        amount: -5000,
        categoryId: 'cat-rent',
        payeeId: 'p-shop',
        memo: 'Rent part',
        cleared: true,
        reconciled: false,
        transferId: null,
        transferAccountId: null,
      },
    ]);
    expect(byId.get('t-splitx-other')).toMatchObject({
      transferId: 't-splitx-1',
      transferAccountId: 'acct-checking',
      payeeId: null,
    });

    const long = byId.get('t-long');
    expect(long?.memo).toBe(LONG_MEMO);
    expect(long?.payeeId).toBeNull();
    expect(long?.categoryId).toBeNull();
  });

  it('reads monthly budgeted amounts and buffered months for the budget type', async () => {
    const envelope = await parseActualExport(await buildZip());
    expect(envelope.budgeted).toEqual([
      { month: '2026-01', categoryId: 'cat-rent', amount: 55000, carryover: false },
      { month: '2026-01', categoryId: 'cat-groceries', amount: 20000, carryover: false },
      { month: '2026-02', categoryId: 'cat-rent', amount: 56000, carryover: true },
    ]);
    expect(envelope.buffered).toEqual([{ month: '2026-01', buffered: 5000 }]);

    const tracking = await parseActualExport(await buildZip({ tracking: true }));
    expect(tracking.preferences.budgetType).toBe('tracking');
    expect(tracking.budgeted).toEqual([{ month: '2026-01', categoryId: 'cat-rent', amount: 111, carryover: false }]);
    expect(tracking.buffered).toEqual([]);
  });

  it('refuses a file that is not an Actual export and explains which part is wrong', async () => {
    await expect(parseActualExport(new TextEncoder().encode('not a zip'))).rejects.toThrow(NotActualError);
    await expect(parseActualExport(new TextEncoder().encode('not a zip'))).rejects.toThrow(/zip/);
    const noMeta = await writeZip([
      { name: 'db.sqlite', data: new TextEncoder().encode('x'), modified: new Date(2026, 0, 1) },
    ]);
    await expect(parseActualExport(noMeta)).rejects.toThrow(/db\.sqlite and metadata\.json/);
    const badDb = await writeZip([
      { name: 'db.sqlite', data: new TextEncoder().encode('not sqlite'), modified: new Date(2026, 0, 1) },
      {
        name: 'metadata.json',
        data: new TextEncoder().encode('{"budgetName":"Broken"}'),
        modified: new Date(2026, 0, 1),
      },
    ]);
    await expect(parseActualExport(badDb)).rejects.toThrow(/db\.sqlite couldn’t be read/);
    const badMeta = await writeZip([
      { name: 'db.sqlite', data: buildDatabase(), modified: new Date(2026, 0, 1) },
      { name: 'metadata.json', data: new TextEncoder().encode('not json'), modified: new Date(2026, 0, 1) },
    ]);
    await expect(parseActualExport(badMeta)).rejects.toThrow(/metadata\.json is damaged/);
  });

  it('marks each kind of wrong file with its own flag only, through the file picker’s reader', async () => {
    const actual = await parseNynabFile(await buildZip(), 'export.zip').catch((e: unknown) => e);
    expect(actual).toMatchObject({ spreadsheet: false, ynab4: false, actual: true });
    const ynab4 = await writeZip([
      { name: 'Home~D293CE43.ynab4/Budget.ymeta', data: new Uint8Array([1]), modified: new Date(2026, 0, 1) },
    ]);
    expect(await parseNynabFile(ynab4, 'Home.zip').catch((e: unknown) => e)).toMatchObject({
      spreadsheet: false,
      ynab4: true,
      actual: false,
    });
    const plan = await writeZip([{ name: 'Plan.csv', data: new Uint8Array([1]), modified: new Date(2026, 0, 1) }]);
    expect(await parseNynabFile(plan, 'Plan.zip').catch((e: unknown) => e)).toMatchObject({
      spreadsheet: true,
      ynab4: false,
      actual: false,
    });
  });

  it('names an Actual export for what it is when it is picked as a YNAB file', async () => {
    const actualText = new TextDecoder().decode(await buildZip());
    let caught: unknown;
    try {
      parseNynab(actualText);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(NotNynabError);
    expect(caught).toMatchObject({ spreadsheet: false, actual: true, message: NOT_YNAB_BUT_ACTUAL });
    expect((caught as Error).message).toMatch(/Actual Budget export/);
    expect((caught as Error).message).not.toMatch(/spreadsheet export/);

    const ynabText = new TextDecoder().decode(
      await writeZip([
        {
          name: 'Plan.csv',
          data: new TextEncoder().encode('"Month","Category Group/Category"'),
          modified: new Date(2026, 0, 1),
        },
        {
          name: 'Register.csv',
          data: new TextEncoder().encode('"Account","Flag","Date"'),
          modified: new Date(2026, 0, 1),
        },
      ]),
    );
    let spreadsheet: unknown;
    try {
      parseNynab(ynabText);
    } catch (e) {
      spreadsheet = e;
    }
    expect(spreadsheet).toBeInstanceOf(NotNynabError);
    expect(spreadsheet).toMatchObject({ spreadsheet: true, actual: false });
    expect((spreadsheet as Error).message).toMatch(/spreadsheet export/);
  });
});

describe('an Actual export with a transaction that has no id', () => {
  const withRow = (row: Record<string, string | number | null>) =>
    buildZip({
      change: (db) =>
        insert(db, 'transactions', {
          id: null,
          acct: 'acct-checking',
          date: 20260128,
          amount: -700,
          cleared: 1,
          ...row,
        }),
    });

  it('is refused, since Actual counts its money', async () => {
    for (const id of [null, '']) {
      const failure = await parseActualExport(await withRow({ id })).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(NotActualError);
      expect((failure as Error).message).toMatch(/a transaction on 2026-01-28 has no id.*Export it from Actual again/);
    }
  });

  it('is read when Actual doesn’t count it either: deleted, or in a deleted account', async () => {
    const sound = (await parseActualExport(await buildZip())).transactions.length;
    const left: Record<string, string | number>[] = [{ tombstone: 1 }, { acct: 'acct-gone' }];
    for (const row of left) expect((await parseActualExport(await withRow(row))).transactions).toHaveLength(sound);
  });
});

describe('an Actual export that repeats a transaction’s id', () => {
  type Values = Record<string, string | number | null>;
  /** The made-up export with `rows` added to its transactions, whose table doesn't hold ids to one each, as a damaged file's. */
  const withRows = (...rows: Values[]) =>
    buildZip({
      change: (db) => {
        db.exec(`CREATE TABLE loose AS SELECT * FROM transactions;
          DROP TABLE transactions;
          ALTER TABLE loose RENAME TO transactions;`);
        for (const row of rows)
          insert(db, 'transactions', { acct: 'acct-checking', date: 20260128, amount: -700, cleared: 1, ...row });
      },
    });
  const DAMAGED = /export is damaged: .* same id.*Export it from Actual again/;
  const refused = async (...rows: Values[]) => {
    const failure = await parseActualExport(await withRows(...rows)).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(NotActualError);
    expect((failure as Error).message).toMatch(DAMAGED);
  };
  const idsRead = async (zip: Uint8Array) =>
    (await parseActualExport(zip)).transactions.flatMap((t) => [t.id, ...t.splits.map((s) => s.id)]);

  it('is refused when two transactions share one, or a transaction and a split line, or two lines', async () => {
    await refused({ id: 't-rent' });
    await refused({ id: 't-split-1' });
    await refused({ id: 't-split-1', parent_id: 't-splitx', isChild: 1 });
  });

  it('is refused when only one of the two is deleted, since either may be the true one', async () => {
    await refused({ id: 't-rent', tombstone: 1 });
    await refused({ id: 't-split-1', tombstone: 1 });
  });

  it('is refused when a transfer’s other side is one of two deleted ones, in different accounts', async () => {
    await refused(
      { id: 't-lost', transferred_id: 't-twice' },
      { id: 't-twice', acct: 'acct-savings', tombstone: 1 },
      { id: 't-twice', acct: 'acct-card', tombstone: 1 },
    );
  });

  it('is read when the repeated ones are all left out', async () => {
    const sound = await idsRead(await buildZip());
    const left = await withRows(
      { id: 't-gone', tombstone: 1 },
      { id: 't-orphan', parent_id: 'missing-parent', isChild: 1 },
      { id: 't-away', acct: 'acct-gone' },
      { id: 't-away', acct: 'acct-gone' },
    );
    expect(await idsRead(left)).toEqual(sound);
  });

  it('is not one with several rows that have no id, which SQLite allows: they are read, and link to nothing', async () => {
    const zip = await buildZip({
      change: (db) => {
        const line = { id: null, acct: 'acct-checking', date: 20260120, parent_id: 't-split', isChild: 1, cleared: 1 };
        insert(db, 'transactions', { ...line, amount: -40, category: 'cat-rent', notes: 'No id A' });
        insert(db, 'transactions', { ...line, amount: 40, category: 'cat-groceries', notes: 'No id B' });
      },
    });
    const parsed = await parseActualExport(zip);
    const split = parsed.transactions.find((t) => t.id === 't-split');
    expect(split?.splits.filter((s) => s.id === '').map((s) => [s.amount, s.memo, s.transferId])).toEqual([
      [-40, 'No id A', null],
      [40, 'No id B', null],
    ]);
    const today = '2026-02-10';
    const formats = { currencyLocale: 'en_US', dateLocale: 'en_US' };
    const { entities, report } = nynabToBudget(actualToNynab(parsed, today), formats, today);
    expect(report.problems).toEqual([]);
    const lines = [...entities.values()].flatMap(
      (e) => (e.subTransactions ?? []) as { entityId: string; memo: string }[],
    );
    const added = lines.filter((l) => l.memo?.startsWith('No id'));
    expect(added.map((l) => l.memo)).toEqual(['No id A', 'No id B']);
    expect(new Set(added.map((l) => l.entityId)).size).toBe(2);
  });
});
