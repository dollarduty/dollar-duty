// Scheduled transactions as desktop's register makes and enters them: adding, editing and deleting one,
// "Enter in register now" and "Skip this payment",
// and entering the due ones as desktop does when it opens a budget.
// Each change becomes the facts it changes
// (src/engine/budget/changes/fields.ts); src/engine/budget/changes/record.ts records them.
//
// An entered occurrence takes desktop's own id, `<schedule>_<date>_<n>`, and the schedule moves to the date after, so
// the phone and desktop entering the same occurrence write the same entity: the sync keeps one.
import {
  dueOccurrences,
  enteredId,
  type Frequency,
  isFrequency,
  nextOccurrence,
  type Recurrence,
  recurrenceOf,
  startDayOf,
} from '../../core/schedule';
import { SPLIT } from '../../core/schema';
import type { Entity } from '../../sync';
import { isDate, together } from './changing';
import type { Ctx, Draft, Fact, Field, ScheduleDone, ScheduleDraft } from '../model';
import { FIELDS } from './fields';
import { linesOf, scheduled, scheduleDraftOf, checkLines, text } from './records';
import type { Ids } from './log';

export type ScheduleChange =
  | { addSchedule: ScheduleDraft }
  /** Only the fields given change, and only where they differ. A schedule keeps its account; a transfer keeps its payee and category. */
  | { editSchedule: string; set: Partial<ScheduleDraft> }
  | { removeSchedule: string }
  /** "Enter in register now": its next occurrence, accepted, entered on `today`, for `amount` when it came to another (a split keeps its lines'). */
  | { enterSchedule: string; today: string; amount?: number }
  /** "Skip this payment": its next occurrence is passed over. */
  | { skipSchedule: string }
  /** What desktop does as it opens the budget on `today`: every occurrence due by then entered, not yet accepted. */
  /** `clearCash`: on new YNAB's rules, what goes into a cash account is entered cleared, as YNAB enters it. */
  /** `reminders`: the schedules that only remind (reminders.ts), left due for the person to enter or skip. */
  | { enterDue: string; clearCash?: boolean; reminders?: ReadonlySet<string> };

const KINDS = ['addSchedule', 'editSchedule', 'removeSchedule', 'enterSchedule', 'skipSchedule', 'enterDue'] as const;

type ScheduleOutcome = { facts: Fact[]; label: string; done: ScheduleDone } | { done: ScheduleDone | null };

/** The transaction desktop enters for one occurrence, split lines and all. */
function occurrence(c: Ctx, e: Entity, date: string, entered: Draft['entered'], clearCash = false): Draft {
  const s = scheduleDraftOf(c, e);
  const cleared = clearCash && c.live(s.accountId)?.accountType === 'Cash';
  return {
    accountId: s.accountId,
    transferAccountId: s.transferAccountId,
    date,
    amount: s.amount,
    payee: s.payee,
    categoryId: s.categoryId,
    memo: s.memo,
    cleared,
    flag: s.flag,
    ...(e.categoryId === SPLIT && { lines: linesOf(c, e).map((l) => ({ ...l, id: null })) }),
    entered,
  };
}

/**
 * The facts of entering `dates` of the schedule `e` (oldest first): each a transaction under desktop's id, and then the
 * schedule moved to `next`, keeping its start day as desktop does; one that happens once is removed.
 */
function entering(
  c: Ctx,
  e: Entity,
  r: Recurrence,
  dates: string[],
  next: string | null,
  entered: NonNullable<Draft['entered']>,
  taken: Set<string>,
  clearCash = false,
): Fact[] {
  const facts: Fact[] = dates.map((date): Fact => {
    const id = enteredId(e.entityId, date, (x) => taken.has(x) || c.replica.entities.has(x));
    taken.add(id);
    return { key: id, field: 'tx', before: null, after: occurrence(c, e, date, entered, clearCash) };
  });
  if (next === null) facts.push({ key: e.entityId, field: 'schedule', before: scheduleDraftOf(c, e), after: null });
  else facts.push({ key: e.entityId, field: 'recurrence', before: r, after: { ...r, date: next } });
  return facts;
}

export function scheduleFacts(c: Ctx, change: ScheduleChange, ids: Ids, money: (n: number) => string): ScheduleOutcome {
  const isAccount = (id: string | null) => !!id && c.live(id)?.entityType === 'account' && !c.live(id)?.hidden;
  const who = (s: Pick<ScheduleDraft, 'payee' | 'transferAccountId'>) =>
    s.transferAccountId
      ? `Transfer : ${text(c.live(s.transferAccountId)?.accountName)}`
      : s.payee?.name.trim() || 'transaction';

  if ('enterDue' in change) {
    if (!isDate(change.enterDue)) return { done: null };
    // Desktop goes through its schedules in the order it holds them; each enters its own dates, so the order changes nothing.
    const taken = new Set<string>();
    const facts: Fact[] = [];
    for (const e of [...c.replica.entities.values()]) {
      if (e.entityType !== 'scheduledTransaction' || e.isTombstone || change.reminders?.has(e.entityId)) continue;
      const r = recurrenceOf(e);
      if (!r || !isAccount(String(e.accountId))) continue;
      const { dates, next } = dueOccurrences(r, change.enterDue);
      // An occurrence already entered by another device, whose move of the schedule a conflict carried back, is passed
      // over: desktop would enter it again under `_1`.
      const fresh = dates.filter((date) => !c.replica.entities.has(`${e.entityId}_${date}_0`));
      if (dates.length)
        facts.push(
          ...entering(c, e, r, fresh, next, { on: change.enterDue, accepted: false }, taken, change.clearCash),
        );
    }
    // Desktop does this on its own as it opens a budget; it has no place in the history of what the person did.
    return facts.length ? { facts, label: '', done: 'scheduled-entered-due' } : { done: null };
  }

  if ('addSchedule' in change) {
    const d = change.addSchedule;
    const to = d.transferAccountId === d.accountId ? null : d.transferAccountId;
    if (
      !isAccount(d.accountId) ||
      !isDate(d.date) ||
      !isFrequency(d.frequency) ||
      !Number.isFinite(d.amount) ||
      (to && !isAccount(to))
    )
      return { done: null };
    const lines = d.lines?.length
      ? checkLines(
          c,
          d.lines.map((l) => ({ ...l, id: null })),
          d.accountId,
        )
      : null;
    if (d.lines?.length && (!lines || to)) return { done: null };
    const s: ScheduleDraft = {
      ...d,
      transferAccountId: to,
      payee: to || !d.payee?.name.trim() ? null : { id: d.payee.id, name: d.payee.name.trim() },
      memo: d.memo.trim(),
      flag: d.flag || null,
      ...(lines
        ? { lines, amount: c.round(lines.reduce((n, l) => n + l.amount, 0)), categoryId: SPLIT }
        : { lines: undefined }),
    };
    return {
      facts: [{ key: ids.entityId(), field: 'schedule', before: null, after: s }],
      label: `Scheduled ${who(s)} ${money(s.amount)}`,
      done: 'schedule-added',
    };
  }

  const id =
    'editSchedule' in change
      ? change.editSchedule
      : 'removeSchedule' in change
        ? change.removeSchedule
        : 'enterSchedule' in change
          ? change.enterSchedule
          : change.skipSchedule;
  const e = scheduled(c, id);
  const r = e && recurrenceOf(e);
  if (!e || !r) return { done: null };
  const now = scheduleDraftOf(c, e);

  if ('removeSchedule' in change)
    return {
      facts: [{ key: id, field: 'schedule', before: now, after: null }],
      label: `Deleted scheduled ${who(now)} ${money(now.amount)}`,
      done: 'schedule-deleted',
    };

  if ('skipSchedule' in change) {
    // The date's setter: the start day follows the new date.
    const date = nextOccurrence(r.frequency, r.date, r.startDay);
    if (date === r.date) return { done: null };
    return {
      facts: [
        { key: id, field: 'recurrence', before: r, after: { ...r, date, startDay: startDayOf(r.frequency, date) } },
      ],
      label: `Skipped ${who(now)}`,
      done: 'schedule-skipped',
    };
  }

  if ('enterSchedule' in change) {
    if (!isDate(change.today) || !isAccount(String(e.accountId))) return { done: null };
    const next = r.frequency === 'Once' ? null : nextOccurrence(r.frequency, r.date, r.startDay);
    const amount = change.amount === undefined || e.categoryId === SPLIT ? now.amount : c.round(change.amount);
    if (!Number.isFinite(amount)) return { done: null };
    const facts = entering(c, e, r, [r.date], next, { on: change.today, accepted: true }, new Set());
    const entered = facts.map((f) =>
      f.field === 'tx' && f.after ? ({ ...f, after: { ...f.after, amount } } as Fact) : f,
    );
    return { facts: entered, label: `Entered ${who(now)} ${money(amount)}`, done: 'schedule-entered' };
  }

  // An edit: only the fields given, and only where they differ.
  const set = change.set;
  const lines = set.lines === undefined ? undefined : checkLines(c, set.lines, now.accountId);
  if (lines === null || (lines?.length && now.transferAccountId)) return { done: null };
  const split = e.categoryId === SPLIT;
  const splitting = Boolean(lines?.length);
  const unsplitting = split && lines !== undefined && !lines.length;
  if (unsplitting && (set.categoryId === undefined || set.categoryId === SPLIT)) return { done: null };
  const keepsLines = split && lines === undefined;
  const frequency: Frequency = set.frequency ?? r.frequency;
  const date = set.date ?? r.date;
  if (!isFrequency(frequency) || !isDate(date)) return { done: null };
  // The frequency's and the date's setters both reset a twice-a-month schedule's start day.
  const recurrence =
    frequency === r.frequency && date === r.date
      ? undefined
      : { date, frequency, startDay: startDayOf(frequency, date) };
  // A transfer can be edited from either side; its amount is kept for the side it is scheduled from.
  const amount =
    splitting && lines
      ? c.round(lines.reduce((n, l) => n + l.amount, 0))
      : keepsLines
        ? undefined
        : set.amount !== undefined && now.transferAccountId && set.accountId === now.transferAccountId
          ? -set.amount
          : set.amount;
  if (amount !== undefined && !Number.isFinite(amount)) return { done: null };
  const wanted = {
    recurrence,
    ...(!now.transferAccountId && {
      payee:
        set.payee === undefined
          ? undefined
          : set.payee?.name.trim()
            ? { id: set.payee.id, name: set.payee.name.trim() }
            : null,
    }),
    amount,
    memo: set.memo,
    flag: set.flag === undefined ? undefined : set.flag || null,
    ...(!now.transferAccountId && { categoryId: splitting ? SPLIT : keepsLines ? undefined : set.categoryId }),
  };
  const facts = (Object.keys(wanted) as (keyof typeof wanted)[]).flatMap((field) => {
    const after = wanted[field];
    const before = FIELDS[field].read(c, id);
    return after === undefined || before === undefined || (FIELDS[field] as Field<unknown>).same(before, after, c)
      ? []
      : [{ key: id, field, before, after } as Fact];
  });
  // As a transaction's: lines last as it becomes a split, first as a split becomes plain.
  const lineFact =
    lines === undefined
      ? []
      : (() => {
          const before = FIELDS.lines.read(c, id) ?? [];
          return FIELDS.lines.same(before, lines, c) && !lines.some((l) => l.payee !== undefined)
            ? []
            : [{ key: id, field: 'lines', before, after: lines } as Fact];
        })();
  if (unsplitting) facts.unshift(...lineFact);
  else facts.push(...lineFact);
  if (!facts.length) return { done: null };
  return { facts, label: `Edited scheduled ${who(now)}`, done: 'schedule-saved' };
}

export const scheduleChanges = together(KINDS, ({ c, ids, money }, change: ScheduleChange) =>
  scheduleFacts(c, change, ids, money),
);
