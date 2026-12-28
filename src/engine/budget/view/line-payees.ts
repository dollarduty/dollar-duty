// The payee a split's line has of its own, as new YNAB's lines may have one. YNAB 4's lines have no place for one (only for
// the account they transfer to), so it is kept beside the budget (sync/entries-file.ts), by the line's id, which YNAB 4
// keeps through its own edits. A line without one goes by its transaction's payee.
import { SPLIT } from '../../core/schema';
import type { Entity, Entries } from '../../sync';

/** What is kept for a line: its payee, and the payee's name to find it by once YNAB 4 has combined or remade it. */
export interface KeptLinePayee {
  payeeId: string;
  name: string;
}
/** Payees chosen on this device and not in the budget's files yet, by line. */
export type WaitingLinePayees = Record<string, KeptLinePayee | null>;
/** The lines that have a payee of their own, by the line's id. */
export type LinePayees = Readonly<Record<string, { id: string; name: string }>>;

const NONE: LinePayees = {};

const keptOf = (value: unknown): KeptLinePayee | null => {
  const v = value as Partial<KeptLinePayee> | null;
  return v && typeof v === 'object' && typeof v.payeeId === 'string' && typeof v.name === 'string'
    ? { payeeId: v.payeeId, name: v.name }
    : null;
};
const linesOf = (t: Entity) => (t.subTransactions as Entity[] | null | undefined) ?? [];
const isTransfer = (line: Entity) => Boolean(line.targetAccountId || line.transferTransactionId);

/**
 * What the lines of entered schedules take from their schedule's, for those with nothing kept yet. Entering one gives the
 * transaction the id `<schedule>_<date>_<n>` and its lines that and their place, in YNAB 4 as here. `entities` has the
 * deleted ones too: a schedule that comes once is deleted as it is entered. A line whose category is no longer its
 * schedule's is left alone, as the schedule's lines may have changed places since.
 */
export function enteredLinePayees(
  entities: Iterable<Entity>,
  entries: Entries | undefined,
): Record<string, KeptLinePayee> {
  const out: Record<string, KeptLinePayee> = {};
  if (!entries || !Object.values(entries).some((e) => keptOf(e.value))) return out;
  const schedules = new Map<string, Entity[]>();
  const entered: { line: Entity; schedule: string; place: number }[] = [];
  for (const e of entities) {
    if (e.entityType === 'scheduledTransaction') {
      if (linesOf(e).some((l) => keptOf(entries[l.entityId]?.value))) schedules.set(e.entityId, linesOf(e));
    } else if (e.entityType === 'transaction' && !e.isTombstone && e.categoryId === SPLIT) {
      const from = /^(.+)_\d{4}-\d{2}-\d{2}_\d+$/.exec(e.entityId);
      if (!from) continue;
      for (const line of linesOf(e)) {
        const place = line.entityId.startsWith(`${e.entityId}_`) ? line.entityId.slice(e.entityId.length + 1) : '';
        if (/^\d+$/.test(place) && !line.isTombstone && !isTransfer(line) && !entries[line.entityId])
          entered.push({ line, schedule: from[1], place: Number(place) });
      }
    }
  }
  for (const { line, schedule, place } of entered) {
    const of = schedules.get(schedule)?.[place];
    const kept = of && !isTransfer(of) && (of.categoryId ?? null) === (line.categoryId ?? null);
    const payee = kept ? keptOf(entries[of.entityId]?.value) : null;
    if (payee) out[line.entityId] = payee;
  }
  return out;
}

/**
 * The payees in effect, by line, entered and scheduled; `entities` has the deleted ones too. One whose payee is gone is
 * found again by its name; with no payee of that name either, the line goes by its transaction's.
 */
export function linePayeesOf(entities: Iterable<Entity>, entries: Entries | undefined): LinePayees {
  if (!entries || !Object.keys(entries).length) return NONE;
  const every = [...entities];
  const names = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const e of every) {
    if (e.entityType !== 'payee' || e.isTombstone || typeof e.name !== 'string') continue;
    names.set(e.entityId, e.name);
    byName.set(e.name.toLowerCase(), e.entityId);
  }
  const taken = enteredLinePayees(every, entries);
  const out: Record<string, { id: string; name: string }> = {};
  for (const t of every) {
    if (t.isTombstone || (t.entityType !== 'transaction' && t.entityType !== 'scheduledTransaction')) continue;
    if (t.categoryId !== SPLIT) continue;
    for (const line of linesOf(t)) {
      if (line.isTombstone || isTransfer(line)) continue;
      const kept = keptOf(entries[line.entityId]?.value) ?? taken[line.entityId];
      if (!kept) continue;
      const id = names.has(kept.payeeId) ? kept.payeeId : byName.get(kept.name.toLowerCase());
      if (id) out[line.entityId] = { id, name: names.get(id) ?? kept.name };
    }
  }
  return out;
}

/** What is kept with what this device chose and hasn't written yet (`waiting`, by line; null for none of its own). */
export const withWaiting = (entries: Entries | undefined, waiting: WaitingLinePayees, stamp: string): Entries => ({
  ...entries,
  ...Object.fromEntries(Object.entries(waiting).map(([id, value]) => [id, { value, stamp, by: '' }])),
});
