// @vitest-environment happy-dom
// A new build waiting to take over is shown in a desktop toast (and the phone's notice) with the same words and a
// Reopen action, never reloading by itself.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Budgets, BudgetView } from '../../src/engine/budget/session';
import { currencyOf } from '../../src/engine/core/currency';
import { createSettings } from '../../src/engine/prefs';
import type { Device } from '../../src/engine/prefs/device';
import { UPDATE_READY_WORDS } from '../../src/views/update';
import { DesktopProvider } from '../../src/desktop/data/context';
import { Notifications } from '../../src/desktop/app/Notifications';
import { UpdateNotice } from '../../src/ui/shell/update-notice';

const currency = currencyOf('en_US', null, 'en_US');
const view = {
  path: '/YNAB/Home~11111111.ynab4',
  name: 'Home',
  loaded: true,
  accounts: [],
  hiddenAccounts: [],
  rules: 'ynab4',
  accountTotals: { onBudget: 0, offBudget: 0, all: 0, hidden: 0 },
  currency,
  waiting: 0,
  notSent: 0,
  status: { kind: 'ok', problem: null, lastSync: null },
  waitingElsewhere: [],
  irregular: [],
  devices: { used: 1, limit: 26, level: 'ok', devices: [] },
} as unknown as BudgetView;

const open = { path: view.path, view: () => view, sync: async () => {}, change: () => ({ saved: true }) };
const budgets = {
  watch: () => () => {},
  opened: () => open,
} as unknown as Budgets;

const device = {
  settings: createSettings(localStorage, { prefix: 't.', defaultAppKey: 'key' }),
  account: { signedIn: () => false, email: async () => '' },
  view: { choose: () => {} },
} as unknown as Device;

describe('the update-waiting notice', () => {
  it('appears in a desktop toast with the phone’s words and a Reopen action', async () => {
    const reg = { waiting: {}, active: {}, installing: null, addEventListener: () => {} };
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration: async () => reg },
    });
    const host = document.body.appendChild(document.createElement('div'));
    await act(async () =>
      render(
        createElement(DesktopProvider, {
          budgets,
          device,
          children: createElement(Notifications),
        }),
        host,
      ),
    );
    await vi.waitFor(() => expect(host.textContent).toContain(UPDATE_READY_WORDS));
    const notice = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Reopen'),
    );
    expect(notice).toBeDefined();
    await act(async () => render(null, host));
    host.remove();

    const phone = document.body.appendChild(document.createElement('div'));
    await act(async () => render(createElement(UpdateNotice), phone));
    // Short enough for a phone: the Reopen button says the rest.
    expect(phone.textContent).toBe('Update readyReopen');
    expect([...phone.querySelectorAll('button')].some((b) => b.textContent === 'Reopen')).toBe(true);

    // Closed, it stays away, also after Settings has been over it (which unmounts it).
    await act(async () => phone.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
    expect(phone.textContent).toBe('');
    await act(async () => render(null, phone));
    await act(async () => render(createElement(UpdateNotice), phone));
    expect(phone.textContent).toBe('');
    await act(async () => render(null, phone));
    phone.remove();
  });
});
