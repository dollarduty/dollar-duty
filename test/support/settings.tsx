// The Settings sheet on a page, with a budget view that has only what Settings reads of it.
import { act, render } from './render';
import type { BudgetView } from '../../src/engine/budget/session';
import { SettingsSheet } from '../../src/ui/sheets/settings/settings-sheet';
import { withBudget } from './provider';

const view = (patch: Partial<BudgetView>) =>
  ({
    path: '/YNAB/Home~11111111.ynab4',
    name: 'Home',
    email: '',
    device: 'B',
    accounts: [],
    loaded: true,
    status: { kind: 'ok', problem: null, lastSync: null },
    devices: { used: 0, limit: 26, level: 'ok', devices: [] },
    waiting: 0,
    waitingElsewhere: [],
    irregular: [],
    ...patch,
  }) as unknown as BudgetView;

export async function openSettings(
  patch: Partial<BudgetView> = {},
  on: {
    onSyncAll?: () => Promise<string>;
    onSignOut?: () => void;
    onBudget?: (act: 'export' | 'rename' | 'versions' | 'delete') => void;
  } = {},
) {
  const host = document.body.appendChild(document.createElement('div'));
  await act(() =>
    render(
      withBudget(
        <SettingsSheet
          view={view(patch)}
          onSync={() => {}}
          onSyncAll={on.onSyncAll ?? (async () => '')}
          onClose={() => {}}
          onSwitchBudget={() => {}}
          onBudget={on.onBudget ?? (() => {})}
          onSignOut={on.onSignOut ?? (() => {})}
        />,
      ),
      host,
    ),
  );
  return {
    host,
    button: (text: string) =>
      [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text),
    /** Taps a button of the page on show (its label starts the button's text). */
    async tap(label: string) {
      const row = [...host.querySelectorAll<HTMLElement>('button')].find((r) =>
        r.textContent?.trim().startsWith(label),
      );
      if (!row) throw new Error(`no row "${label}"`);
      await act(() => row.click());
    },
    /** The page last pushed on the stack. */
    page: () => [...host.querySelectorAll('ios-page')].pop() as HTMLElement,
    async close() {
      await act(() => render(null, host));
      host.remove();
    },
  };
}
