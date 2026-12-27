// The budget the shell gives the screens, for a test that renders a screen on its own: an empty budget that holds
// nothing and reaches no folder, over a phone whose settings live in the same browser origin, so nothing is kept
// outside the test.
import { SITE } from '../../src/engine/prefs/site';
import type { ReactNode } from 'react';
import { BudgetProvider, DeviceProvider, OpenBudgetProvider } from '../../src/ui/context';
import { createBudget } from './one-budget';
import type { Prefs } from '../../src/engine/prefs';
import type { Device } from '../../src/engine/prefs/device';
import { installIos } from '../../src/ui/kit';
import { TAB_CHOICES } from '../../src/ui/tabs/budget/tab-choices';
import { MemoryIO } from '../../src/engine/sync';
import { Origin } from './origin';

installIos();
const origin = new Origin(new MemoryIO());
const budget = createBudget(origin.tab());
const device: Device = {
  settings: origin.settings,
  builtInAppKey: false,
  storageKept: () => origin.kept,
  account: origin.account,
  bank: origin.bank,
  view: origin.view,
  site: SITE,
};

/** Sets settings on the fake phone before a screen mounts, so the screen starts from them. */
export function setPhonePrefs(patch: Partial<Prefs>) {
  origin.settings.prefs.set(patch);
}

/** This fake phone's settings as they are now, for a test to check what a screen saved. */
export const phonePrefs = () => origin.settings.prefs.get();

/** Opens the budget the screens above the test show, as the app opens one before its screens can change it. */
export function openTestBudget(path: string) {
  budget.open(path);
}

/** The choices the budget keeps on the fake phone (its device name and default accounts), as they are now. */
export const phoneBudgetChoices = () => origin.choices.get();

/** The Budget tab's section of the fake phone's settings, as the tab itself reads and writes it. */
export const phoneTabChoices = () => origin.settings.section(TAB_CHOICES.name, TAB_CHOICES.defaults);

/** Forgets what the fake phone keeps and its settings, so the next test starts from a phone with nothing on it. */
export function clearPhone() {
  origin.data.clear();
}

/** `node`, with the empty budget and this phone's settings above it, as a screen gets them from the app. */
export function withBudget(node: ReactNode) {
  return (
    <DeviceProvider value={device}>
      <BudgetProvider value={budget}>
        <OpenBudgetProvider value={budget.opened()}>{node}</OpenBudgetProvider>
      </BudgetProvider>
    </DeviceProvider>
  );
}

/** Which view the fake phone gets, and the override its screens keep. */
export function phoneView() {
  return origin.view;
}
