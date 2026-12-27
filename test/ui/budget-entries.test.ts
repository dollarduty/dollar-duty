// @vitest-environment happy-dom
// Wherever a person chooses a budget, Import budget and New budget are offered directly, in the same words and order:
// the desktop budget name menu, the phone's Open Budgets sheet and Settings. They are shared (views/budget-actions).
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Choice } from '../../src/engine/budget/session';
import { createSettings } from '../../src/engine/prefs';
import type { Account, Device } from '../../src/engine/prefs/device';
import { BudgetProvider, DeviceProvider } from '../../src/ui/context';
import { BudgetName } from '../../src/desktop/app/BudgetMenu';
import { BudgetPickerSheet } from '../../src/ui/sheets/pickers/budget-picker';
import type { Budget } from '../support/one-budget';
import { openSettings } from '../support/settings';

const store = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};

let host: HTMLElement | undefined;
afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  for (const el of document.querySelectorAll('.k-popover, [role="menu"]')) el.remove();
});

async function showPicker(choices: Choice[]) {
  const settings = createSettings(store() as never, { prefix: 't.', defaultAppKey: '' });
  const account = { signedIn: () => true, email: async () => 'new@example.com' } as unknown as Account;
  const budget = { find: () => Promise.resolve({ choices, problem: '' }) } as unknown as Budget;
  host = document.body.appendChild(document.createElement('div'));
  await act(() =>
    render(
      createElement(
        DeviceProvider,
        { value: { account, settings } as unknown as Device },
        createElement(
          BudgetProvider,
          { value: budget },
          createElement(BudgetPickerSheet, { current: null, onPick: () => {}, onClose: () => {} }),
        ),
      ),
      host!,
    ),
  );
}

describe('the ways into a budget where budgets are chosen', () => {
  it('phone Open Budgets offers Import budget then New budget, then the other folders, and opens each', async () => {
    await showPicker([{ path: '/YNAB/Home~11111111.ynab4', name: 'Home', kind: 'budget', edited: null }]);
    await vi.waitFor(() => expect(host!.textContent).toContain('Home'));
    const actions = [...host!.querySelectorAll<HTMLButtonElement>('.ios-row.tinted')];
    expect(actions.map((b) => b.textContent?.trim())).toEqual([
      'Import budget…',
      'New budget…',
      'Choose Another Folder…',
    ]);
    // It is done here: nothing sends them to Settings for it.
    expect(host!.textContent).not.toContain('Settings');
    await act(() => actions[2]!.click());
    expect(host!.querySelector('ios-page[data-folder="/"]')).not.toBeNull();
    await act(() => actions[0]!.click());
    expect(host!.querySelector('ios-page[data-page="import-budget"]')?.getAttribute('heading')).toBe('Import budget');
  });

  it('phone Open Budgets offers the same two entries when Dropbox has no budgets', async () => {
    await showPicker([]);
    await vi.waitFor(() => expect(host!.textContent).toContain('No Budgets Found'));
    const actions = [...host!.querySelectorAll<HTMLButtonElement>('.ios-empty-button')].map((b) =>
      b.textContent?.trim(),
    );
    expect(actions).toEqual(['Import budget…', 'New budget…', 'Choose a Folder']);
  });

  it('phone Settings uses the same words and opens the New budget form', async () => {
    const settings = await openSettings();
    const rows = [...settings.host.querySelectorAll<HTMLButtonElement>('.ios-row')].map((b) => b.textContent?.trim());
    expect(rows).toContain('Import budget…');
    expect(rows).toContain('New budget…');
    await settings.tap('New budget…');
    expect(settings.page().getAttribute('heading')).toBe('New Budget');
    expect(settings.page().querySelector('input[aria-label="Budget name"]')).not.toBeNull();
    await settings.close();
  });

  it('desktop budget menu offers Import budget and New budget beside Switch budget', async () => {
    const onImport = vi.fn();
    const onNew = vi.fn();
    host = document.body.appendChild(document.createElement('div'));
    await act(() =>
      render(
        createElement(BudgetName, {
          name: 'Home',
          path: '/YNAB/Home~11111111.ynab4',
          onSwitch: () => {},
          onImport,
          onNew,
        }),
        host!,
      ),
    );
    const trigger = host.querySelector<HTMLButtonElement>('.dd-budget-name')!;
    await act(() => trigger.click());
    await vi.waitFor(() => expect(document.querySelector('[role="menu"]')).not.toBeNull());
    const menu = [...document.querySelectorAll<HTMLElement>('[role="menuitem"], .k-menu-item')];
    expect(menu.map((m) => m.textContent?.trim())).toEqual(
      expect.arrayContaining(['Switch budget…', 'Import budget…', 'New budget…']),
    );
    expect(menu.map((m) => m.textContent?.trim()).indexOf('Import budget…')).toBeLessThan(
      menu.map((m) => m.textContent?.trim()).indexOf('New budget…'),
    );
    await act(() => menu.find((m) => m.textContent?.trim() === 'Import budget…')!.click());
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onNew).not.toHaveBeenCalled();
  });
});
