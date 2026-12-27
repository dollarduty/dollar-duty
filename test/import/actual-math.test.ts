// Actual's month figures worked out from its export (src/engine/import/actual-math.ts), against the figures Actual itself
// gave for the same budget (test/fixtures/actual, made with Actual's own code by make.mjs).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseActualExport } from '../../src/engine/import';
import { actualMonths } from '../../src/engine/import/actual-math';

const at = (file: string) => new URL(`../fixtures/actual/${file}`, import.meta.url);
const TODAY = '2026-12-22';

describe('Actual’s month figures', () => {
  it('come to Actual’s own To Budget and category balances, every month', async () => {
    const src = await parseActualExport(new Uint8Array(readFileSync(at('envelope.zip'))));
    const theirs = JSON.parse(readFileSync(at('envelope.json'), 'utf8')).months as {
      month: string;
      toBudget: number;
      forNextMonth: number;
      categories: Record<string, [number, number, number]>;
    }[];
    const ours = actualMonths(src, TODAY, theirs.at(-1)?.month ?? '');
    expect(ours.map((m) => m.month)).toEqual(theirs.map((m) => m.month));
    expect(ours.map((m) => [m.month, m.toBudget, m.heldByHand])).toEqual(
      theirs.map((m) => [m.month, m.toBudget, m.forNextMonth]),
    );
    for (const [i, m] of theirs.entries()) {
      const mine = Object.fromEntries(
        [...(ours[i]?.categories ?? [])].map(([id, c]) => [id, [c.budgeted, c.activity, c.balance]]),
      );
      expect(mine, m.month).toEqual(m.categories);
    }
    // The case the fixture is for: money held by hand, income held, and overspending kept and not.
    expect(theirs.some((m) => m.forNextMonth)).toBe(true);
    expect(ours.some((m) => m.heldIncome.size)).toBe(true);
    expect(ours.some((m) => [...m.categories.values()].some((c) => c.balance < 0 && c.carryover))).toBe(true);
    expect(ours.some((m) => [...m.categories.values()].some((c) => c.balance < 0 && !c.carryover))).toBe(true);
  });
});
