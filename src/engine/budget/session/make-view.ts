// The view of one budget as the screens show it. It is made from the budget's state and the phone's, and is the same
// object until one of the things it is made from changes: then the next view is made, and the screens redraw.
import type { PhoneRecord } from './journal';
import type { BudgetView, Status } from './types';
import { budgetOf, type ViewInputs, viewOf } from './view-of';
import type { BudgetData } from '../model';
import { budgetName, type Entity } from '../../sync';

/** What the view is made from; a new view only when one of these differs from the last. */
interface Selection {
  path: string;
  name: string;
  text: string;
  defaultAccount: string | null;
  synced: ReadonlyMap<string, Entity> | null;
  status: Omit<Status, 'lastSync'>;
  device: string;
  earlier: number;
  waiting: string;
  /** The day on the phone's clock, "yyyy-mm-dd": the months shown run on from its month, and a view kept across midnight moves on. */
  today: string;
}
const sameSelection = (a: Selection, b: Selection) =>
  (Object.keys(a) as (keyof Selection)[]).every((k) => a[k] === b[k]);
/** Whether the budget read for `a` is `b`'s too. The rest of a selection, a sync's status above all, is only shown beside it. */
const sameBudget = (a: Selection, b: Selection) =>
  a.text === b.text && a.synced === b.synced && a.defaultAccount === b.defaultAccount && a.today === b.today;
const IDLE = { kind: 'idle', problem: null } as const;

/**
 * What a budget's view is made from, as the session (createBudgets) gives it. The readers are functions, not values: whatever
 * can change after the view is made (the statuses, the record, the earlier changes, the day) is read on each view.
 */
export interface ViewReads {
  /** The budget's record on this phone, or null when there is none. */
  record(at: string): PhoneRecord | null;
  /** The record as the phone keeps it, as text: a view is compared by it. '' when there is none. */
  recordText(at: string): string;
  /** The budget's entities as last synced, or null when they are not kept. */
  synced(at: string): ReadonlyMap<string, Entity> | null;
  /** The budget's status, or undefined when none is kept. */
  status(at: string): Omit<Status, 'lastSync'> | undefined;
  /** This browser's device letter in the budget; '' before the first sync. */
  device(at: string): string;
  /** The account the budget's new transactions start in when one is chosen, or null. */
  defaultAccount(at: string): string | null;
  /** The other budgets on this phone with something waiting, by name and how much. */
  waitingElsewhere(at: string): { name: string; waiting: number }[];
  /** How many changes an earlier version of the app kept on this phone and never sent. */
  earlier(): number;
  /** The day on the phone's clock, "yyyy-mm-dd". */
  today(): string;
}

/** The view of the budget at `at`, made from `deps`: the same object until one of its inputs changes. */
export function makeView(at: string, deps: ViewReads): () => BudgetView {
  /** The view last shown, and the selection it was made from. */
  let shown: { selected: Selection; budget: BudgetData; view: BudgetView } | null = null;
  return (): BudgetView => {
    const waitingElsewhere = deps.waitingElsewhere(at);
    const earlier = deps.earlier();
    // Every input the view is made from. A new view is made only when one of these changed; the phone record
    // is compared by its text, which is what it is read from.
    const selected: Selection = {
      path: at,
      name: at ? budgetName(at) : '',
      text: at ? deps.recordText(at) : '',
      defaultAccount: deps.defaultAccount(at),
      synced: deps.synced(at),
      status: deps.status(at) ?? IDLE,
      device: deps.device(at),
      earlier,
      waiting: JSON.stringify(waitingElsewhere),
      today: deps.today(),
    };
    if (!shown || !sameSelection(shown.selected, selected)) {
      const inputs: ViewInputs = {
        path: at,
        name: selected.name,
        synced: selected.synced,
        rec: at ? deps.record(at) : null,
        defaultAccount: selected.defaultAccount,
        status: selected.status,
        device: selected.device,
        earlier,
        waitingElsewhere,
        today: selected.today,
      };
      // A sync changes its status several times; the figures are read again only when the budget may differ.
      const budget = shown && sameBudget(shown.selected, selected) ? shown.budget : budgetOf(inputs);
      shown = { selected, budget, view: viewOf(inputs, budget) };
    }
    return shown.view;
  };
}
