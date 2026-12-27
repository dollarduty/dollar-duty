// @vitest-environment happy-dom
// The list of budgets the picker shows is kept for the session, so opening it again shows it at once. It is not
// kept for another account: a person who signs in as someone else must not see the last account's budget names.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Choice } from '../../src/engine/budget/session';
import { BudgetProvider, DeviceProvider } from '../../src/ui/context';
import type { Budget } from '../support/one-budget';
import type { Account, Device } from '../../src/engine/prefs/device';
import { BudgetPickerSheet } from '../../src/ui/sheets/pickers/budget-picker';

const choice = (name: string): Choice => ({ path: `/YNAB/${name}~11111111.ynab4`, name, kind: 'budget', edited: null });

/** One Dropbox account per email, as the phone holds one: the email it keeps is kept with the account. */
const accounts = new Map<string, Account>();
function accountFor(email: string): Account {
  let account = accounts.get(email);
  if (!account) {
    account = {
      signedIn: () => true,
      accessEnded: () => false,
      email: async () => email,
      signIn: async () => undefined,
      finishSignIn: async () => false,
      signOut: () => undefined,
      forgetBrowser: async () => undefined,
    };
    accounts.set(email, account);
  }
  return account;
}

/** A budget that is signed in as `email` and lists `lists` for the YNAB folder; `find` is how often it was asked. */
function budgetFor(email: string, lists: () => Promise<{ choices: Choice[]; problem: string }>) {
  const find = vi.fn(lists);
  return { find, account: accountFor(email), budget: { find } as unknown as Budget };
}
/** A listing that never answers, so what shows is what showed before the answer. */
const pending = () => new Promise<{ choices: Choice[]; problem: string }>(() => {});
const ok =
  (...names: string[]) =>
  async () => ({ choices: names.map(choice), problem: '' });

let host: HTMLElement | undefined;
async function show(of: ReturnType<typeof budgetFor>) {
  const device = { account: of.account } as unknown as Device;
  host = document.body.appendChild(document.createElement('div'));
  await act(() =>
    render(
      createElement(
        DeviceProvider,
        { value: device },
        createElement(
          BudgetProvider,
          { value: of.budget },
          createElement(BudgetPickerSheet, { current: null, onPick: () => {}, onClose: () => {} }),
        ),
      ),
      host!,
    ),
  );
  return host;
}
async function hide() {
  await act(() => render(null, host!));
  host!.remove();
}
const titles = () => [...host!.querySelectorAll('.budget-choice .ios-row-title')].map((t) => t.textContent);
const spinning = () => host!.querySelector('[role="progressbar"]') !== null;

afterEach(async () => {
  if (host?.isConnected) await hide();
});

describe('the picker’s list of budgets', () => {
  it('shows the list from the last time at once when it is opened again, and refreshes it', async () => {
    const first = budgetFor('a0@example.com', ok('Home'));
    await show(first);
    await vi.waitFor(() => expect(titles()).toEqual(['Home']));
    await hide();

    await show(budgetFor('a0@example.com', pending));
    expect(titles()).toEqual(['Home']);
    expect(spinning()).toBe(false);
    await hide();

    await show(budgetFor('a0@example.com', ok('Home', 'Work')));
    await vi.waitFor(() => expect(titles()).toEqual(['Home', 'Work']));
  });

  it('keeps the list it shows when loading it again fails', async () => {
    await show(budgetFor('a1@example.com', ok('Home')));
    await vi.waitFor(() => expect(titles()).toEqual(['Home']));
    await hide();

    const failing = budgetFor('a1@example.com', async () => ({ choices: [], problem: 'offline' }));
    await show(failing);
    await vi.waitFor(() => expect(failing.find).toHaveBeenCalled());
    expect(titles()).toEqual(['Home']);
  });

  it('does not show the last account’s budgets to the next account that signs in', async () => {
    await show(budgetFor('a2@example.com', ok('Home')));
    await vi.waitFor(() => expect(titles()).toEqual(['Home']));
    await hide();

    // Signing out leaves no email, and the next account has its own.
    await show(budgetFor('b2@example.com', pending));
    expect(titles()).toEqual([]);
    expect(spinning()).toBe(true);
    await hide();

    await show(budgetFor('b2@example.com', ok('Theirs')));
    await vi.waitFor(() => expect(titles()).toEqual(['Theirs']));
  });

  it('shows nothing from the list while no account is known', async () => {
    await show(budgetFor('a3@example.com', ok('Home')));
    await vi.waitFor(() => expect(titles()).toEqual(['Home']));
    await hide();

    await show(budgetFor('', pending));
    expect(titles()).toEqual([]);
    expect(spinning()).toBe(true);
  });
});
