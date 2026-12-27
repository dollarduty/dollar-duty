// The budget as one object, for tests that work with one budget at a time: the open budget's view and changes, the
// phone's budgets, and the receipts of the open budget. Test code only: it composes the public API (createBudgets and
// the open budget's object) and adds nothing the app does not use.
import {
  type Budgets,
  createBudgets,
  type Env,
  type Receipt,
  type BudgetView,
  type Saved,
} from '../../src/engine/budget/session';
import type { Change } from '../../src/engine/budget/changes';

export type Budget = Budgets & {
  view(): BudgetView;
  change(c: Change): Saved;
  undoOrRedo(entry: string): void;
  sync(): Promise<void>;
  receipts(listener: (receipt: Receipt) => void): () => void;
};

export function createBudget(env: Env): Budget {
  const budgets = createBudgets(env);
  return {
    opened: budgets.opened,
    open: budgets.open,
    find: budgets.find,
    create: budgets.create,
    importBudget: budgets.importBudget,
    newBudgetRules: budgets.newBudgetRules,
    start: budgets.start,
    rename: budgets.rename,
    remove: budgets.remove,
    syncAll: budgets.syncAll,
    discardEarlier: budgets.discardEarlier,
    forget: budgets.forget,
    watch: budgets.watch,
    deviceName: budgets.deviceName,
    setDeviceName: budgets.setDeviceName,
    view: () => budgets.opened().view(),
    change: (c) => budgets.opened().change(c),
    undoOrRedo: (entry) => budgets.opened().undoOrRedo(entry),
    sync: () => budgets.opened().sync(),
    receipts: (listener) =>
      budgets.watch(({ budget, told }) => {
        if (budget !== null && budget === budgets.opened().path) for (const r of told) listener(r);
      }),
  };
}
