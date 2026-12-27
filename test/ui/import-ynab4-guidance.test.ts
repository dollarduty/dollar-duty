// @vitest-environment happy-dom
// Import is for new YNAB and Actual. Its YNAB 4 opens Dropbox's folders, since a YNAB 4 budget is opened from there, and
// a .ynab4 zip chosen as a file gets that same way in, not YNAB's spreadsheet error or the token form.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Budgets, Choice } from '../../src/engine/budget/session';
import { YNAB4_GUIDANCE } from '../../src/engine/import';
import { YNAB4_NOT_HERE } from '../../src/engine/words/budget-picker';
import { NYNAB_IMPORT_WORDS as W } from '../../src/engine/words/nynab-import';
import { writeZip } from '../../src/engine/sync/zip';
import { BudgetEntryOverlay } from '../../src/desktop/app/BudgetChooser';
import { ImportBudget } from '../../src/desktop/app/ImportBudget';
import { DesktopProvider } from '../../src/desktop/data/context';
import { BudgetProvider, DeviceProvider } from '../../src/ui/context';
import { installIos } from '../../src/ui/kit';
import { BudgetPickerSheet } from '../../src/ui/sheets/pickers/budget-picker';
import { ImportBudgetPages } from '../../src/ui/sheets/pickers/import-budget';

let host: HTMLElement | undefined;
afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
  document.body.innerHTML = '';
});

const buttons = () => [...document.body.querySelectorAll<HTMLButtonElement>('button')];
const button = (text: string) => buttons().find((b) => b.textContent?.includes(text));
const shownText = () => document.body.textContent ?? '';
const press = (label: string) => act(() => button(label)!.click());
async function draw(what: Parameters<typeof render>[0]) {
  host = document.body.appendChild(document.createElement('div'));
  await act(() => render(what, host!));
}

const OUTSIDE = '/Clients/Other~22222222.ynab4';
const lists: Record<string, Choice[]> = {
  root: [],
  '/': [{ path: '/Clients', name: 'Clients', kind: 'folder', edited: null }],
  '/Clients': [{ path: OUTSIDE, name: 'Other', kind: 'budget', edited: null }],
};
function fakes() {
  const find = vi.fn((path?: string) =>
    Promise.resolve({ choices: lists[path ?? 'root'] ?? [], problem: null as never }),
  );
  const open = vi.fn(async () => undefined);
  const settings = { section: (_name: string, defaults: unknown) => ({ get: () => defaults, set: () => {} }) };
  return {
    find,
    open,
    budgets: { find, open } as unknown as Budgets,
    device: { settings, account: { signedIn: () => false, email: async () => '' } } as never,
  };
}

describe('Import’s YNAB4', () => {
  it('desktop: opens the budget explorer at Dropbox, and closing it goes back to Import', async () => {
    const { find, open, budgets, device } = fakes();
    await draw(
      createElement(DesktopProvider, {
        budgets,
        device,
        children: createElement(BudgetEntryOverlay, { kind: 'import', current: '', onClose: () => {} }),
      }),
    );
    await press(W.sources.ynab4.title);
    await vi.waitFor(() => expect(button('Clients')).toBeDefined());
    expect(find.mock.calls).toEqual([['/']]);
    expect(shownText()).toContain(YNAB4_NOT_HERE);
    expect(button(W.title)).toBeUndefined();

    // An empty YNAB folder doesn't send them round to Import again.
    await press('YNAB folder');
    await vi.waitFor(() => expect(shownText()).toContain('There are no YNAB4 budgets in the YNAB folder'));
    expect(button(W.title)).toBeUndefined();

    await act(() => document.body.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click());
    expect(shownText()).toContain(W.lead);

    await press(W.sources.ynab4.title);
    await vi.waitFor(() => expect(button('Clients')).toBeDefined());
    await press('Clients');
    await vi.waitFor(() => expect(button('Other')).toBeDefined());
    await press('Other');
    expect(open).toHaveBeenCalledWith(OUTSIDE);
  });

  it('phone: puts Dropbox’s folders over the Import page', async () => {
    const { budgets, device } = fakes();
    const onPick = vi.fn();
    await draw(
      createElement(
        DeviceProvider,
        { value: device },
        createElement(
          BudgetProvider,
          { value: budgets as never },
          createElement(BudgetPickerSheet, { current: null, onPick, onClose: () => {} }),
        ),
      ),
    );
    await vi.waitFor(() => expect(button('Import')).toBeDefined());
    await press('Import');
    await press(W.sources.ynab4.title);
    await vi.waitFor(() => expect(button('Clients')).toBeDefined());
    // The last page is the one on top.
    const pages = [...document.body.querySelectorAll<HTMLElement>('ios-page')];
    expect(pages.at(-2)?.dataset.page).toBe('import-budget');
    expect(pages.at(-1)?.dataset.folder).toBe('/');
    expect(shownText()).toContain(YNAB4_NOT_HERE);
    await press('Clients');
    await vi.waitFor(() => expect(button('Other')).toBeDefined());
    await press('Other');
    expect(onPick).toHaveBeenCalledWith(OUTSIDE);
  });

  it('phone: Back goes one step at a time, from a file to the token to the three apps, and forgets the token', async () => {
    installIos();
    const { budgets, device } = fakes();
    await draw(
      createElement(
        DeviceProvider,
        { value: device },
        createElement(
          BudgetProvider,
          { value: budgets as never },
          createElement(BudgetPickerSheet, { current: null, onPick: () => {}, onClose: () => {} }),
        ),
      ),
    );
    await vi.waitFor(() => expect(button('Import')).toBeDefined());
    const top = () => [...document.body.querySelectorAll<HTMLElement>('ios-page')].at(-1)?.dataset.page;
    const back = () =>
      act(() =>
        document.body.querySelector('ios-nav-stack')!.shadowRoot!.querySelector<HTMLButtonElement>('.back')!.click(),
      );
    const token = () => document.body.querySelector<HTMLInputElement>('input[aria-label="YNAB access token"]');
    await press('Import');
    await press(W.sources.ynab.title);
    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(token()!, 'made-up');
      token()!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press(W.useFile);
    expect(top()).toBe('import-file');
    await back();
    expect(top()).toBe('import-ynab');
    await back();
    expect(top()).toBe('import-budget');
    await press(W.sources.ynab.title);
    expect(token()!.value).toBe('');
    await back();
    await press(W.sources.actual.title);
    await back();
    expect(top()).toBe('import-budget');
    await back();
    expect(top()).toBeUndefined();
  });

  it.each(['desktop', 'phone'] as const)(
    '%s: a .ynab4 zip chosen as a file is named, with the way to open the budget',
    async (which) => {
      const onOpenYnab4 = vi.fn();
      await draw(
        which === 'desktop'
          ? createElement(ImportBudget, { onCancel: () => {}, onOpenYnab4 })
          : createElement(ImportBudgetPages, { onImported: () => {}, onOpenYnab4 }),
      );
      await press(W.sources.actual.title);
      const bytes = await writeZip(
        ['Budget.yfull', 'Budget.ymeta'].map((f) => ({
          name: `Home~D293CE43.ynab4/${f}`,
          data: new TextEncoder().encode('{}'),
          modified: new Date(2026, 0, 1),
        })),
      );
      const file = {
        name: 'Home.zip',
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      } as unknown as File;
      const input = document.body.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, 'files', { configurable: true, value: [file] });
      await act(() => {
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });

      await vi.waitFor(() => expect(shownText()).toContain('This ZIP holds a YNAB4 budget, not an nYNAB plan.'));
      expect(shownText()).toContain(YNAB4_GUIDANCE);
      expect(document.body.querySelector('input[aria-label="YNAB access token"]')).toBeNull();
      await press(W.openYnab4);
      expect(onOpenYnab4).toHaveBeenCalledOnce();
    },
  );
});
