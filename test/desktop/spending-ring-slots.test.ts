// The Spending ring's colours follow their rows, never their rank: a row that stays among the largest keeps its colour
// when the months change and the order shuffles, a newcomer takes the lowest colour free, and a new lens starts afresh.
import { describe, expect, it } from 'vitest';
import { roundedArc, type SlotMemory, slotsFor } from '../../src/desktop/reports/SpendingRing';

describe('slotsFor', () => {
  it('gives the largest rows colours 1 to 7 in rank order at first', () => {
    const memory: SlotMemory = { current: null };
    const slots = slotsFor(memory, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], 'category:');
    expect(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k) => slots.get(k))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(slots.has('h')).toBe(false);
  });

  it('keeps a row its colour when the ranks change', () => {
    const memory: SlotMemory = { current: null };
    slotsFor(memory, ['a', 'b', 'c'], 'category:');
    const next = slotsFor(memory, ['c', 'x', 'a'], 'category:');
    expect(next.get('a')).toBe(1);
    expect(next.get('c')).toBe(3);
    // b left; x takes the lowest colour free.
    expect(next.get('x')).toBe(2);
  });

  it('is the same when drawn twice', () => {
    const memory: SlotMemory = { current: null };
    const once = slotsFor(memory, ['a', 'b', 'c'], 'group:');
    const twice = slotsFor(memory, ['a', 'b', 'c'], 'group:');
    expect([...twice]).toEqual([...once]);
  });

  it('starts afresh in a new scope', () => {
    const memory: SlotMemory = { current: null };
    slotsFor(memory, ['a', 'b'], 'category:');
    const next = slotsFor(memory, ['b', 'a'], 'group:');
    expect(next.get('b')).toBe(1);
  });
});

describe('roundedArc', () => {
  it('draws one row that is all of it as a whole band', () => {
    const d = roundedArc(100, 100, 90, 60, -Math.PI / 2, (3 * Math.PI) / 2);
    expect(d.match(/M /g)).toHaveLength(2);
  });

  it('leaves a gap as wide at the outer edge as at the inner one, not a tapered wedge', () => {
    // The corners are the Q control points: outer start, outer end, inner end, inner start.
    const corners = (d: string) =>
      [...d.matchAll(/Q (-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    const split = Math.PI / 3;
    const a = corners(roundedArc(100, 100, 90, 60, 0, split));
    const b = corners(roundedArc(100, 100, 90, 60, split, Math.PI));
    const gap = (p: readonly [number, number], q: readonly [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    const outer = gap(a[1], b[0]);
    const inner = gap(a[2], b[3]);
    expect(outer).toBeCloseTo(2, 1);
    expect(inner).toBeCloseTo(outer, 1);
  });
});
