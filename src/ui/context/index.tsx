// The React bindings: the phone's budgets, the open budget and the device, handed to the screens by the shell. The
// budget and the prefs know nothing of React; this is the one module that does. src/main.tsx makes the budgets and the
// device, the shell provides them here, and a screen reads them through these hooks and never through the adapters.
import { type ComponentType, createContext, useContext, useEffect, useState } from 'react';
import type { Budgets, OpenBudget } from '../../engine/budget/session';
import type { Account, Device } from '../../engine/prefs/device';
import { arrive, createUiMemory, here, type UiMemory } from './ui-memory';
export { arrive, createUiMemory, here, type UiMemory };

const BudgetContext = createContext<Budgets | null>(null);
const OpenBudgetContext = createContext<OpenBudget | null>(null);
const DeviceContext = createContext<Device | null>(null);

/** Hands this phone's budgets to every screen below it. */
export const BudgetProvider = BudgetContext.Provider;
/** Hands the open budget to every screen below it: the shell provides it under the screen it shows. */
export const OpenBudgetProvider = OpenBudgetContext.Provider;
/** Hands the device to every screen below it. */
export const DeviceProvider = DeviceContext.Provider;

/** The phone's budgets the shell provides. Throws when no BudgetProvider is above the caller. */
export function useBudget(): Budgets {
  const budgets = useContext(BudgetContext);
  if (!budgets) throw new Error('useBudget() needs a BudgetProvider above it: the shell provides the budgets');
  return budgets;
}

/** The open budget the shell provides. Throws when no OpenBudgetProvider is above the caller. */
export function useOpenBudget(): OpenBudget {
  const open = useContext(OpenBudgetContext);
  if (!open)
    throw new Error('useOpenBudget() needs an OpenBudgetProvider above it: the shell provides the open budget');
  return open;
}

/** The phone the shell provides. Throws when no DeviceProvider is above the caller. */
export function useDevice(): Device {
  const device = useContext(DeviceContext);
  if (!device) throw new Error('useDevice() needs a DeviceProvider above it: the shell provides the device');
  return device;
}

/**
 * The quiet "Report a Problem" a screen shows where something it did failed. The shell provides it (ui/sheets/settings
 * makes it), as the pickers can't reach that folder; without a provider nothing shows. `what` names the failure ("import-failed").
 */
const ReportContext = createContext<ComponentType<{ what: string }>>(() => null);
export const ReportProvider = ReportContext.Provider;
export function ReportOffer({ what }: { what: string }) {
  const Offer = useContext(ReportContext);
  return <Offer what={what} />;
}

const fallbackMemory = createUiMemory();
const UiMemoryContext = createContext<UiMemory | null>(null);
/** Gives the screens below it what they remember for the session. The shell provides it. */
export const UiMemoryProvider = UiMemoryContext.Provider;
/** What the screens remember for the session. */
export function useUiMemory(): UiMemory {
  return useContext(UiMemoryContext) ?? fallbackMemory;
}

/** The email as last read, per account, kept for the session so a screen that opens again shows it at once. */
const knownEmails = new WeakMap<Account, string>();

/** The Dropbox account's email while this phone is signed in, and '' before it is read or after signing out. */
export function useAccountEmail(): string {
  const { account } = useDevice();
  const signedIn = account.signedIn();
  const [email, setEmail] = useState(knownEmails.get(account) ?? '');
  useEffect(() => {
    if (!signedIn) {
      knownEmails.delete(account);
      setEmail('');
      return;
    }
    let live = true;
    account.email().then(
      (e) => {
        knownEmails.set(account, e);
        if (live) setEmail(e);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [signedIn]);
  return signedIn ? email : '';
}
