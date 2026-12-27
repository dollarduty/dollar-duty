// What a story draws a screen inside: the providers src/ui/shell/app.tsx gives every screen (the device, what the screens
// remember, the budgets, the open budget), in the same order, and the page's .app frame. Keep it in step with App: a
// screen that works here and not there would make the story a lie. Only stories import this (test/architecture.test.ts).
import { type ReactNode, useEffect, useState } from 'react';
import type { Budgets, BudgetView, OpenBudget } from '../../engine/budget/session';
import { BudgetProvider, createUiMemory, DeviceProvider, OpenBudgetProvider, UiMemoryProvider } from '../context';
import type { Device } from './demo';

/** The open budget, redrawn whenever the budgets change, as App's useWatchedOpenBudget does. */
function useWatchedOpenBudget(budgets: Budgets): OpenBudget {
  const [, redraw] = useState(0);
  useEffect(() => {
    const stop = budgets.watch(() => redraw((n) => n + 1));
    redraw((n) => n + 1);
    return stop;
  }, [budgets]);
  return budgets.opened();
}

/**
 * The providers App gives a screen, around `children`. `children` is a function of the open budget and its view, so a
 * story draws a screen with the props the shell would give it, and redraws when the budget changes.
 */
export function Providers({
  budgets,
  device,
  children,
}: {
  budgets: Budgets;
  device: Device;
  children: (open: OpenBudget, view: BudgetView) => ReactNode;
}) {
  const [memory] = useState(createUiMemory);
  return (
    <DeviceProvider value={device}>
      <UiMemoryProvider value={memory}>
        <BudgetProvider value={budgets}>
          <Opened budgets={budgets}>{children}</Opened>
        </BudgetProvider>
      </UiMemoryProvider>
    </DeviceProvider>
  );
}

function Opened({
  budgets,
  children,
}: {
  budgets: Budgets;
  children: (open: OpenBudget, view: BudgetView) => ReactNode;
}) {
  const open = useWatchedOpenBudget(budgets);
  const view = open.view();
  return (
    <div className="app">
      <OpenBudgetProvider value={open}>{children(open, view)}</OpenBudgetProvider>
    </div>
  );
}
