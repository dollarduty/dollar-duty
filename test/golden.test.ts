// The replay of the goldens YNAB 4 desktop made (test/fixtures/golden). Plain Vitest, on any machine:
// nothing here runs YNAB 4, starts AIR or reads a Mac-only path.
//
// For each case:
//   1. desktop's numbers: Dollar Duty's screens for the input (+ after/, what desktop wrote) against expected.json, through
//      the comparer the goldens were made with (compareResult), judged at the month the case fixes;
//   2. desktop's CSV export: the same folder against expected.csv and expected-register.csv, through math-judge's own
//      parser and comparisons (judgeMathText);
//   3. the sync direction, for cases with phoneWrites: Dollar Duty makes the writes through its own app API, the protocol
//      validator watches every file it writes, and the state it reaches must be the state desktop reached (after/).
// Each kind has a control below: a changed cent, a dropped row/entity and swapped ids must make the check fail, or the
// check proves nothing.

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addMonths } from '../src/engine/core/math';
import type { Entity } from '../src/engine/sync';
import {
  type Expected,
  type GoldenCase,
  compareSyncStates,
  copyInput,
  cases,
  entitiesOf,
  newTemp,
  overlayAfter,
  overlayBefore,
  readCsv,
  readExpected,
  runPhoneWrites,
} from '../harness/golden-cases';
import { judgeMathText, parseCsv, parseMoney, parseMonth } from '../harness/math-judge';
import { compareResult } from '../harness/oracle-compare';

const golden = cases();
const byName = (name: string): GoldenCase => {
  const c = cases().find((x) => x.name === name);
  if (!c) throw new Error(`the golden ${name} is missing: restore test/fixtures/golden from git`);
  return c;
};

/** The case's input with desktop's after/ overlaid: the folder desktop saved. */
function folderOf(c: GoldenCase): string {
  const folder = join(newTemp(`${c.name}-replay`), 'budget.ynab4');
  copyInput(c, folder);
  overlayAfter(c, folder);
  return folder;
}

/**
 * A known-bad case asserts that the check still fails: a fix must be noticed, not silently absorbed. `knownBad` marks the
 * check the case found a bug in: the sync state for a case with phoneWrites (the numbers can still agree), the numbers
 * and CSV for a case without it.
 */
function expectOutcome(c: GoldenCase, problems: string[], check: 'numbers' | 'csv' | 'sync') {
  const knownBad = c.knownBad && (c.phoneWrites ? check === 'sync' : check !== 'sync');
  if (knownBad) {
    expect(
      problems,
      `knownBad "${c.knownBad}" no longer fails; if Dollar Duty was fixed, remove knownBad from case.json`,
    ).not.toEqual([]);
  } else {
    expect(problems).toEqual([]);
  }
}

const HEX64 = /^[0-9a-f]{64}$/;
function expectProvenance(c: GoldenCase) {
  expect(c.madeBy.commit, 'madeBy.commit').toMatch(/^[0-9a-f]{7,40}$/);
  expect(c.madeBy.date, 'madeBy.date').toMatch(/^\d{4}-\d{2}-\d{2}$/);
  for (const k of ['oracleSha256', 'ynab4Sha256', 'flexSha256'] as const)
    expect(c.madeBy[k], `madeBy.${k}`).toMatch(HEX64);
}

/** The sync run is the same for its own test and its controls: do it once. */
type SyncState = { mine: Map<string, Entity>; theirs: Map<string, Entity> };
const syncRuns = new Map<string, Promise<SyncState>>();
function syncState(c: GoldenCase): Promise<SyncState> {
  let run = syncRuns.get(c.name);
  if (!run) {
    run = (async () => {
      const work = join(newTemp(`${c.name}-sync`), 'budget.ynab4');
      copyInput(c, work);
      // A conflict case starts from the folder desktop already edited (before/); the rest start from the input.
      overlayBefore(c, work);
      await runPhoneWrites(work, c.phoneWrites!, { today: c.today });
      const mine = await entitiesOf(work, 'phone');
      const theirs = await entitiesOf(folderOf(c), 'desktop');
      return { mine, theirs };
    })();
    syncRuns.set(c.name, run);
  }
  return run;
}

/** A JSON copy of a case's expected numbers, for a control to mutate. */
const copyExpected = (e: Expected): Expected => JSON.parse(JSON.stringify(e)) as Expected;

describe('the goldens desktop made', () => {
  it('there is at least one, and every case says which desktop made it', () => {
    expect(golden.length).toBeGreaterThan(0);
    for (const c of golden) expectProvenance(c);
  });

  for (const c of golden) {
    // Hidden categories and other rows with money make each of the three checks below worthwhile for these cases.
    it(`${c.name}: desktop's numbers are what Dollar Duty computes`, async () => {
      const expected = readExpected(c);
      expect(expected.clean).toBe(true);
      expect(expected.desktopErrors).toEqual([]);
      const r = await compareResult(folderOf(c), expected.result, c.month);
      expect(r.cells, 'the case judged no numbers at all').toBeGreaterThan(0);
      expectOutcome(c, r.problems, 'numbers');
    });

    it(`${c.name}: desktop's CSV export is what Dollar Duty computes`, async () => {
      const csv = readCsv(c);
      const r = await judgeMathText(folderOf(c), csv.budget, csv.register, c.month);
      expect(r.cells + r.accountsChecked, 'the case judged no CSV cell at all').toBeGreaterThan(0);
      expectOutcome(c, r.problems, 'csv');
    });

    if (c.phoneWrites) {
      it(`${c.name}: Dollar Duty's writes pass the validator and reach the state desktop reached`, async () => {
        const { mine, theirs } = await syncState(c);
        const r = compareSyncStates(mine, theirs);
        expect(r.entities).toBeGreaterThan(0);
        expectOutcome(c, r.problems, 'sync');
      });
    }
  }
});

// ---------------------------------------------------------------------------------------------
// Controls: each check must fail on a copy that is wrong by one cent, one entity or two swapped ids.

const TWO = byName('two-fixture');
const SYNC = byName('two-sync');

const monthsWindow = (c: GoldenCase) => ({ first: addMonths(c.month, -47), last: addMonths(c.month, 12) });

type Row = { id?: string | null; name: string | null; budgeted: number; spent: number; balance: number };
const cents = (n: unknown) => Math.round(Number(n ?? 0) * 100);

/** A desktop row with money in it, by position, for a control to change in a copy. */
function rowWithMoney(
  c: GoldenCase,
  field: 'budgeted' | 'spent' | 'balance' = 'budgeted',
): { expected: Expected; mi: number; ri: number } {
  const expected = readExpected(c);
  for (let mi = 0; mi < expected.result.months.length; mi++) {
    const rows = expected.result.months[mi].categories as Row[];
    for (let ri = 0; ri < rows.length; ri++) if (cents(rows[ri][field])) return { expected, mi, ri };
  }
  throw new Error(`${c.name}: no row with a non-zero ${field} to change`);
}

const rowsOf = (e: Expected, mi: number) => e.result.months[mi].categories as Row[];

describe('the golden checks can fail', () => {
  it('numbers: one changed cent in expected.json is caught', async () => {
    const { expected, mi, ri } = rowWithMoney(TWO);
    const changed = copyExpected(expected);
    rowsOf(changed, mi)[ri].budgeted += 0.01;
    const r = await compareResult(folderOf(TWO), changed.result, TWO.month);
    expect(r.problems.some((p) => /Budgeted/.test(p))).toBe(true);
  });

  it('numbers: one dropped row in expected.json is caught', async () => {
    const { expected, mi, ri } = rowWithMoney(TWO);
    const changed = copyExpected(expected);
    rowsOf(changed, mi).splice(ri, 1);
    const r = await compareResult(folderOf(TWO), changed.result, TWO.month);
    expect(r.problems.length).toBeGreaterThan(0);
  });

  it('numbers: two swapped category ids in expected.json are caught', async () => {
    const { expected, mi } = rowWithMoney(TWO);
    const changed = copyExpected(expected);
    const rows = rowsOf(changed, mi);
    const a = rows.find((x, i) =>
      rows
        .slice(i + 1)
        .some(
          (y) =>
            (y.id ?? y.name) !== (x.id ?? x.name) &&
            (cents(y.budgeted) !== cents(x.budgeted) ||
              cents(y.spent) !== cents(x.spent) ||
              cents(y.balance) !== cents(x.balance)),
        ),
    );
    const b = rows.find(
      (y) =>
        (y.id ?? y.name) !== (a?.id ?? a?.name) &&
        (cents(y.budgeted) !== cents(a?.budgeted) ||
          cents(y.spent) !== cents(a?.spent) ||
          cents(y.balance) !== cents(a?.balance)),
    );
    expect(a, 'no two rows with different numbers to swap').toBeDefined();
    [a!.id, b!.id] = [b!.id, a!.id];
    const r = await compareResult(folderOf(TWO), changed.result, TWO.month);
    expect(r.problems.length).toBeGreaterThan(0);
  });

  it('CSV: one changed cent in expected.csv is caught', async () => {
    const csv = readCsv(TWO);
    const rows = parseCsv(csv.budget);
    const header = rows[0];
    const [cMonth, cBud] = ['Month', 'Budgeted'].map((h) => header.findIndex((x) => x.trim() === h));
    const { first, last } = monthsWindow(TWO);
    const at = rows.findIndex(
      (r, i) =>
        i > 0 &&
        parseMonth(r[cMonth] ?? '') &&
        parseMonth(r[cMonth])! >= first &&
        parseMonth(r[cMonth])! <= last &&
        parseMoney(r[cBud] ?? '') !== 0,
    );
    expect(at, 'no Budgeted cell in a shown month to change').toBeGreaterThan(0);
    rows[at][cBud] = ((parseMoney(rows[at][cBud]) + 1) / 100).toFixed(2);
    const text = rows.map((r) => r.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\n');
    const r = await judgeMathText(folderOf(TWO), text, csv.register, TWO.month);
    expect(r.problems.length).toBeGreaterThan(0);
  });

  it('CSV: one dropped transaction in expected-register.csv is caught', async () => {
    const csv = readCsv(TWO);
    const rows = parseCsv(csv.register);
    const h = rows[0];
    const [cOut, cIn] = ['Outflow', 'Inflow'].map((x) => h.findIndex((c) => c.trim() === x));
    const at = rows.findIndex((r, i) => i > 0 && (parseMoney(r[cOut] ?? '') !== 0 || parseMoney(r[cIn] ?? '') !== 0));
    expect(at, 'no transaction with money to drop').toBeGreaterThan(0);
    rows.splice(at, 1);
    const text = rows.map((r) => r.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\n');
    const r = await judgeMathText(folderOf(TWO), csv.budget, text, TWO.month);
    expect(r.problems.length).toBeGreaterThan(0);
  });

  it("sync: one changed cent in desktop's state is caught", async () => {
    const { mine, theirs } = await syncState(SYNC);
    const changed = new Map(theirs);
    const txn = [...changed.values()].find(
      (e) => e.entityType === 'transaction' && typeof e.amount === 'number' && !e.isTombstone,
    )!;
    changed.set(txn.entityId, { ...txn, amount: Math.round((Number(txn.amount) + 0.01) * 100) / 100 });
    const r = compareSyncStates(mine, changed);
    expect(r.problems.length).toBeGreaterThan(0);
  });

  it("sync: one dropped entity in desktop's state is caught", async () => {
    const { mine, theirs } = await syncState(SYNC);
    const changed = new Map(theirs);
    const txn = [...changed.values()].find((e) => e.entityType === 'transaction' && !e.isTombstone)!;
    changed.delete(txn.entityId);
    const r = compareSyncStates(mine, changed);
    expect(r.problems.length).toBeGreaterThan(0);
  });

  it("sync: two swapped entity ids in desktop's state are caught", async () => {
    const { mine, theirs } = await syncState(SYNC);
    const [a, b] = [...theirs.values()].filter((e) => e.entityType === 'transaction' && !e.isTombstone);
    const changed = new Map(theirs);
    changed.delete(a.entityId);
    changed.delete(b.entityId);
    changed.set(a.entityId, { ...b, entityId: a.entityId });
    changed.set(b.entityId, { ...a, entityId: b.entityId });
    const r = compareSyncStates(mine, changed);
    expect(r.problems.length).toBeGreaterThan(0);
  });
});
