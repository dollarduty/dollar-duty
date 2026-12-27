// Import Transactions as both views step through it (src/engine/edit/file-import.ts), on an open budget: made-up files
// into the example plan.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenBudget, Problem } from '../../src/engine/budget/session';
import { createFileImport, type FileAccount, readFiles } from '../../src/engine/edit';
import { importSource, parseNynab } from '../../src/engine/import';
import { MemoryIO } from '../../src/engine/sync';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
type Row = [date: string, amount: string, payee: string];

const read = (name: string, text: string): FileAccount => {
  const { accounts, problems } = readFiles([{ name, bytes: new TextEncoder().encode(text) }], 2);
  expect(problems).toEqual([]);
  return accounts[0];
};
/** A file that doesn't name its account. */
const qif = (name: string, ...rows: Row[]) =>
  read(name, `!Type:Bank\n${rows.map(([d, t, p]) => `D${d}\nT${t}\nP${p}\n^\n`).join('')}`);
/** A file that names its account, dates as yyyymmdd. */
const ofx = (name: string, account: string, ...rows: Row[]) =>
  read(
    name,
    `OFXHEADER:100\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>000<ACCTID>${account}<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST>${rows
      .map(
        ([d, t, p]) =>
          `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>${d}<TRNAMT>${t}<FITID>${account}-${d}-${t}<NAME>${p}</STMTTRN>`,
      )
      .join('')}</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`,
  );

const PROBLEM: Problem = { kind: 'not-saved', reason: 'storage is full' };

let budget: ReturnType<typeof createBudget>;
let open: OpenBudget;
let main: string;
let other: string;
let kept: Map<string, string>;
let imported: string[];

beforeEach(async () => {
  const store = new MemoryIO();
  const origin = new Origin(store);
  origin.now = new Date(2026, 10, 21, 12).getTime();
  budget = createBudget(origin.tab(store));
  const plan = parseNynab(readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8'));
  await budget.open(await budget.importBudget(importSource({ name: 'Example', budget: plan, formats: FORMATS })));
  open = budget.opened();
  [main, other] = open
    .view()
    .accounts.filter((a) => a.onBudget)
    .map((a) => a.id);
  kept = new Map();
  imported = [];
});

const start = (files: FileAccount[], over: Partial<OpenBudget> = {}) =>
  createFileImport(files, {
    budget: { ...open, ...over },
    watch: budget.watch,
    store: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) },
    fallback: () => main,
    onImported: (file) => void imported.push(file.fileName),
  });
const step = (model: ReturnType<typeof start>) => {
  const { step } = model.get();
  if (!step) throw new Error('no file is being asked about');
  return step;
};
const kinds = (model: ReturnType<typeof start>) => step(model).rows.map((r) => r.outcome.kind);
const nameOf = (id: string) => open.view().accounts.find((a) => a.id === id)?.name;
/** Who the accounts' newest transactions are with. */
const payees = () => open.view().accounts.flatMap((a) => a.transactions.map((t) => t.payee));

describe('importing files in turn', () => {
  it('takes each file, imports or skips it, and ends with the results', () => {
    const model = start([
      qif('one.qif', ['11/20/2026', '-12.34', 'Corner Bakery'], ['11/19/2026', '-3.21', 'Kiosk']),
      qif('two.qif', ['11/20/2026', '-55.55', 'Never Imported']),
      qif('three.qif', ['11/20/2026', '-7.77', 'Bike Shop']),
    ]);
    expect(step(model)).toMatchObject({ number: 1, of: 3, target: main, count: 2, ready: true, unreadable: false });
    model.importFile();
    expect(step(model)).toMatchObject({ number: 2, target: main, count: 1 });

    model.setTarget('');
    expect(step(model)).toMatchObject({ target: '', rows: [], count: 0, ready: false, unreadable: false });
    model.importFile();
    expect(step(model).number).toBe(2);
    model.skip();
    // What was chosen for one file is not carried to the next.
    expect(step(model)).toMatchObject({ number: 3, target: main });
    model.setTarget(other);
    model.importFile();

    const { step: last, results } = model.get();
    expect(last).toBeNull();
    expect(results.map((r) => [r.into, r.lines[0]])).toEqual([
      [nameOf(main), '2 transactions have been imported.'],
      [null, undefined],
      [nameOf(other), '1 transaction has been imported.'],
    ]);
    expect(imported).toEqual(['one.qif', 'three.qif']);
    expect(payees()).toEqual(expect.arrayContaining(['Corner Bakery', 'Kiosk', 'Bike Shop']));
    expect(payees()).not.toContain('Never Imported');
  });

  it('shows the results at once when no file could be read', () => {
    expect(start([]).get()).toEqual({ step: null, problem: null, results: [] });
  });

  it('starts in the account the bank’s account went into last, and else in the fallback', () => {
    const file = (day: string) => ofx(`${day}.ofx`, '999000111', [day, '-4.56', 'Tea House']);
    const model = start([file('20261118'), file('20261119')]);
    expect(step(model).target).toBe(main);
    model.setTarget(other);
    model.importFile();
    expect(step(model).target).toBe(other);
    expect(step(start([file('20261120')])).target).toBe(other);
    expect(step(start([ofx('b.ofx', '222', ['20261120', '-1.00', 'Tea House'])])).target).toBe(main);
  });

  it('remembers nothing of a skipped file', () => {
    const model = start([ofx('a.ofx', '999000111', ['20261118', '-4.56', 'Tea House'])]);
    model.setTarget('');
    model.skip();
    expect(kept.size).toBe(0);
    expect(imported).toEqual([]);
  });
});

describe('the choices', () => {
  it('reads the dates in the order chosen, starting with the budget’s', () => {
    const model = start([qif('a.qif', ['10/11/2026', '-12.34', 'Corner Bakery'])]);
    expect(step(model).choices.order).toBe('MDY');
    expect(step(model).rows[0].row.date).toBe('2026-10-11');
    model.setChoices({ order: 'DMY' });
    expect(step(model).rows[0].row.date).toBe('2026-11-10');
    expect(step(model).choices).toMatchObject({ order: 'DMY', memos: true, swap: false });
  });

  it('imports nothing while a date can’t be read', () => {
    const model = start([qif('a.qif', ['11/20/2026', '-12.34', 'Corner Bakery'])]);
    model.setChoices({ order: 'DMY' });
    expect(step(model)).toMatchObject({ unreadable: true, ready: false, rows: [], count: 0 });
    model.importFile();
    expect(model.get().results).toEqual([]);
    expect(payees()).not.toContain('Corner Bakery');
  });

  it('counts the rows before the account’s start, included or not', () => {
    const model = start([qif('a.qif', ['01/02/2001', '-1.00', 'Long Ago'], ['11/20/2026', '-12.34', 'Corner Bakery'])]);
    expect(step(model)).toMatchObject({ beforeStart: 1, count: 2 });
    model.setChoices({ includeBeforeStart: false });
    expect(step(model)).toMatchObject({ beforeStart: 1, count: 1 });
    expect(kinds(model)).toContain('before-start');
    model.importFile();
    expect(payees()).not.toContain('Long Ago');
  });
});

describe('saving', () => {
  const file = () => ofx('a.ofx', '999000111', ['20261118', '-4.56', 'Tea House']);

  it('stays on a file with new rows that can’t be saved, until it can', () => {
    const change = vi.fn<OpenBudget['change']>(() => ({ saved: false, problem: PROBLEM }));
    const model = start([file()], { change });
    model.importFile();
    expect(model.get()).toMatchObject({ problem: PROBLEM, results: [], step: { number: 1 } });
    expect(kept.size).toBe(0);
    expect(imported).toEqual([]);
    change.mockImplementation(open.change);
    model.importFile();
    expect(model.get()).toMatchObject({ problem: null, step: null, results: [{ into: nameOf(main) }] });
  });

  it('counts a refused save as a result when nothing in the file was new', () => {
    start([file()]).importFile();
    imported = [];
    const model = start([file()], { change: () => ({ saved: false, problem: PROBLEM }) });
    expect(kinds(model)).toEqual(['already']);
    model.importFile();
    expect(model.get()).toMatchObject({
      problem: null,
      step: null,
      results: [
        { undo: null, lines: ['0 transactions have been imported.', '1 was skipped: it was imported before.'] },
      ],
    });
    expect(imported).toEqual(['a.ofx']);
  });

  it('gives each import the Undo of its own receipt', () => {
    const model = start([
      qif('one.qif', ['11/20/2026', '-12.34', 'Corner Bakery']),
      qif('two.qif', ['11/20/2026', '-7.77', 'Bike Shop']),
    ]);
    const entries: (string | undefined)[] = [];
    budget.receipts((r) => void (r.kind === 'recorded' && entries.push(r.entry)));
    model.importFile();
    model.importFile();
    const { results } = model.get();
    expect(results.map((r) => r.undo)).toEqual(entries);
    expect(new Set(entries).size).toBe(2);

    model.undo(results[1]);
    expect(payees()).toContain('Corner Bakery');
    expect(payees()).not.toContain('Bike Shop');
    expect(model.get().results).toEqual([results[0], { ...results[1], undo: null, lines: ['Import undone.'] }]);
  });
});

describe('the budget changing underneath', () => {
  const file = () => ofx('a.ofx', '999000111', ['20261118', '-4.56', 'Tea House']);

  it('previews again, keeping what was chosen, and says so', () => {
    const model = start([file()]);
    model.setChoices({ memos: false });
    const heard = vi.fn();
    const stop = model.subscribe(heard);
    expect(kinds(model)).toEqual(['new']);
    expect(model.get()).toBe(model.get());
    start([file()]).importFile();
    expect(heard).toHaveBeenCalled();
    expect(kinds(model)).toEqual(['already']);
    expect(step(model)).toMatchObject({ target: main, count: 0, choices: { memos: false } });

    stop();
    heard.mockClear();
    model.setTarget(other);
    expect(heard).not.toHaveBeenCalled();
  });

  it('is told of its own import once, with the result there', () => {
    const model = start([file()]);
    const seen: number[] = [];
    model.subscribe(() => seen.push(model.get().results.length));
    model.importFile();
    expect(seen).toEqual([1]);
  });
});
