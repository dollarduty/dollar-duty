// The transactions behind a part of a chart: what they come to, and what changed since the month before.
import { roundAmount } from '../../core/currency';
import type { SliceLine } from '../reports';
import { addUp } from '../totals';

export const sliceTotal = (lines: readonly SliceLine[], digits: number): number =>
  addUp(
    lines.map((l) => l.amount),
    digits,
  );

/** Each category whose spending differs between two months' transactions, the biggest change first, up or down. */
export function sliceChanges(now: readonly SliceLine[], was: readonly SliceLine[], digits: number) {
  const names = new Map([...was, ...now].map((l) => [l.categoryId ?? '', l.category] as const));
  return [...names]
    .map(([key, label]) => {
      const mine = (l: SliceLine) => (l.categoryId ?? '') === key;
      const a = sliceTotal(now.filter(mine), digits);
      const b = sliceTotal(was.filter(mine), digits);
      return { key, label, now: a, was: b, by: roundAmount(a - b, digits) };
    })
    .filter((c) => c.by !== 0)
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by));
}
