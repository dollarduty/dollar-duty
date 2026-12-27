// The only place the desktop UI meets the engine: the budgets and the device the entry made, the open budget's view
// (re-read whenever the budgets change, here or in another tab), and the one way to change it. Components read numbers
// from the view and send Changes; none of them works a number out itself.
import { createContext, type ReactNode, useCallback, useContext, useMemo, useSyncExternalStore } from 'react';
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

/** Sends a change to the open budget: the engine applies it, records it for undo, and the next sync uploads it. */
export function useChange(): (change: Change) => Saved {
  const open = useOpenBudget();
  return useCallback((change: Change) => open.change(change), [open]);
}
