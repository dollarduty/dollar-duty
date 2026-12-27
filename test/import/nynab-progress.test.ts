// New YNAB conversion stays byte-for-byte what it was (test/fixtures/nynab/expected-conversion.json, made before the
// staged runner existed) while reporting stages and counts, giving the page turns, and stopping when cancelled.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  IMPORT_STAGE_LABEL,
  ImportCancelledError,
  type ImportProgress,
  nynabToBudget,
  nynabToBudgetStaged,
  parseNynab,
} from '../../src/engine/import';
import { serializeFull } from '../../src/engine/sync/model';

const DIR = join(__dirname, '../fixtures/nynab');
const FORMATS = { currencyLocale: 'en_US', dateLocale: 'en_US' };
const TODAY = '2026-11-21';
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const expected = JSON.parse(readFileSync(join(DIR, 'expected-conversion.json'), 'utf8')) as Record<
  string,
  Record<
    'ynab4' | 'nynab',
    {
      name: string;
      formats: unknown;
      knowledge: string;
      fullSha256: string;
      fullLength: number;
      targetsSha256: string;
      report: unknown;
    }
  >
>;
/** The plans with an output on record. dd-eval-plan.json has none: its loans' balances don't come out as YNAB's yet, so it is refused. */
const fixtures = Object.keys(expected).sort();
const sourceOf = (file: string) => parseNynab(readFileSync(join(DIR, file), 'utf8'));

describe('nYNAB import progress', () => {
  it('converts every fixture to the exact output it made before', () => {
    expect(fixtures.length).toBeGreaterThan(0);
    for (const file of fixtures) {
      for (const rules of ['ynab4', 'nynab'] as const) {
        const made = nynabToBudget(sourceOf(file), FORMATS, TODAY, rules);
        const full = serializeFull(made.entities, made.knowledge);
        const g = expected[file][rules];
        expect({
          name: made.name,
          formats: made.formats,
          knowledge: made.knowledge,
          fullSha256: sha(full),
          fullLength: full.length,
        }).toEqual({
          name: g.name,
          formats: g.formats,
          knowledge: g.knowledge,
          fullSha256: g.fullSha256,
          fullLength: g.fullLength,
        });
        expect(sha(JSON.stringify(made.targets))).toBe(g.targetsSha256);
        expect(made.report).toEqual(g.report);
      }
    }
  });

  it('reports accounts, categories, payees, transactions and months, ending each stage at its total', async () => {
    const source = sourceOf(fixtures[0]);
    const events: ImportProgress[] = [];
    let turns = 0;
    const made = await nynabToBudgetStaged(source, FORMATS, TODAY, 'nynab', {
      onProgress: (p) => events.push(p),
      yieldToMain: async () => {
        turns++;
      },
    });
    expect(turns).toBeGreaterThanOrEqual(5);
    expect(made.report.ok).toBe(true);
    const order = ['accounts', 'categories', 'payees', 'transactions', 'scheduled', 'months', 'checking'];
    const seen = [...new Set(events.map((e) => e.stage))];
    expect(seen).toEqual(order);
    for (const stage of order) {
      const mine = events.filter((e) => e.stage === stage);
      expect(mine[0].current, stage).toBe(0);
      if (stage === 'checking') continue;
      expect(mine[0].total, stage).toBeGreaterThan(0);
      expect(mine.at(-1)?.current, stage).toBe(mine[0].total);
    }
    expect(events[0].overallTotal).toBeGreaterThan(0);
    for (let i = 0; i < events.length; i++) {
      expect(events[i].overallCurrent, `overall at ${i}`).toBeLessThanOrEqual(events[i].overallTotal);
      if (i > 0)
        expect(events[i].overallCurrent, `monotonic at ${i}`).toBeGreaterThanOrEqual(events[i - 1].overallCurrent);
    }
    expect(events.at(-1)?.overallCurrent).toBe(events.at(-1)?.overallTotal);
    const tx = [...events].reverse().find((e) => e.stage === 'transactions') as ImportProgress;
    expect(tx.current).toBe(tx.total);
    expect(Object.values(IMPORT_STAGE_LABEL)).toContain('Importing monthly budgets');
  });

  it('gives the same converted budget as the synchronous call, byte for byte', async () => {
    for (const rules of ['ynab4', 'nynab'] as const) {
      const source = sourceOf(fixtures[0]);
      const sync = nynabToBudget(source, FORMATS, TODAY, rules);
      const staged = await nynabToBudgetStaged(source, FORMATS, TODAY, rules, { yieldToMain: async () => {} });
      expect(serializeFull(staged.entities, staged.knowledge)).toBe(serializeFull(sync.entities, sync.knowledge));
      expect(staged.report).toEqual(sync.report);
      expect(staged.targets).toEqual(sync.targets);
      expect(staged.name).toBe(sync.name);
      expect(staged.formats).toEqual(sync.formats);
      expect(staged.knowledge).toBe(sync.knowledge);
    }
  });

  it('cancels before writing anything when the signal stops it', async () => {
    const source = sourceOf(fixtures[0]);
    const abort = new AbortController();
    let progressCalls = 0;
    await expect(
      nynabToBudgetStaged(source, FORMATS, TODAY, 'nynab', {
        signal: abort.signal,
        onProgress: (p) => {
          progressCalls++;
          if (p.stage === 'transactions' && p.current === 0) abort.abort();
        },
        yieldToMain: async () => {},
      }),
    ).rejects.toBeInstanceOf(ImportCancelledError);
    expect(progressCalls).toBeGreaterThan(0);

    const already = new AbortController();
    already.abort();
    let after = 0;
    await expect(
      nynabToBudgetStaged(source, FORMATS, TODAY, 'nynab', {
        signal: already.signal,
        onProgress: () => {
          after++;
        },
        yieldToMain: async () => {},
      }),
    ).rejects.toBeInstanceOf(ImportCancelledError);
    expect(after).toBe(0);
  });
});
