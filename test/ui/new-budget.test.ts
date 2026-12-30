// @vitest-environment happy-dom
// Create New Budget, from the list of budgets: the form offers only what YNAB 4 offers, starts from the last choices (or
// the phone's language), refuses a name desktop refuses before anything is written, and hands the new budget's path to
// the screen, which opens it as it opens any budget it is given.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Choice } from '../../src/engine/budget/session';
import { currencyCultureFor, desktopCultureFor } from '../../src/engine/budget/model';
import { createSettings } from '../../src/engine/prefs';
import type { Account, Device } from '../../src/engine/prefs/device';
import { BudgetProvider, DeviceProvider } from '../../src/ui/context';
import { BudgetPickerSheet } from '../../src/ui/sheets/pickers/budget-picker';
import { NEW_BUDGET_CHOICES, newBudgetChoices as startingChoices, STARTER_CATEGORIES } from '../../src/engine/edit';
import type { Budget } from '../support/one-budget';

describe('the choices a new budget starts from', () => {
  it('maps the phone’s language to a culture YNAB4 has', () => {
    expect(desktopCultureFor('en-GB').name).toBe('en_GB');
    expect(desktopCultureFor('en-IN').name).toBe('hi_IN');
    expect(desktopCultureFor('de').name).toBe('de_DE');
    expect(desktopCultureFor('en').name).toBe('en_US');
    expect(desktopCultureFor('zz').name).toBe('en_US');
  });

  it('are the last ones kept, unless YNAB4 has no such culture', () => {
    expect(startingChoices({ type: 'Business', currencyLocale: 'de_DE', dateLocale: 'en_GB' }, 'en-US')).toEqual({
      type: 'Business',
      currencyLocale: 'de_DE',
      dateLocale: 'en_GB',
      look: { number: '123.456,78', placement: 'after' },
    });
    expect(startingChoices({ type: '', currencyLocale: 'en_IN', dateLocale: '' }, 'en-IN')).toEqual({
      type: 'Personal',
      currencyLocale: 'hi_IN',
      dateLocale: 'hi_IN',
      look: { number: '1,23,456.78', placement: 'before' },
    });
  });

  it('take a currency’s main format, or the phone’s or the date format’s own', () => {
    expect(currencyCultureFor('INR', [])?.name).toBe('hi_IN');
    expect(currencyCultureFor('EUR', ['en_US', 'fr_FR'])?.name).toBe('fr_FR');
    expect(currencyCultureFor('EUR', ['en_IE'])?.name).toBe('en_IE');
    expect(currencyCultureFor('JPY', [])?.name).toBe('ja_JP');
  });
});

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
});

async function show(
  create: (b: unknown) => Promise<string>,
  choices: Choice[] = [],
  listing = true,
  { usual = 'ynab4', kept = store() } = {},
) {
  const settings = createSettings(kept as never, { prefix: 't.', defaultAppKey: '' });
  const account = { signedIn: () => true, email: async () => 'new@example.com' } as unknown as Account;
  const budget = {
    find: () => (listing ? Promise.resolve({ choices, problem: '' }) : new Promise(() => {})),
    create: vi.fn(create),
    newBudgetRules: async () => usual,
  } as unknown as Budget;
  const onPick = vi.fn();
  host = document.body.appendChild(document.createElement('div'));
  await act(() =>
    render(
      createElement(
        DeviceProvider,
        { value: { account, settings } as unknown as Device },
        createElement(
          BudgetProvider,
          { value: budget },
          createElement(BudgetPickerSheet, { current: null, onPick, onClose: () => {} }),
        ),
      ),
      host!,
    ),
  );
  return { settings, budget, onPick };
}
const button = (text: string) =>
  [...host!.querySelectorAll('button')].find((b) => b.textContent?.includes(text)) as HTMLButtonElement | undefined;
const field = () => host!.querySelector('input[aria-label="Budget name"]') as HTMLInputElement;
const select = (label: string) => host!.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement;

async function openForm(choices: Choice[] = [], from?: Parameters<typeof show>[3]) {
  const shown = await show(async () => '/YNAB/My Budget~ABCDEF12.ynab4', choices, true, from);
  const way = () => button('New budget…');
  await vi.waitFor(() => expect(way()).toBeTruthy());
  await act(() => way()!.click());
  return shown;
}

describe('the New Budget page', () => {
  it('is not offered while the budgets are still loading, and is offered under the list once they load', async () => {
    await show(async () => '', [], false);
    expect(button('New budget…')).toBeUndefined();
    expect(button('Import budget…')).toBeUndefined();
    await act(() => render(null, host!));
    host!.remove();
    await show(async () => '', [{ path: '/YNAB/Home~11111111.ynab4', name: 'Home', kind: 'budget', edited: null }]);
    await vi.waitFor(() => expect(host!.textContent).toContain('Home'));
    expect(button('New budget…')).toBeDefined();
    expect(button('Import budget…')).toBeDefined();
  });

  it('is offered beside the budgets, and from an empty YNAB folder', async () => {
    await openForm([{ path: '/YNAB/Home~11111111.ynab4', name: 'Home', kind: 'budget', edited: null }]);
    expect(field().value).toBe('My Budget');
    await act(() => render(null, host!));
    host!.remove();
    await openForm();
    expect(field()).not.toBeNull();
  });

  it('offers YNAB4’s currencies, and nYNAB’s formats for every one of them', async () => {
    await openForm();
    expect(select('Currency').options.length).toBe(104);
    expect(select('Date Format').options.length).toBe(7);
    expect(select('Currency Placement').options.length).toBe(3);
    await act(() => {
      select('Currency').value = 'INR';
      select('Currency').dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(select('Number Format').options.length).toBe(8);
    expect(select('Number Format').value).toBe('1,23,456.78');
  });

  it('refuses a name YNAB4 refuses before anything is written', async () => {
    const { budget } = await openForm();
    await act(() => {
      field().value = 'Home: 2';
      field().dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(host!.textContent).toContain('cannot contain');
    expect(button('Create Budget')!.disabled).toBe(true);
    await act(() => button('Create Budget')!.click());
    expect(budget.create).not.toHaveBeenCalled();
  });

  it('creates the budget, keeps the choices, and hands its path to be opened', async () => {
    const { budget, onPick, settings } = await openForm();
    await act(() => {
      field().value = 'Shop & Co';
      field().dispatchEvent(new Event('input', { bubbles: true }));
      select('Date Format').value = 'DD.MM.YYYY';
      select('Date Format').dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(() => button('Create Budget')!.click());
    await vi.waitFor(() => expect(onPick).toHaveBeenCalledWith('/YNAB/My Budget~ABCDEF12.ynab4'));
    expect(budget.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Shop & Co',
        type: 'Personal',
        dateLocale: 'de_DE',
        rules: 'ynab4',
        categories: STARTER_CATEGORIES,
      }),
    );
    expect(host!.textContent).not.toMatch(/Starting Categories|YNAB4 on a computer/);
    expect(settings.section(NEW_BUDGET_CHOICES.name, NEW_BUDGET_CHOICES.defaults).get().dateLocale).toBe('de_DE');
  });

  it('starts on the rules that fit their budgets, then on the ones last picked', async () => {
    const kept = store();
    const chosen = () => host!.querySelector('[role="radio"][aria-checked="true"]')?.textContent;
    const again = async (usual: string) => {
      if (host) await act(() => render(null, host!));
      host?.remove();
      return openForm([], { usual, kept });
    };
    const create = async ({ budget, onPick }: Awaited<ReturnType<typeof openForm>>) => {
      await act(() => button('Create Budget')!.click());
      await vi.waitFor(() => expect(onPick).toHaveBeenCalled());
      return (vi.mocked(budget.create).mock.calls[0][0] as { rules: string }).rules;
    };
    // Untouched, a budget made keeps nothing: the next form looks at their budgets again.
    const first = await again('ynab4');
    await vi.waitFor(() => expect(chosen()).toBe('YNAB4'));
    expect(await create(first)).toBe('ynab4');
    const second = await again('nynab');
    await vi.waitFor(() => expect(chosen()).toBe('nYNAB'));
    await act(() => button('YNAB4')!.click());
    expect(chosen()).toBe('YNAB4');
    expect(await create(second)).toBe('ynab4');
    const third = await again('nynab');
    expect(chosen()).toBe('YNAB4');
    expect(await create(third)).toBe('ynab4');
  });

  it('says why a create failed, and opens nothing', async () => {
    const { onPick } = await show(async () => {
      throw new Error('Creating a budget needs a connection to Dropbox.');
    });
    await vi.waitFor(() => expect(button('New budget…')).toBeDefined());
    await act(() => button('New budget…')!.click());
    await act(() => button('Create Budget')!.click());
    await vi.waitFor(() => expect(host!.textContent).toContain('needs a connection'));
    expect(onPick).not.toHaveBeenCalled();
  });
});
