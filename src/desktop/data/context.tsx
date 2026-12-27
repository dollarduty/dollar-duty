// The only place the desktop UI meets the engine: the budgets and the device the entry made, the open budget's view
// (re-read whenever the budgets change, here or in another tab), and the one way to change it. Components read numbers
// from the view and send Changes; none of them works a number out itself.
import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useSyncExternalStore } from 'react';
import type { Budgets, BudgetView, OpenBudget, Saved } from '../../engine/budget/session';
import type { Change } from '../../engine/budget/changes';
import type { Device } from '../../engine/prefs/device';
import { viewReader, type ViewReader } from './view-reader';

interface Desktop {
  budgets: Budgets;
  device: Device;
  reader: ViewReader;
}

const DesktopContext = createContext<Desktop | null>(null);

export function DesktopProvider({ budgets, device, children }: Omit<Desktop, 'reader'> & { children: ReactNode }) {
  const desktop = useMemo(() => ({ budgets, device, reader: viewReader(budgets) }), [budgets, device]);
  return <DesktopContext.Provider value={desktop}>{children}</DesktopContext.Provider>;
}

function useDesktop(): Desktop {
  const desktop = useContext(DesktopContext);
  if (!desktop) throw new Error('DesktopProvider is missing');
  return desktop;
}

export const useBudgets = (): Budgets => useDesktop().budgets;
export const useDevice = (): Device => useDesktop().device;

/** The open budget, kept current: a change, a sync or another budget opened redraws whoever reads it. */
export function useOpenBudget(): OpenBudget {
  const { budgets, reader } = useDesktop();
  return useSyncExternalStore(reader.subscribe, () => budgets.opened());
}

/** What the open budget shows now. The engine hands out the same object until something changes. */
export function useView(): BudgetView {
  const open = useOpenBudget();
  const { reader } = useDesktop();
  return useSyncExternalStore(reader.subscribe, () => reader.view(open));
}

const sameFields = (a: object, b: object) => {
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => k in y && Object.is(x[k], y[k]));
};

/**
 * What `pick` takes from the view, the same object until one of its fields changes. For what a page draws many of: every
 * change makes a new view, and a register's rows that each read it whole were all drawn again for an edit to one. So
 * pick figures, words and the currency, never a list, which each view makes anew.
 */
export function useViewPart<T extends object>(pick: (view: BudgetView) => T): T {
  const open = useOpenBudget();
  const { reader } = useDesktop();
  const last = useRef<T | null>(null);
  return useSyncExternalStore(reader.subscribe, () => {
    const next = pick(reader.view(open));
    if (!last.current || !sameFields(last.current, next)) last.current = next;
    return last.current;
  });
}

/** The budget's currency, for what draws figures and needs nothing else of the view. */
export const useCurrency = (): BudgetView['currency'] => useViewPart((view) => view.currency);

/** Reads the view as it is when called: for a handler, in something not drawn again for every change (useViewPart). */
export function useViewNow(): () => BudgetView {
  const open = useOpenBudget();
  const { reader } = useDesktop();
  return useCallback(() => reader.view(open), [open, reader]);
}

/** What a page works out from the open budget beyond its view. */
type Reads = Pick<
  OpenBudget,
  'activity' | 'importPreview' | 'olderRows' | 'report' | 'reportChoices' | 'reportItems' | 'runningBalances' | 'search'
>;

const readsOf = (open: OpenBudget, view: BudgetView): Reads & { view: BudgetView } => ({
  view,
  activity: (...a) => open.activity(...a),
  importPreview: (...a) => open.importPreview(...a),
  olderRows: (...a) => open.olderRows(...a),
  report: (...a) => open.report(...a),
  reportChoices: (...a) => open.reportChoices(...a),
  reportItems: (...a) => open.reportItems(...a),
  runningBalances: (...a) => open.runningBalances(...a),
  search: (...a) => open.search(...a),
});

/**
 * The open budget's reads, for a useMemo that lists them: a new object whenever the budget changes, so what was read is
 * read again. The open budget itself stays the same object through every change, so a useMemo on it alone goes stale.
 */
export function useReads(): Reads {
  const open = useOpenBudget();
  const view = useView();
  return useMemo(() => readsOf(open, view), [open, view]);
}

/** Sends a change to the open budget: the engine applies it, records it for undo, and the next sync uploads it. */
export function useChange(): (change: Change) => Saved {
  const open = useOpenBudget();
  return useCallback((change: Change) => open.change(change), [open]);
}
