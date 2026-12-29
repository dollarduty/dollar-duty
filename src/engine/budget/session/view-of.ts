// What the screens show of one budget, derived from its inputs alone: the synced entities, this phone's
// record of the budget, and the state the session holds. Nothing is read from storage, the clock or the folder here, so
// the view is a function of what the session selects, and the session caches it on exactly those inputs.
import { emptyLog } from '../changes';
import type { PhoneRecord } from './journal';
import type { BudgetView, LetterUsage, Status } from './types';
import { type BudgetData, livePayeeModes, type Payee, payeeFill } from '../model';
import { linePayeesIn, liveReminders, notSentIn, readBudget } from '../view';
import { liveLoans, liveTargets, liveViews } from '../plan';
import { liveFlagNames } from '../../core/flag-names';
import { withLook } from '../../core/currency';
import { chosenLook } from '../../core/number-look';
import { type Entity, LETTER_LIMIT } from '../../sync';

/** The inputs of the view: everything the screens show is derived from these and nothing else. */
export interface ViewInputs {
  path: string;
  name: string;
  /** The open budget's entities as last synced; null when they are not loaded. */
  synced: ReadonlyMap<string, Entity> | null;
  /** This phone's record of the open budget; null when none is open. */
  rec: PhoneRecord | null;
  defaultAccount: string | null;
  status: Omit<Status, 'lastSync'>;
  /** The day on the phone's clock, "yyyy-mm-dd": the months shown run on from its month. */
  today: string;
  /** This browser's device letter in the budget; '' before the first sync. */
  device: string;
  /** Changes an earlier version of the app kept and never sent. */
  earlier: number;
  waitingElsewhere: { name: string; waiting: number }[];
}

const NO_DEVICES: LetterUsage = { used: 0, limit: LETTER_LIMIT, level: 'ok', devices: [] };

/** What `budgetOf` reads of the inputs: a budget read stays good until one of these changes. */
export type BudgetInputs = Pick<ViewInputs, 'synced' | 'rec' | 'defaultAccount' | 'today'>;

/** The budget itself, every figure worked out: the slow part of the view, which grows with the budget. */
export function budgetOf(i: BudgetInputs): BudgetData {
  return readBudget(
    i.synced ?? new Map(),
    i.rec?.log ?? emptyLog(),
    { defaultAccountId: i.defaultAccount, lastAccountId: i.rec?.lastAccountId },
    i.today.slice(0, 7),
    i.rec?.rules ?? 'ynab4',
    liveTargets(i.rec?.targets, i.rec?.rules ?? 'ynab4'),
    i.today,
  );
}

/** The view of the budget for these inputs; `budget` when it is already read from the same ones. */
export function viewOf(i: ViewInputs, budget: BudgetData = budgetOf(i)): BudgetView {
  const modes = livePayeeModes(i.rec?.payees);
  const reminders = liveReminders(i.rec?.schedules);
  const shown = new Set(budget.categories.map((c) => c.id));
  const filled = (p: Payee): Payee => {
    if (!modes[p.id]) return p;
    const { categorization, categoryId } = payeeFill(modes[p.id], p.autoFillCategoryId, (id) => shown.has(id));
    return { ...p, categorization, autoFillCategoryId: categoryId };
  };
  return {
    ...budget,
    currency: withLook(budget.currency, chosenLook(i.rec?.formats, budget.currency.locale)),
    payees: budget.payees.map(filled),
    hiddenPayees: budget.hiddenPayees.map(filled),
    earlierChanges: i.earlier,
    notSent: notSentIn(i.rec?.log ?? emptyLog(), i.rec?.told ?? []),
    defaultAccount: i.defaultAccount,
    today: i.today,
    path: i.path,
    name: i.name,
    loaded: i.synced !== null,
    status: { ...i.status, lastSync: i.rec?.lastSyncAt ?? null },
    device: i.device,
    devices: i.rec?.devices ?? NO_DEVICES,
    waitingElsewhere: i.waitingElsewhere,
    customViews: liveViews(i.rec?.views),
    loans: liveLoans(i.rec?.loans),
    flagNames: liveFlagNames(i.rec?.flags),
    linePayees: linePayeesIn(i.synced ?? new Map(), i.rec?.log ?? emptyLog(), i.rec?.lines),
    scheduled: budget.scheduled.map((s) => (reminders.ids.has(s.id) ? { ...s, remind: true } : s)),
    scheduleReminders: reminders.offered,
  };
}
