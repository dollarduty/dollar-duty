// The signed-in app over a story's budget: the shell's Main (four tabs, the dock, the toast, Settings) inside the
// providers App gives it. A Screens story loads its budget with one of the loaders here, then draws `AppScreen`.
// Only stories import this (test/architecture.test.ts).
import type { Budgets } from '../../engine/budget';
import { Main } from '../shell/screen';
import { type EntitySet, adversarialPhone, emptyPhone } from './adversarial';
import type { Status } from '../../engine/budget';
import { type Device, demoPhone, ready, withLoading, withStatus } from './demo';
import { Providers } from './providers';
import { lastSeenAccounts, lastSeenBudget, lastSeenStore } from '../context/last-seen';
import { chooseMonth } from '../tabs/budget/budget-view';
import { currentMonth } from '../tabs/budget/months';

export interface Loaded {
  budgets: Budgets;
  device: Device;
}

/** The demo budget, synced. */
export const demoLoader = async (): Promise<Loaded> => {
  const { budgets, device } = demoPhone();
  return { budgets: await ready(budgets), device };
};

/** The demo budget, synced, its view showing `status` (fixtures/demo.ts SYNC_STATES). */
export const statusLoader =
  (status: Status) =>
  async (): Promise<Loaded> => {
    const { budgets, device } = await demoLoader();
    return { budgets: withStatus(budgets, status), device };
  };

/** The demo budget, still loading. */
export const loadingLoader = async (): Promise<Loaded> => {
  const { budgets, device } = await demoLoader();
  return { budgets: withLoading(budgets), device };
};

/** The demo budget opened for the first time on this phone, its first read at `status` (fixtures/demo.ts SYNC_STATES). */
export const firstReadLoader =
  (status: Status) =>
  async (): Promise<Loaded> => {
    const { budgets, device } = await demoLoader();
    return { budgets: withStatus(withLoading(budgets), status), device };
  };

/**
 * A first read partway through its diffs, `done` of `total` in: the full file is read, so the status lists the budget's
 * categories (its outline), here the demo's own.
 */
export const firstReadOutlineLoader =
  (done: number, total: number) =>
  async (): Promise<Loaded> => {
    const { budgets, device } = await demoLoader();
    const view = budgets.opened().view();
    const outline = { categories: view.categories, hiddenCategories: view.hiddenCategories, rules: view.rules };
    return { budgets: withStatus(withLoading(budgets), { kind: 'syncing', problem: null, lastSync: null, progress: { step: 'changes', done, total, outline } }), device };
  };

/**
 * The demo budget opened again on this phone: its Budget month and Accounts list as the last open showed them kept
 * (ui/context/last-seen.ts), and the budget itself still being read.
 */
export const reopeningLoader = async (): Promise<Loaded> => {
  const { budgets, device } = await demoLoader();
  const view = budgets.opened().view();
  const store = lastSeenStore(device.settings);
  const month = chooseMonth(view.months, null, currentMonth(view.today));
  const budget = month ? lastSeenBudget(view, month) : null;
  if (budget) store.keepBudget(view.path, view.currency, budget);
  store.keepAccounts(view.path, view.currency, lastSeenAccounts(view));
  return { budgets: withLoading(budgets), device };
};

/** The demo budget with `sets` on top (fixtures/adversarial.ts). */
export const adversarialLoader =
  (...sets: EntitySet[]) =>
  (): Promise<Loaded> =>
    adversarialPhone(...sets);

/** A budget Create New Budget has just made. */
export const emptyLoader = (): Promise<Loaded> => emptyPhone();

/** The app as a person signed in with `loaded`'s budget open sees it. */
export function AppScreen({ loaded }: { loaded: Loaded }) {
  return (
    <Providers budgets={loaded.budgets} device={loaded.device}>
      {(open, view) => <Main key={view.path} view={view} open={open} onSignOut={() => {}} />}
    </Providers>
  );
}

/** A story's loaders and render for the app over the budget `load` makes; the play() finds it as `loaded.app`. */
export const onBudget = (load: () => Promise<Loaded>) => ({
  loaders: [async () => ({ app: await load() })],
  render: (_args: unknown, { loaded }: { loaded: Record<string, unknown> }) => <AppScreen loaded={loaded.app as Loaded} />,
});
