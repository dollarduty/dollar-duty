// The number judge itself (test/harness/oracle-compare.ts): it must compare each of desktop's rows with the same row on
// the phone. Two categories may share a name (one under each of two master categories); matching by name then compares
// the wrong rows, and a judge that compares the wrong rows can pass while a number is wrong.
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareWithOracle } from './oracle-compare';
import { thisMonth } from '../support/clock';
import { readBudget } from '../../src/engine/budget/view/view';
import { type Entity, openFolder } from '../../src/engine/sync';
import { nodeIO } from './node-io';

const FIXTURE = join(__dirname, '..', 'fixtures', 'Two~D293CE43.ynab4');

/** A copy of the fixture where two categories under different master categories have the same name. */
async function sameNames() {
  const dir = join(mkdtempSync(join(tmpdir(), 'oracle-compare-')), 'Two~D293CE43.ynab4');
  cpSync(FIXTURE, dir, { recursive: true });
  const data = readdirSync(dir).find((f) => f.startsWith('data'))!;
  const full = readdirSync(join(dir, data))
    .map((d) => join(dir, data, d, 'Budget.yfull'))
    .filter((p) => {
      try {
        return !!readFileSync(p);
      } catch {
        return false;
      }
    });
  const loaded = await openFolder(nodeIO, dir, { as: 'phone' });
  const shown = readBudget(loaded.entities, undefined, undefined, thisMonth());
  // Two categories under different masters with different amounts budgeted in some month.
  let pick: { month: (typeof shown.months)[number]; a: Entity; b: Entity } | null = null;
  const cats = [...loaded.entities.values()].filter((e) => e.entityType === 'category' && !e.isTombstone);
  for (const month of shown.months) {
    for (const a of cats)
      for (const b of cats) {
        const [ra, rb] = [month.categories[a.entityId], month.categories[b.entityId]];
        if (!pick && ra && rb && a.masterCategoryId !== b.masterCategoryId && ra[0] !== rb[0]) pick = { month, a, b };
      }
  }
  if (!pick) throw new Error('the fixture has no two categories to tell apart');
  const { month, a, b } = pick;
  for (const p of full)
    writeFileSync(
      p,
      readFileSync(p, 'utf8')
        .split(`"name": "${b.name}"`)
        .join(`"name": "${a.name}"`)
        .split(`"name":"${b.name}"`)
        .join(`"name":"${a.name}"`),
    );
  return { dir, month, a, b };
}

const report = (month: string, rows: { id?: string; name: string; budgeted: number }[]) => ({
  accounts: [],
  months: [
    {
      month: `Wed ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(month.slice(5)) - 1]} 1 ${month.slice(0, 4)}`,
      available: 0,
      categories: rows.map((r) => ({ ...r, spent: 0, balance: 0 })),
    },
  ],
});

describe('the number judge', () => {
  it('compares rows by the id desktop reports, so a wrong number under a shared name is caught on its own row', async () => {
    const { dir, month, a, b } = await sameNames();
    const [budA, budB] = [month.categories[a.entityId][0], month.categories[b.entityId][0]];
    const wrong = await compareWithOracle(
      dir,
      report(month.month, [
        { id: a.entityId, name: String(a.name), budgeted: budA },
        { id: b.entityId, name: String(a.name), budgeted: budB + 1 },
      ]),
    );
    expect(wrong.problems.filter((p) => p.includes('Budgeted'))).toEqual([
      expect.stringContaining(`desktop ${budB + 1}`),
    ]);
  });

  it("takes desktop's built-in uncategorised row for the phone's", async () => {
    const { dir, month } = await sameNames();
    const result = await compareWithOracle(
      dir,
      report(month.month, [{ id: 'Category/__UncategorizedSub__', name: '', budgeted: 5 }]),
    );
    expect(result.problems.filter((p) => p.includes('Uncategorized') || p.includes('Budgeted'))).toEqual([
      expect.stringMatching(/Budgeted: desktop 5, Dollar Duty 0/),
    ]);
  });

  it("refuses to judge a row by a name two categories share when desktop's report has no ids", async () => {
    const { dir, month, a } = await sameNames();
    const result = await compareWithOracle(
      dir,
      report(month.month, [{ name: String(a.name), budgeted: month.categories[a.entityId][0] }]),
    );
    expect(result.problems).toEqual(expect.arrayContaining([expect.stringMatching(/more than one category is named/)]));
  });
});
