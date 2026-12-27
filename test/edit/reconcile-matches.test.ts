// Find matches: the uncleared transactions that close a reconcile's difference, the likeliest first.
import { describe, expect, it } from 'vitest';
import { MATCH_WORDS, reconcileMatches } from '../../src/engine/edit';

const row = (id: string, day: number, amount: number, more: object = {}) => ({
  id,
  date: `2025-11-${String(day).padStart(2, '0')}`,
  amount,
  cleared: false,
  reconciled: false,
  ...more,
});
const find = (rows: ReturnType<typeof row>[], difference: number, date = '2025-11-30', digits = 2) => {
  const found = reconcileMatches(rows, date, difference, digits);
  return { ...found, ids: found.matches.map((m) => m.map((r) => r.id).join('+')) };
};

describe('reconcile matches', () => {
  it('finds one row and a group, the fewest rows first, in whole cents', () => {
    const rows = [row('a', 1, -50), row('b', 2, -0.1), row('c', 3, -0.2), row('d', 4, -0.3), row('e', 5, -7)];
    expect(find(rows, -0.3).ids).toEqual(['d', 'c+b']);
  });

  it('puts everything up to a date first, by whole days only', () => {
    const rows = [
      row('a', 1, -10),
      row('b', 2, -20),
      row('c', 3, -30),
      row('d', 4, -60),
      row('e', 5, -7),
      row('f', 6, -9),
    ];
    expect(find(rows, -60).ids).toEqual(['c+b+a', 'd']);
    // The same rows on one day with another: not a day's end, so only an ordinary group.
    expect(
      find(
        [
          row('a', 1, -10),
          row('b', 2, -20),
          row('c', 3, -30),
          row('x', 3, -4),
          row('d', 4, -60),
          row('e', 5, -7),
          row('f', 6, -9),
        ],
        -60,
      ).ids[0],
    ).toBe('d');
  });

  it('finds all but a few, whatever the size', () => {
    const rows = Array.from({ length: 15 }, (_, i) => row(`r${i}`, i + 1, -(2 ** i) / 100));
    const total = rows.reduce((n, r) => n + r.amount, 0);
    const found = find(rows, total - rows[4].amount - rows[11].amount);
    expect(found.matches).toHaveLength(1);
    expect(found.matches[0]).toHaveLength(13);
  });

  it('prefers the older of two equal rows', () => {
    expect(find([row('new', 20, -12.48), row('mid', 9, -3), row('old', 5, -12.48)], -12.48).ids).toEqual([
      'old',
      'new',
    ]);
  });

  it('leaves out cleared, reconciled, zero and later rows', () => {
    const rows = [
      row('cleared', 1, -5, { cleared: true }),
      row('locked', 1, -5, { cleared: true, reconciled: true }),
      row('zero', 1, 0),
      row('ok', 2, -5),
      row('later', 20, -5),
    ];
    expect(find(rows, -5, '2025-11-10')).toMatchObject({ ids: ['ok'], tried: 1 });
    expect(find([rows[0]], -5)).toMatchObject({ ids: [], tried: 0 });
  });

  it('agrees with trying every combination', () => {
    let seed = 7;
    const next = () => (seed = (seed * 16807) % 2147483647);
    for (let round = 0; round < 40; round++) {
      const rows = Array.from({ length: 9 }, (_, i) => row(`r${i}`, i + 1, ((next() % 21) - 10) / 100)).filter(
        (r) => r.amount,
      );
      const target = (next() % 9) - 4 || 1;
      let count = 0;
      for (let mask = 1; mask < 1 << rows.length; mask++)
        if (Math.round(rows.reduce((n, r, i) => n + (mask & (1 << i) ? r.amount * 100 : 0), 0)) === target) count++;
      const found = find(rows, target / 100);
      expect(new Set(found.ids).size).toBe(found.ids.length);
      expect(found.matches.length).toBe(Math.min(count, 100));
      expect(found.more).toBe(count > 100);
      for (const m of found.matches) expect(Math.round(m.reduce((n, r) => n + r.amount * 100, 0))).toBe(target);
    }
  });

  it('answers fast on a long list and on many equal amounts, and says it was partial', () => {
    const long = Array.from({ length: 600 }, (_, i) => row(`r${i}`, (i % 28) + 1, -5));
    for (const rows of [long.slice(0, 25), long.slice(0, 400), long]) {
      const start = performance.now();
      const found = find(rows, -50);
      expect(performance.now() - start).toBeLessThan(3000);
      expect(found.matches).toHaveLength(100);
      expect(found).toMatchObject({ more: true, partial: rows.length > 25 });
    }
  });

  it('works in a currency with no cents, and words an empty answer', () => {
    expect(find([row('a', 1, -500), row('b', 2, -300)], -800, '2025-11-30', 0).ids).toEqual(['b+a']);
    expect(MATCH_WORDS.none({ partial: false, tried: 3 }, 'x')).toContain('No uncleared');
    expect(MATCH_WORDS.gap(-1)[1]).toContain('going out');
  });
});
