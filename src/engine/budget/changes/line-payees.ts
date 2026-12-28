// The payees split lines have of their own, as changes to them are made, undone and redone. YNAB 4's lines have no place for
// one, so a line's payee rides on it in the act's facts, never in what is written to the budget, and linePayeesAfter says
// what is then kept beside the budget (budget/view/line-payees.ts reads it) once an act is done, undone or redone.
import type { Entity } from '../../sync';
import type { Ctx, Fact, Line } from '../model';
import { fold, type Ids, idsNow, type Log } from './log';
import { subsOf, text } from './records';

/** The payees in effect, by line. */
export type OwnPayees = Readonly<Record<string, { id: string; name: string }>>;

const linesIn = (f: Fact, side: 'before' | 'after'): Line[] => {
  if (f.field === 'lines') return f[side];
  return ((f.field === 'tx' || f.field === 'schedule') && f[side]?.lines) || [];
};
const withLines = (f: Fact, lines: (side: Line[]) => Line[]): Fact => {
  if (f.field === 'lines') return { ...f, before: lines(f.before), after: lines(f.after) };
  if (f.field !== 'tx' && f.field !== 'schedule') return f;
  const side = <D extends { lines?: Line[] }>(d: D | null) => (d?.lines ? { ...d, lines: lines(d.lines) } : d);
  return { ...f, before: side(f.before), after: side(f.after) } as Fact;
};

/** The lines each with the payee it has now, where nothing else was picked for it. */
export const withOwn = (lines: Line[], own: OwnPayees): Line[] =>
  lines.map((l) =>
    l.payee !== undefined || !l.id ? l : { ...l, payee: l.transferAccountId ? null : (own[l.id] ?? null) },
  );

/**
 * An act's facts, their lines each saying its payee, so that undoing it, or bringing back what it deleted, can give it
 * again; a payee not in the budget yet is made first. As they were when no line has one.
 */
export function namingPayees(facts: Fact[], own: OwnPayees, c: Ctx, ids: Ids): Fact[] {
  const lined = facts.map((f) => withLines(f, (lines) => withOwn(lines, own)));
  if (!lined.some((f) => [...linesIn(f, 'before'), ...linesIn(f, 'after')].some((l) => l.payee))) {
    const taken = facts.some((f) => linesIn(f, 'after').some((l) => l.payee === null));
    return taken ? lined : facts;
  }
  const made: Fact[] = [];
  let byName: Map<string, string> | null = null;
  const known = (l: Line): Line => {
    if (!l.payee || (l.payee.id && c.live(l.payee.id)?.entityType === 'payee')) return l;
    byName ??= new Map(
      [...c.replica.entities.values()]
        .filter((e) => e.entityType === 'payee' && !e.isTombstone)
        .map((e) => [text(e.name).toLowerCase(), e.entityId]),
    );
    const { name } = l.payee;
    let id = byName.get(name.toLowerCase());
    if (!id) {
      id = ids.entityId();
      byName.set(name.toLowerCase(), id);
      made.push({ key: id, field: 'payeeMade', before: null, after: { name, categoryId: l.categoryId } });
    }
    return { ...l, payee: { id, name } };
  };
  const named = lined.map((f) => withLines(f, (lines) => lines.map(known)));
  return [...made, ...named];
}

/**
 * What the act last done, undone or redone leaves kept for lines, by the line's id as the budget has it now; null for a
 * line that goes by its transaction's payee again. A line made anew (an undone delete, a copy) is found by its place.
 */
export function linePayeesAfter(
  log: Log,
  actId: string,
  synced: ReadonlyMap<string, Entity>,
  own: OwnPayees,
): Record<string, { payeeId: string; name: string } | null> {
  const out: Record<string, { payeeId: string; name: string } | null> = {};
  const act = log.acts.find((a) => a.id === actId);
  if (!act) return out;
  const side = act.undone ? 'before' : 'after';
  const named = act.facts.filter((f) => linesIn(f, side).some((l) => l.payee !== undefined));
  const combined = act.facts.filter((f) => f.field === 'payeeCombined');
  if (!named.length && !combined.length) return out;
  const { entities } = fold(synced, log);
  const idNow = idsNow(log);
  for (const f of named) {
    const e = entities.get(idNow(f.key));
    const written = e ? subsOf(e) : [];
    linesIn(f, side).forEach((l, i) => {
      const id = written[i]?.entityId;
      if (!id || l.payee === undefined) return;
      if (l.payee?.id) out[id] = { payeeId: l.payee.id, name: l.payee.name };
      else if (own[id]) out[id] = null;
    });
  }
  // Combined into another, its lines go with its transactions.
  for (const f of combined) {
    const into = act.undone ? null : (f.after as string | null);
    if (!into) continue;
    for (const [id, p] of Object.entries(own))
      if (p.id === f.key) out[id] = { payeeId: into, name: text(entities.get(into)?.name) };
  }
  return out;
}
