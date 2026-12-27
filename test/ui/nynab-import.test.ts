// @vitest-environment happy-dom
// Importing from new YNAB: its own numbers are kept, with no question about it on either view. Where they can't be, YNAB 4's
// are offered, and the phone then leaves a short explanation of what differs where it lands after the import.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Device } from '../../src/engine/prefs/device';
import { SITE } from '../../src/engine/prefs/site';
import { MemoryIO } from '../../src/engine/sync';
import { RULES_WORDS } from '../../src/engine/budget/model';
import type { ImportTour } from '../../src/engine/words/import-tour';
import { importNoteLines, importWordsFor, NYNAB_IMPORT_WORDS as W } from '../../src/engine/words/nynab-import';
import { DesktopProvider } from '../../src/desktop/data/context';
import { ImportBudget } from '../../src/desktop/app/ImportBudget';
import { ImportBudgetPages } from '../../src/ui/sheets/pickers/import-budget';
import { BudgetTab } from '../../src/ui/tabs/budget/budget-tab';
import { BudgetProvider, DeviceProvider, OpenBudgetProvider } from '../../src/ui/context';
import { importTourStore } from '../../src/ui/sheets/pickers/import-tour-store';
import { installIos } from '../../src/ui/kit';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

installIos();

const P = importWordsFor();

const PLAN = readFileSync(join(__dirname, '../fixtures/nynab/example-plan.json'), 'utf8');

function setup() {
  const io = new MemoryIO();
  const origin = new Origin(io);
  origin.now = new Date(2026, 10, 21, 12).getTime();
  const budget = createBudget(origin.tab(io));
  const device = {
    settings: origin.settings,
    builtInAppKey: false,
    storageKept: () => true,
    account: origin.account,
    view: origin.view,
    site: SITE,
  } as unknown as Device;
  return { io, origin, budget, device };
}

let host: HTMLElement | undefined;
afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 10, 21, 12) });
});
afterEach(() => vi.useRealTimers());

const text = (el: Element | null) => el?.textContent?.replace(/[\s⁨⁩]+/g, ' ').trim() ?? '';

async function pickFile(el: HTMLElement, plan = PLAN) {
  const press = (words: string) =>
    act(() =>
      [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(words))!.click(),
    );
  await press(W.sources.ynab.title);
  await press(W.useFile);
  const input = el.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('no plan file input');
  const file = new File([plan], 'plan.json', { type: 'application/json' });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await Promise.resolve();
  });
  await vi.waitFor(() => expect(el.textContent).toContain(W.preview.accountsRow));
}

/** The plan with a month whose Ready to Assign its own figures don't add up to, so new YNAB's numbers can't be kept. */
function unkeepable() {
  const wrong = JSON.parse(PLAN);
  (wrong.data.plan ?? wrong.data.budget).months.at(-1).to_be_budgeted += 10_000;
  return JSON.stringify(wrong);
}

async function useYnab4() {
  const button = () =>
    [...host!.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === RULES_WORDS.importInstead.button,
    );
  await vi.waitFor(() => expect(button()).toBeDefined());
  await act(() => button()!.click());
}

function phoneTree(budget: ReturnType<typeof createBudget>, device: Device, child: ReactNode) {
  return createElement(
    DeviceProvider,
    { value: device },
    createElement(
      BudgetProvider,
      { value: budget },
      createElement(OpenBudgetProvider, { value: budget.opened() }, child),
    ),
  );
}

describe('the nYNAB import preview', () => {
  it.each(['phone', 'desktop'] as const)('%s: keeps nYNAB’s own numbers, asking nothing about YNAB4', async (which) => {
    const { budget, device } = setup();
    host = document.body.appendChild(document.createElement('div'));
    let imported = '';
    await act(() =>
      render(
        which === 'desktop'
          ? createElement(DesktopProvider, {
              budgets: budget,
              device,
              children: createElement(ImportBudget, { onOpenYnab4: () => {}, onCancel: () => {} }),
            })
          : phoneTree(
              budget,
              device,
              createElement(ImportBudgetPages, {
                onOpenYnab4: () => {},
                onImported: (path) => {
                  imported = path;
                },
              }),
            ),
        host!,
      ),
    );
    await pickFile(host);
    const button = () =>
      [...host!.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        b.textContent?.includes(W.preview.importButton),
      )!;
    // Ready to import at once: no choice is waiting to be made.
    await vi.waitFor(() => expect(button().disabled).toBe(false));
    expect(text(host)).toContain(P.footer);
    expect(host.querySelectorAll('input[type="radio"]')).toHaveLength(0);
    expect(text(host)).not.toContain('Will you also use');
    expect(text(host)).not.toContain(RULES_WORDS.importInstead.button);
    expect(text(host)).not.toContain(P.differenceBody);
    await act(() => button().click());
    await vi.waitFor(() => expect(which === 'desktop' ? budget.view().loaded : imported !== '').toBe(true), {
      timeout: 5000,
    });
    if (which === 'phone') await budget.open(imported);
    await vi.waitFor(() => expect(budget.view().loaded).toBe(true));
    expect(budget.view().rules).toBe('nynab');
  });

  it('keeps a short explanation on the phone and shows it where the phone lands, until Done', async () => {
    const { origin, budget, device } = setup();
    host = document.body.appendChild(document.createElement('div'));
    let imported = '';
    await act(() =>
      render(
        phoneTree(
          budget,
          device,
          createElement(ImportBudgetPages, {
            onOpenYnab4: () => {},
            onImported: (path) => {
              imported = path;
            },
          }),
        ),
        host!,
      ),
    );
    await pickFile(host, unkeepable());
    await useYnab4();
    await vi.waitFor(() => expect(text(host!)).toContain(P.differenceBody));
    const importButton = [...host.querySelectorAll<HTMLButtonElement>('button.ios-row')].find((b) =>
      b.textContent?.includes(W.preview.importButton),
    );
    if (!importButton) throw new Error('no Import budget button');
    await act(() => importButton.click());
    await vi.waitFor(() => expect(imported).not.toBe(''));
    const tour = importTourStore(origin.settings).kept(imported);
    expect(tour).not.toBeNull();
    expect(tour?.seen).toBe(false);
    expect(tour?.accounts).toBeGreaterThan(0);
    expect(tour?.walks.length).toBeGreaterThan(0);

    await budget.open(imported);
    await vi.waitFor(() => expect(budget.view().loaded).toBe(true));
    await act(() => render(null, host!));
    host.remove();
    host = document.body.appendChild(document.createElement('div'));
    await act(() =>
      render(
        phoneTree(
          budget,
          device,
          createElement(BudgetTab, { view: budget.view() as never, onChange: () => undefined, onSettings: () => {} }),
        ),
        host!,
      ),
    );
    expect(text(host)).toContain(P.noteTitle);
    for (const line of importNoteLines(tour as ImportTour, () => true)) {
      // The note's first line is fixed; the difference line follows the budget's figures.
      if (line.startsWith('All ')) expect(text(host)).toContain(line);
    }
    expect(text(host)).toContain('Available to Budget differs from YNAB’s Ready to Assign');
    const done = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === W.note.done,
    );
    if (!done) throw new Error('no Done button on the import note');
    await act(() => done.click());
    expect(host.textContent).not.toContain(P.noteTitle);
    expect(importTourStore(origin.settings).kept(imported)?.seen).toBe(true);
  });

  it('offers YNAB4’s where nYNAB’s can’t be kept', async () => {
    const { budget, device } = setup();
    host = document.body.appendChild(document.createElement('div'));
    await act(() =>
      render(
        createElement(DesktopProvider, {
          budgets: budget,
          device,
          children: createElement(ImportBudget, { onOpenYnab4: () => {}, onCancel: () => {} }),
        }),
        host!,
      ),
    );
    await pickFile(host, unkeepable());
    await vi.waitFor(() => expect(text(host!)).toContain(W.preview.problems));
    expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    await useYnab4();
    // Import waits for the conversion to YNAB 4's.
    await vi.waitFor(() =>
      expect(host!.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false),
    );
  });

  it.each(['desktop', 'phone'] as const)(
    '%s: goes on by itself from a pasted token, and past the plan list when there is one plan',
    async (which) => {
      const { budget, device } = setup();
      const plan = JSON.parse(PLAN).data;
      const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
        const { id, name } = plan.plan ?? plan.budget;
        const body = /\/(plans|budgets)(\?.*)?$/.test(String(url))
          ? { data: { plans: [{ id, name }], budgets: [{ id, name }] } }
          : JSON.parse(PLAN);
        return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
      try {
        host = document.body.appendChild(document.createElement('div'));
        await act(() =>
          render(
            which === 'desktop'
              ? createElement(DesktopProvider, {
                  budgets: budget,
                  device,
                  children: createElement(ImportBudget, { onOpenYnab4: () => {}, onCancel: () => {} }),
                })
              : phoneTree(
                  budget,
                  device,
                  createElement(ImportBudgetPages, { onOpenYnab4: () => {}, onImported: () => {} }),
                ),
            host!,
          ),
        );
        await act(() =>
          [...host!.querySelectorAll<HTMLButtonElement>('button')]
            .find((b) => b.textContent?.includes(W.sources.ynab.title))!
            .click(),
        );
        const field = host.querySelector<HTMLInputElement>(`input[aria-label="${W.tokenLabel}"]`)!;
        const paste = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), {
          clipboardData: { getData: () => ' made-up-token ' },
        });
        await act(async () => {
          field.dispatchEvent(paste);
        });
        await vi.waitFor(() => expect(text(host!)).toContain(W.preview.accountsRow));
      } finally {
        fetched.mockRestore();
      }
    },
  );
});
