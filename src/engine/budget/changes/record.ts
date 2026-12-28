// Recording what the person changes on the screens as acts of the log (src/engine/budget/changes/log.ts), and undoing or redoing
// them. Each kind of change is worked out in the table of its subject (changing.ts); a new kind is one more entry there.
import { type Entity, type Entries, Replica } from '../../sync';
import { type AccountChanges, accountChanges } from './accounts';
import { type BudgetingChanges, budgetingChanges } from './budgeting';
import { type CategoryChange, categoryChanges } from './categories';
import { type Handlers, type ImportCounts, type Outcome, type Work, workOn } from './changing';
import type { Act, Done, Line, PayeeModes } from '../model';
import { apply, type Ids, type Log, sides, type Step } from './log';
import { namingPayees, type OwnPayees } from './line-payees';
import { type MatchingChanges, matchingChanges } from './matching';
import { type PayeeChange, payeeChanges } from './payees';
import { type ReconcileChange, reconcileChanges } from './reconcile';
import { type ScheduleChange, scheduleChanges } from './scheduling';
import { type TransactionChanges, transactionChanges } from './transactions';

type Of<Kinds> = Kinds[keyof Kinds];

/** One change made on the screens. Transactions go by id, so a change always applies to the budget as it is now. */
export type Change =
  | Of<TransactionChanges>
  | Of<MatchingChanges>
  | Of<BudgetingChanges>
  | Of<AccountChanges>
  | CategoryChange
  | PayeeChange
  | ReconcileChange
  | ScheduleChange;

/** Every kind of change, by the key that names it. */
const HANDLERS = {
  ...transactionChanges,
  ...matchingChanges,
  ...budgetingChanges,
  ...accountChanges,
  ...categoryChanges,
  ...payeeChanges,
  ...reconcileChanges,
  ...scheduleChanges,
};

/** Keys that name one kind of change and are only a part of another: the other is looked for first. */
const ALSO_PARTS: readonly string[] = ['move', 'moveTo', 'note'];

/** `change` with a payee only on the lines whose payee it changes: a sheet sends every line, as it does every field. */
function onlyChangedPayees<C extends Change>(change: C, own: OwnPayees): C {
  const [key, d] =
    'add' in change
      ? (['add', change.add] as const)
      : 'addSchedule' in change
        ? (['addSchedule', change.addSchedule] as const)
        : 'set' in change && ('edit' in change || 'editSchedule' in change)
          ? (['set', change.set] as const)
          : [null, null];
  if (!key || !d.lines?.some((l) => l.payee !== undefined)) return change;
  const lines = d.lines.map(({ payee, ...l }): Line => {
    const name = payee?.name.trim();
    const now = l.id ? own[l.id] : undefined;
    const same = payee === undefined || (name ? now?.name.toLowerCase() === name.toLowerCase() : !now);
    return same || l.transferAccountId ? l : { ...l, payee: name && payee ? { id: payee.id, name } : null };
  });
  return { ...change, [key]: { ...d, lines } };
}

/** What `change` comes to, by the first key that names a kind. */
function workOut(work: Work, change: Change): Outcome {
  const kinds = Object.keys(change).filter((k) => k in HANDLERS) as (keyof typeof HANDLERS)[];
  const kind = kinds.find((k) => !ALSO_PARTS.includes(k)) ?? kinds[0];
  return kind ? (HANDLERS[kind] as Handlers<Record<string, Change>>[string])(work, change) : { done: null };
}

/** How many changes the history lists. */
const HISTORY = 50;

const lastIndex = <T>(xs: T[], test: (x: T) => boolean) => {
  let i = xs.length - 1;
  while (i >= 0 && !test(xs[i])) i--;
  return i;
};

/** The entities a step touches, to tell whether an undo can simply cancel the step before it. */
const keysOf = (log: Log, step: Step) => [
  ...(log.acts.find((a) => a.id === step.act)?.facts.map((f) => f.key) ?? []),
  ...(step.id ? [step.id] : []),
];

export interface Recorded {
  log: Log;
  /** What happened, or null when nothing did. */
  done: Done | null;
  /** The act that undoes it, or '' when nothing changed. */
  entry: string;
  /** The account a new transaction went into. */
  accountId?: string;
  imported?: ImportCounts;
}

/** Records a change made on the screens, against the budget as the screens show it. `modes` is how payees fill in an import's categories, `own` the payees split lines have. */
export function record(
  log: Log,
  change: Change,
  synced: ReadonlyMap<string, Entity>,
  ids: Ids,
  modes: PayeeModes = {},
  formats?: Entries,
  own: OwnPayees = {},
): Recorded {
  const work = workOn(synced, log, ids, modes, formats, own);
  const out = workOut(work, onlyChangedPayees(change, own));
  if ('takesBack' in out) {
    const undone = toggle(log, out.takesBack, synced, ids);
    return undone && !undone.refused
      ? { log: undone.log, done: out.done, entry: out.takesBack }
      : { log, done: null, entry: '' };
  }
  const { done, imported } = out;
  if (!('facts' in out)) return { log, done, entry: '', imported };
  const act: Act = {
    id: ids.actId(),
    at: ids.now(),
    label: out.label,
    facts: namingPayees(out.facts, own, work.c, ids),
    undone: false,
  };
  // The change just made is kept whatever its label, and so is any a step still refers to.
  const needed = new Set([act.id, ...log.steps.map((s) => s.act)]);
  // The history keeps the newest HISTORY changes it lists; one with no label is not listed, so it takes no place in them.
  let listed = 0;
  const acts = [act, ...log.acts].filter((a) => {
    if (a.label) listed++;
    return needed.has(a.id) || (a.label !== '' && listed <= HISTORY);
  });
  return {
    log: { ...log, acts, steps: [...log.steps, { act: act.id, dir: 'do' }] },
    done,
    entry: act.id,
    accountId: out.accountId,
    imported,
  };
}

/**
 * Undoes an act in effect, or redoes one undone. Refused at once when the budget the screens show no longer
 * holds what it would replace, the same check the upload makes against what desktop has. Null when there is
 * no such act.
 */
export function toggle(
  log: Log,
  actId: string,
  synced: ReadonlyMap<string, Entity>,
  ids: Ids,
): { log: Log; refused?: true; undone: boolean } | null {
  const act = log.acts.find((a) => a.id === actId);
  if (!act) return null;
  const dir = act.undone ? 'redo' : 'undo';
  const step: Step = {
    act: actId,
    dir,
    ...(act.facts.some((f) => f.field === 'tx' && sides(f, dir).want !== null) && { id: ids.entityId() }),
  };
  const mark = (changes: Partial<Act>) => log.acts.map((a) => (a.id === actId ? { ...a, ...changes } : a));
  if (
    apply(new Replica({ device: 'phone' }, synced as Map<string, Entity>), { ...log, steps: [...log.steps, step] }).at(
      -1,
    ) === 'refused'
  ) {
    return { log: { ...log, acts: mark({ blocked: 'Changed since' }) }, refused: true, undone: act.undone };
  }
  // Straight after the step it reverses, with nothing since touching the same things, the two cancel out.
  const flying = log.flight?.outcomes.length ?? 0;
  const last = lastIndex(log.steps, (s) => s.act === actId);
  const keys = new Set(last < 0 ? [] : keysOf(log, log.steps[last]));
  const cancels =
    last >= flying &&
    (log.steps[last].dir === 'undo') !== (dir === 'undo') &&
    log.steps.slice(last + 1).every((s) => !keysOf(log, s).some((k) => keys.has(k)));
  const steps = cancels ? log.steps.filter((_, i) => i !== last) : [...log.steps, step];
  return { log: { ...log, steps, acts: mark({ undone: !act.undone, blocked: undefined }) }, undone: !act.undone };
}
