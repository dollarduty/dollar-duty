// @vitest-environment happy-dom
// A new, empty budget (no accounts, no transactions) guides the person to their first step instead of dead ends:
// the phone's + / entry sheet and desktop's All accounts offer Add account; Reports says it fills in later; both views
// use the same words.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Device } from '../../src/engine/prefs/device';
import { SITE } from '../../src/engine/prefs/site';
import { MemoryIO } from '../../src/engine/sync';
import { installIos } from '../../src/ui/kit';
import { BudgetProvider, DeviceProvider, OpenBudgetProvider } from '../../src/ui/context';
import { AddTransaction } from '../../src/ui/sheets/entry/add-transaction';
import { ReportsTab } from '../../src/ui/tabs/reports/reports-view';
import { AccountPage } from '../../src/desktop/accounts/AccountPage';
import { DesktopProvider } from '../../src/desktop/data/context';
import { ReportsPage } from '../../src/desktop/reports/ReportsPage';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';

installIos();

const ACCOUNT_FIRST = 'Add an account first';
const REPORTS_EMPTY = "Reports fill in once you've added transactions.";

let host: HTMLElement | undefined;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 20, 12) });
});

afterEach(async () => {
  if (host) await act(() => render(null, host!));
  host?.remove();
  host = undefined;
  history.replaceState(null, '', '/');
  vi.useRealTimers();
});

async function setup() {
  const io = new MemoryIO();
  const origin = new Origin(io);
  origin.now = new Date(2026, 11, 20, 12).getTime();
  const budget = createBudget(origin.tab(io));
  const device = {
    settings: origin.settings,
    builtInAppKey: false,
    storageKept: () => origin.kept,
    account: origin.account,
    view: origin.view,
    site: SITE,
  } as unknown as Device;
  const path = await budget.create({
    name: 'Fresh Start',
    type: 'Personal',
    currencyLocale: 'en_US',
    dateLocale: 'en_US',
  });
  await budget.open(path);
  await vi.waitFor(() => expect(budget.view().loaded).toBe(true));
  return { budget, device };
}

function phoneTree(budget: Awaited<ReturnType<typeof setup>>['budget'], device: Device, child: ReactNode) {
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

function buttonByText(text: string) {
  return [...host!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
}

describe('an empty budget', () => {
  it('phone + / entry sheet says to add an account first, with a button that opens Add Account', async () => {
    const { budget, device } = await setup();
    host = document.body.appendChild(document.createElement('div'));
    await act(() => render(phoneTree(budget, device, createElement(AddTransaction)), host!));
    const plus = host.querySelector<HTMLButtonElement>('button[aria-label="Add Transaction"]');
    expect(plus).not.toBeNull();
    await act(() => plus!.click());
    expect(host.textContent).toContain(ACCOUNT_FIRST);
    const add = buttonByText('Add account');
    expect(add).toBeDefined();
    await act(() => add!.click());
    expect(host.querySelector('input[aria-label="Account Name"]')).not.toBeNull();
  });

  it('phone Reports says it fills in once transactions exist, without the zero average or comparison sentences', async () => {
    const { budget, device } = await setup();
    host = document.body.appendChild(document.createElement('div'));
    await act(() =>
      render(
        phoneTree(
          budget,
          device,
          createElement(ReportsTab, { view: budget.view(), reselect: 0, onSettings: () => {} }),
        ),
        host!,
      ),
    );
    expect(host.textContent).toContain(REPORTS_EMPTY);
    expect(host.textContent).not.toContain('On average, you spend what you make.');
    expect(host.textContent).not.toContain('the same as');
  });

  it('desktop All accounts says to add an account first and offers the Add account dialog, with the phone’s words', async () => {
    const { budget, device } = await setup();
    host = document.body.appendChild(document.createElement('div'));
    await act(() =>
      render(
        createElement(DesktopProvider, {
          budgets: budget,
          device,
          children: createElement(AccountPage, { scheduleEditor: () => null, loanChart: () => null, accountId: 'all' }),
        }),
        host!,
      ),
    );
    expect(host.textContent).toContain(ACCOUNT_FIRST);
    expect(host.textContent).not.toContain('Add Transaction starts the first one.');
    const add = buttonByText('Add account');
    expect(add).toBeDefined();
    await act(() => add!.click());
    expect(document.body.querySelector('input[aria-label="Name"]')).not.toBeNull();
  });

  it('desktop Reports shows the same plain empty state as the phone', async () => {
    const { budget, device } = await setup();
    history.replaceState(null, '', '#/reports');
    host = document.body.appendChild(document.createElement('div'));
    await act(() =>
      render(createElement(DesktopProvider, { budgets: budget, device, children: createElement(ReportsPage) }), host!),
    );
    expect(host.textContent).toContain(REPORTS_EMPTY);
    expect(host.textContent).not.toContain('No spending in these months.');
  });
});
