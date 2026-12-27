// A schedule edit of this phone's that lost to a concurrent change on desktop, sent again on top of desktop's version.
//
// Diffs carry whole entities, so when desktop enters an occurrence (moving the schedule's date) while the phone edits
// the same schedule, the device with the lower letter keeps its whole version. When desktop's wins, the person's edit
// would be gone. Desktop simply keeps the winner; the phone instead writes the fields the person changed again, as a new
// change, and only where desktop's version still holds what the edit replaced, so nothing desktop changed is undone.
import { type Entity, Replica } from '../../sync';
import { FIELDS } from './fields';
import { context } from './records';
import type { Act, Fact, Field } from '../model';
import type { Log } from './log';

/** The fields a schedule edit writes (scheduleFacts' editSchedule). */
const EDITS: ReadonlySet<Fact['field']> = new Set([
  'recurrence',
  'payee',
  'amount',
  'memo',
  'flag',
  'categoryId',
  'lines',
]);

/**
 * The log with the latest schedule edit of each lost schedule written again, as a new act, where desktop's version still
 * holds what the edit replaced. `lost` are the stamps and entities this phone's changes lost on; the second value says
 * which stamps were sent again.
 */
export function reapplyLost(
  log: Log,
  lost: { stamp: string; entityId: string }[],
  entities: ReadonlyMap<string, Entity>,
  now: number,
): { log: Log; reapplied: string[] } {
  const c = context(new Replica({ device: 'phone' }, entities as Map<string, Entity>));
  const waiting = new Set(log.steps.map((s) => s.act));
  const acts: Act[] = [];
  const reapplied: string[] = [];
  for (const { stamp, entityId } of lost) {
    const id = `reapply/${stamp}`;
    if (
      c.live(entityId)?.entityType !== 'scheduledTransaction' ||
      log.acts.some((a) => a.id === id) ||
      acts.some((a) => a.facts[0]?.key === entityId)
    )
      continue;
    // The person's latest edit of it (the log keeps the newest first): entering an occurrence (which makes a transaction) is the scheduler's, not theirs.
    const edit = log.acts.find(
      (a) =>
        !a.undone &&
        !waiting.has(a.id) &&
        a.facts.some((f) => f.key === entityId && EDITS.has(f.field)) &&
        !a.facts.some((f) => f.field === 'tx' || f.field === 'schedule'),
    );
    if (!edit) continue;
    const facts = edit.facts.flatMap((f): Fact[] => {
      if (f.key !== entityId || !EDITS.has(f.field)) return [];
      const field = FIELDS[f.field] as Field<unknown>;
      const held = field.read(c, entityId);
      return held !== undefined && field.same(held, f.before, c) && !field.same(held, f.after, c)
        ? [{ ...f, before: held } as Fact]
        : [];
    });
    if (!facts.length) continue;
    acts.push({ id, at: now, label: edit.label, facts, undone: false });
    reapplied.push(stamp);
  }
  if (!acts.length) return { log, reapplied };
  return {
    log: {
      ...log,
      acts: [...log.acts, ...acts],
      steps: [...log.steps, ...acts.map((a) => ({ act: a.id, dir: 'do' as const }))],
    },
    reapplied,
  };
}
