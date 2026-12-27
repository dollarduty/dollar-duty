// Keeping the shared settings (shared.ts) with whichever budget is open.
import type { Settings } from './index';
import type { Shared } from './shared';

/** The budget the settings are kept with: whichever is open. */
export interface SettingsKeeper {
  /** The settings the open budget holds, by name; none before any was kept with it. */
  settings(): Record<string, boolean>;
  keep(changed: Partial<Shared>, others: Partial<Shared>): void;
  watch(changed: () => void): () => void;
}

/** Keeps the device's shared settings and the open budget's the same: a choice here goes to the budget, the budget's come here. */
export function keepWithBudget(settings: Settings, budget: SettingsKeeper): () => void {
  let last = '{}';
  const take = () => {
    const held = budget.settings();
    const now = JSON.stringify(held);
    if (now === last) return;
    last = now;
    settings.shared.adopt(held);
  };
  take();
  const stops = [
    budget.watch(take),
    settings.shared.onChosen((changed) => budget.keep(changed, settings.shared.get())),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}
