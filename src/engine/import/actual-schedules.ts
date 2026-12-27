// An Actual Budget export's schedules. Each is a rule: its conditions say when, where and how much, its actions the rest.
import type { ActualRecurrence, ActualSchedule } from './actual-types';
import type { Lookups, Tables } from './actual-tables';
import { bool, byText, dateOf, int, str, text } from './actual-values';
import type { SqliteValue } from './sqlite';

type RulePart = { op?: unknown; field?: unknown; value?: unknown; options?: unknown };
/** A rule's conditions or actions, which Actual keeps as JSON; none when they can't be read. */
function listOf(value: SqliteValue | undefined): RulePart[] {
  try {
    const list: unknown = JSON.parse(text(value) || '[]');
    return Array.isArray(list) ? list.filter((x): x is RulePart => !!x && typeof x === 'object') : [];
  } catch {
    return [];
  }
}
/** Which line of a split an action is for; 0 for the transaction itself. */
const splitIndexOf = (a: RulePart): number =>
  Number((a.options as { splitIndex?: unknown } | null | undefined)?.splitIndex ?? 0) || 0;
const asText = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
/** The amount a schedule's transactions get (github.com/actualbudget/actual/packages/loot-core/src/shared/schedules.ts, getScheduledAmount). */
function scheduledAmount(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  const range = value as { num1?: unknown; num2?: unknown } | null | undefined;
  return range && typeof range === 'object'
    ? Math.round(((Number(range.num1) || 0) + (Number(range.num2) || 0)) / 2)
    : 0;
}
function recurrenceOf(value: unknown): string | ActualRecurrence | null {
  const isDay = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (isDay(value)) return value;
  const r = value as ActualRecurrence | null | undefined;
  return r && typeof r === 'object' && ['daily', 'weekly', 'monthly', 'yearly'].includes(r.frequency) && isDay(r.start)
    ? r
    : null;
}

export function readSchedules(
  { rows }: Tables,
  { accountIds, resolveCategory, resolvePayee }: Lookups,
): ActualSchedule[] {
  // Schedules: the next date from schedules_next_date (its local one while the two timestamps agree, as Actual's
  // v_schedules view picks it), and the rest from the conditions and actions of the rule behind each.
  const ruleById = new Map(
    rows('rules')
      .filter((row) => !bool(row.tombstone))
      .map((row) => [text(row.id), row]),
  );
  const nextDates = new Map<string, string>();
  for (const row of rows('schedules_next_date')) {
    if (bool(row.tombstone)) continue;
    const date = int(row.local_next_date_ts) === int(row.base_next_date_ts) ? row.local_next_date : row.base_next_date;
    if (str(date)) nextDates.set(text(row.schedule_id), dateOf(date));
  }
  const schedules: ActualSchedule[] = [];
  for (const row of rows('schedules')) {
    if (bool(row.tombstone) || bool(row.completed)) continue;
    const id = str(row.id);
    const rule = ruleById.get(text(row.rule));
    if (!id || !rule) continue;
    const conditions = listOf(rule.conditions);
    const actions = listOf(rule.actions);
    const is = (field: string, stored: string) =>
      conditions.find((c) => c.op === 'is' && (c.field === field || c.field === stored))?.value;
    const setTo = (field: string) =>
      actions.find((a) => a.op === 'set' && a.field === field && !splitIndexOf(a))?.value;
    const amount = conditions.find(
      (c) => c.field === 'amount' && (c.op === 'is' || c.op === 'isapprox' || c.op === 'isbetween'),
    );
    const accountId = asText(is('account', 'acct'));
    const payee = resolvePayee(asText(is('payee', 'description')));
    const memo = setTo('notes');
    const date = conditions.find((c) => c.field === 'date' && (c.op === 'is' || c.op === 'isapprox'));
    schedules.push({
      id,
      name: text(row.name),
      nextDate: nextDates.get(id) ?? null,
      accountId: accountId && accountIds.has(accountId) ? accountId : null,
      payeeId: payee.payeeId,
      transferAccountId: payee.transferAccountId,
      amount: scheduledAmount(amount?.value),
      amountKind: amount?.op === 'isapprox' || amount?.op === 'isbetween' ? amount.op : 'is',
      date: recurrenceOf(date?.value),
      dateExact: date?.op === 'is',
      posts: bool(row.posts_transaction),
      categoryId: resolveCategory(asText(setTo('category'))),
      memo: typeof memo === 'string' ? memo : '',
      hasSplits: actions.some((a) => splitIndexOf(a) > 0),
    });
  }
  schedules.sort((a, b) => byText(a.nextDate ?? '', b.nextDate ?? '') || byText(a.id, b.id));
  return schedules;
}
