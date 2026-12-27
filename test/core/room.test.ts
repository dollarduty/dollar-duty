import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { makeRoom } from '../../src/engine/core/room';

const MIN = -2147483648;
const MAX = 2147483647;

const freeAfter = (indexes: readonly number[], at: number) => (indexes[at + 1] ?? MAX) - indexes[at] - 1;
const movedAt = (before: readonly number[], after: readonly number[]) =>
  before.flatMap((x, i) => (x === after[i] ? [] : [i]));

function expectRoom(before: readonly number[], at: number): number[] {
  const input = [...before];
  const after = makeRoom(before, at)!;
  expect(before).toEqual(input);
  expect(after).not.toBeNull();
  expect(after).toHaveLength(before.length);
  after.forEach((x, i) => {
    expect(Number.isInteger(x) && x >= MIN && x <= MAX).toBe(true);
    if (i) expect(x).toBeGreaterThan(after[i - 1]);
  });
  expect(freeAfter(after, at)).toBeGreaterThanOrEqual(1);
  return after;
}

describe('making room', () => {
  it('moves nothing where a number is free already', () => {
    expect(expectRoom([1, 3], 0)).toEqual([1, 3]);
    expect(expectRoom([1, MAX - 2], 1)).toEqual([1, MAX - 2]);
  });

  it('moves one item when that is enough', () => {
    const before = [0, 100, 101, 102];
    const after = expectRoom(before, 1);
    expect(movedAt(before, after)).toEqual([1]);
    expect(freeAfter(after, 1)).toBeGreaterThanOrEqual(32);
  });

  it('moves items at the place and before it, not after, and leaves a wide gap when there is space', () => {
    const before = [0, 1, 2, 3, 4];
    const after = expectRoom(before, 2);
    expect(movedAt(before, after)).toEqual([0, 1, 2]);
    expect(freeAfter(after, 2)).toBeGreaterThan(1_000_000);
  });

  it('makes room at the end of a list that reached the highest number', () => {
    const before = [0, MAX - 1];
    expect(movedAt(before, expectRoom(before, 1))).toEqual([1]);
    expectRoom([0, MAX], 1);
    expectRoom([MAX], 0);
  });

  it('moves those after only when there is no room before', () => {
    const before = [MIN, MIN + 1, MIN + 2, MIN + 3, 500];
    const after = expectRoom(before, 1);
    expect(movedAt(before, after)).toEqual([2, 3]);
    expect(freeAfter(after, 1)).toBeGreaterThan(100);
    // One free number before is still room before.
    const tight = [MIN, MIN + 2, MIN + 3, MIN + 4];
    expect(movedAt(tight, expectRoom(tight, 2))).toEqual([1, 2]);
  });

  it('is null for a place not in the list', () => {
    expect(makeRoom([], 0)).toBeNull();
    expect(makeRoom([1, 2], 2)).toBeNull();
    expect(makeRoom([1, 2], -1)).toBeNull();
  });

  it('keeps every rule for any crowded list', () => {
    const start = fc.oneof(fc.constantFrom(MIN, MIN + 1, 0, MAX - 60), fc.integer({ min: MIN, max: MAX - 60 }));
    const steps = fc.array(fc.integer({ min: 1, max: 3 }), { minLength: 0, maxLength: 19 });
    fc.assert(
      fc.property(start, steps, fc.nat(), (first, gaps, n) => {
        const before = [first];
        for (const gap of gaps) before.push(before[before.length - 1] + gap);
        const at = n % before.length;
        const after = expectRoom(before, at);
        const roomBefore = (before[at + 1] ?? MAX) - MIN - (at + 1) >= 1;
        if (roomBefore) expect(movedAt(before, after).every((i) => i <= at)).toBe(true);
        else expect(movedAt(before, after).every((i) => i > at)).toBe(true);
      }),
    );
  });

  it.each([
    ['always after the same item', true],
    ['each after the last one', false],
  ])('stays cheap over a thousand insertions, %s', (_, stay) => {
    let list = Array.from({ length: 40 }, (_, i) => i * 1000);
    let at = 20;
    let moves = 0;
    for (let i = 0; i < 1000; i++) {
      const roomy = makeRoom(list, at)!;
      moves += movedAt(list, roomy).length;
      const middle = roomy[at] + Math.floor((roomy[at + 1] - roomy[at]) / 2);
      list = [...roomy.slice(0, at + 1), middle, ...roomy.slice(at + 1)];
      if (!stay) at++;
    }
    expect(list.every((x, i) => i === 0 || x > list[i - 1])).toBe(true);
    // Moving everything before it each time would be some 500 a time.
    expect(moves / 1000).toBeLessThan(20);
  });
});
