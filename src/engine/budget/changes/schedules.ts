// The budget's scheduled transactions as desktop reads them: each one's dates (src/engine/core/schedule.ts), and the
// outflows they will make in a month, which Quick Budget offers.
import { roundAmount } from '../../core/currency';
import { occurrencesInRange, recurrenceOf } from '../../core/schedule';
import { SPLIT } from '../../core/schema';
import type { Entity } from '../../sync';

const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

/**
 * The outflows the budget's schedules make in `month` ("yyyy-mm"), by category, in currency units: each occurrence's
 * outflow (a split's lines in the category), rounded as desktop rounds them. Categories with none are left out.
 */
export function scheduledOutflows(entities: Iterable<Entity>, month: string, digits: number): Map<string, number> {
  // Money in counts as no outflow.
  return scheduledByCategory(entities, month, digits, (amount) => Math.max(0, -amount) || 0);
}

/**
 * What the budget's schedules will do to each category in `month`, signed as Activity is (inflows positive, outflows
 * negative), counted and rounded as scheduledOutflows counts them. Toolkit for YNAB's upcoming-transactions total.
 */
export function scheduledNet(entities: Iterable<Entity>, month: string, digits: number): Map<string, number> {
  return scheduledByCategory(entities, month, digits, (amount) => amount || 0);
}

/**
 * What the schedules will move into each card in `month` from another account, by card account id: a payment is negative,
 * as it comes out of the card's payment category (new YNAB's rules).
 */
export function scheduledCardPayments(
  entities: Iterable<Entity>,
  month: string,
  digits: number,
  cards: ReadonlySet<string>,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entities) {
    if (e.entityType !== 'scheduledTransaction' || e.isTombstone) continue;
    const r = recurrenceOf(e);
    if (!r) continue;
    const times = occurrencesInRange(r, `${month}-01`, lastDay(month));
    if (!times) continue;
    const lines =
      e.categoryId === SPLIT ? ((e.subTransactions as Entity[] | undefined) ?? []).filter((s) => !s.isTombstone) : [e];
    for (const l of lines) {
      const to = l.targetAccountId;
      if (typeof to !== 'string') continue;
      const amount = Number(l.amount ?? 0) * times;
      const add = (card: unknown, n: number) => {
        if (typeof card === 'string' && cards.has(card) && n)
          out.set(card, roundAmount((out.get(card) ?? 0) + n, digits));
      };
      // Written from the paying account's side, or from the card's.
      add(to, amount);
      add(e.accountId, -amount);
    }
  }
  return out;
}

function scheduledByCategory(
  entities: Iterable<Entity>,
  month: string,
  digits: number,
  part: (amount: number) => number,
): Map<string, number> {
  const round = (n: number) => roundAmount(n, digits);
  const out = new Map<string, number>();
  const add = (categoryId: unknown, amount: number) => {
    if (typeof categoryId === 'string' && amount !== 0) out.set(categoryId, round((out.get(categoryId) ?? 0) + amount));
  };
  const of = (amount: unknown) => part(Number(amount ?? 0));
  for (const e of entities) {
    if (e.entityType !== 'scheduledTransaction' || e.isTombstone) continue;
    const r = recurrenceOf(e);
    if (!r) continue;
    const times = () => occurrencesInRange(r, `${month}-01`, lastDay(month));
    if (e.categoryId !== SPLIT) {
      add(e.categoryId, round(of(e.amount) * times()));
      continue;
    }
    const byCategory = new Map<string, number>();
    for (const s of (e.subTransactions as Entity[] | undefined) ?? []) {
      if (s.isTombstone || typeof s.categoryId !== 'string') continue;
      byCategory.set(s.categoryId, (byCategory.get(s.categoryId) ?? 0) + round(of(s.amount)));
    }
    for (const [categoryId, total] of byCategory)
      if (round(total) !== 0) add(categoryId, round(round(total) * times()));
  }
  return out;
}
