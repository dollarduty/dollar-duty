// Everything this phone changed in a budget, as one log. A change the person makes is an Act: the values it
// changed, each with what it was before and what it is after. Doing, undoing or redoing an act appends a Step
// to the steps waiting to upload. Nothing else is kept. What waits, what the screens show and what an upload
// writes are one and the same fold of the waiting steps over the budget as last synced (`apply`); the history
// is the acts.
//
// A change as made ('do') writes its values whatever the budget holds: it is made with knowledge of everything
// imported, so desktop sees it as newer. An undo or redo writes the other side, and only where the budget
// still holds the side it replaces; elsewhere it is refused, so it never overwrites what desktop did meanwhile
// (docs/undo-redo-spec.md). The steps apply in order, so an undo of a change not uploaded yet finds the budget
// exactly as that change left it, and an undo straight after the change it undoes cancels it instead.
import { type Editing, type Entity, Replica } from '../../sync';
import { FIELDS } from './fields';
import { context } from './records';
import type { Act, Draft, Fact, Field } from '../model';

export interface Step {
  act: string;
  dir: 'do' | 'undo' | 'redo';
  /** The id a transaction is created again under: never the old one's. */
  id?: string;
}

/** What applying a step did: wrote it, refused it (the budget no longer holds what it replaces), or set it aside (it can't be written now, and waits). */
export type Outcome = 'sent' | 'refused' | { aside: string };

export interface Log {
  /** Newest first: the history, and any older act a waiting step needs. */
  acts: Act[];
  /** Waiting to upload, oldest first. */
  steps: Step[];
  /**
   * The upload under way, kept before its diff goes up: the outcomes of the first steps, and how far this
   * device's counter reaches with them. If the budget's knowledge reaches that far, the upload arrived.
   */
  flight: {
    device: string;
    counter: number;
    outcomes: Outcome[];
    /** The device it went up as; missing in logs kept before it was recorded. */
    deviceGUID?: string;
  } | null;
  /** A transaction created again under a new id, by the id it had. */
  moved: Record<string, string>;
}

export const emptyLog = (): Log => ({ acts: [], steps: [], flight: null, moved: {} });

export interface Ids {
  entityId: () => string;
  /** An act's id: unique across budgets. */
  actId: () => string;
  now: () => number;
}

/** The step's side of a fact: the value it writes, and the value it replaces. */
export const sides = (f: Fact, dir: Step['dir']) =>
  dir === 'undo' ? { want: f.before, was: f.after } : { want: f.after, was: f.before };

/** The transaction a step creates: the id it goes under, and what was entered. */
export function creates(log: Log, step: Step): { id: string; tx: Draft } | undefined {
  const f = log.acts
    .find((a) => a.id === step.act)
    ?.facts.find((x) => x.field === 'tx' && sides(x, step.dir).want !== null);
  return f && { id: step.id ?? f.key, tx: sides(f, step.dir).want as Draft };
}

/** The transactions the waiting steps create, in the order they were entered. */
export const creations = (log: Log) => log.steps.flatMap((s) => creates(log, s) ?? []);

/** Follows transactions created again under new ids. */
function aliases(moved: Record<string, string>) {
  const to = new Map(Object.entries(moved));
  const resolve = (id: string) => {
    for (let next = to.get(id); next !== undefined; next = to.get(id)) id = next;
    return id;
  };
  return {
    resolve,
    /**
     * The facts as `step` applies them, with the ids they apply to now: a transaction created again goes under the
     * step's id. An undo takes them last first, so what a change made first (a master category shown again) is
     * still there while the rest is undone.
     */
    facts: (act: Act, step: Step) =>
      (step.dir === 'undo' ? [...act.facts].reverse() : act.facts).map((f) => {
        const id = resolve(f.key);
        return f.field === 'tx' && step.id && sides(f, step.dir).want !== null
          ? { f, id: step.id, from: id }
          : { f, id };
      }),
    /** Records that the transaction `from` was created again as `id`. */
    move: (from: string, id: string) => void to.set(from, id),
    moved: () => Object.fromEntries(to),
  };
}

/** The id a transaction has now, by the one an act names: the waiting steps may have created it again too. */
export function idsNow(log: Log): (id: string) => string {
  const ids = aliases(log.moved);
  for (const step of log.steps) {
    const act = step.id && log.acts.find((a) => a.id === step.act);
    if (act) for (const { from, id } of ids.facts(act, step)) if (from) ids.move(from, id);
  }
  return ids.resolve;
}

/**
 * Applies the waiting steps to the replica, in order, the way an upload writes them, and says what each did.
 * Never throws: a step that can't be written is set aside, and one whose expected value is gone is refused.
 */
export function apply(replica: Editing, log: Log): Outcome[] {
  const ids = aliases(log.moved);
  const acts = new Map(log.acts.map((a) => [a.id, a]));
  return log.steps.map((step): Outcome => {
    // biome-ignore lint/style/noNonNullAssertion: every step belongs to an act of the same log
    const act = acts.get(step.act)!;
    const strict = step.dir !== 'do';
    const facts = ids.facts(act, step);
    const c = context(replica, `payee/${act.id}/${step.dir}/${step.id ?? ''}`);
    const plan = facts.map(({ f, id }): { refused: boolean; write: false | (() => string | undefined) } => {
      const field = FIELDS[f.field] as Field<unknown>;
      // A move as made is relative. Its undo and redo stay strict (docs/undo-redo-spec.md): they write only where the
      // cells still hold what the move left, so they never undo what desktop budgeted since.
      if (f.relative && f.field === 'budgeted' && step.dir === 'do') {
        const by = f.after - f.before;
        // A budgeted amount always reads: 0 when the cell is missing.
        const add = () => FIELDS.budgeted.write(c, id, (FIELDS.budgeted.read(c, id) ?? 0) + by);
        return { refused: false, write: c.round(by) !== 0 && add };
      }
      const { want, was } = sides(f, step.dir);
      const now = field.read(c, id);
      // A transaction that is gone can't be changed: a plain edit is moot, an undo or redo is refused.
      if (now === undefined) return { refused: strict, write: false };
      if (field.same(now, want, c)) return { refused: false, write: false };
      return strict && !field.same(now, was, c)
        ? { refused: true, write: false }
        : { refused: false, write: () => field.write(c, id, want) };
    });
    const refused = plan.some((p) => p.refused);
    // A gesture over budgeted amounts (moving money), or one that rearranges categories or payees, stands or falls as a whole.
    if (refused && (act.facts.every((f) => f.field === 'budgeted') || act.facts.some((f) => WHOLE.has(f.field))))
      return 'refused';
    // A step is written whole or not at all: when one of its writes can't be made (set aside), the ones before it are
    // taken back, so the budget never holds half a step (an account without its starting balance, say).
    replica.checkpoint();
    for (const p of plan) {
      // biome-ignore lint/complexity/useOptionalChain: write may be false, which ?.() cannot call
      const aside = p.write && p.write();
      if (aside) {
        replica.rollback();
        return { aside };
      }
    }
    replica.commit();
    for (const { from, id } of facts) if (from) ids.move(from, id);
    return refused ? 'refused' : 'sent';
  });
}

/**
 * Fields whose acts only make sense whole: a category's place, and the master categories it leaves or comes back to;
 * a payee's import rules, and the rename or combining they remember.
 */
const WHOLE: ReadonlySet<Fact['field']> = new Set(['categoryPlace', 'masterLive', 'payeeRule', 'payeeCombined']);

/** The budget as the screens show it: the synced one with the waiting steps applied. */
export function fold(synced: ReadonlyMap<string, Entity>, log: Log): Replica {
  const replica = new Replica({ device: 'phone' }, synced as Map<string, Entity>);
  apply(replica, log);
  return replica;
}

/**
 * After an upload: the steps it carried leave the log, except those set aside, which wait. A refused step's act
 * goes back to how it was and says so, unless the person has toggled it again since.
 */
export function settle(log: Log, now: number): Log {
  if (!log.flight) return log;
  const outcomes = log.flight.outcomes;
  const flown = log.steps.slice(0, outcomes.length);
  const later = log.steps.slice(outcomes.length);
  const ids = aliases(log.moved);
  const acts = new Map(log.acts.map((a) => [a.id, a]));
  flown.forEach((step, i) => {
    // biome-ignore lint/style/noNonNullAssertion: every step belongs to an act of the same log
    const act = acts.get(step.act)!;
    const created = ids.facts(act, step).find(({ f }) => f.field === 'tx' && sides(f, step.dir).want !== null);
    if (outcomes[i] === 'refused' && !later.some((s) => s.act === act.id))
      acts.set(act.id, { ...act, undone: step.dir !== 'undo', blocked: 'Changed on desktop' });
    if (outcomes[i] !== 'sent' || !created) return;
    if (created.from) ids.move(created.from, created.id);
    // biome-ignore lint/style/noNonNullAssertion: act came from this map, which only ever replaces entries
    acts.set(act.id, { ...acts.get(act.id)!, sent: { at: now, id: created.id } });
  });
  return {
    // The map was built from log.acts, and only replaces entries.
    acts: log.acts.map((a) => acts.get(a.id) ?? a),
    steps: [...flown.filter((_, i) => typeof outcomes[i] === 'object'), ...later],
    flight: null,
    moved: ids.moved(),
  };
}
