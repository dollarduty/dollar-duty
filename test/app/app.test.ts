// @vitest-environment happy-dom
// The app as a person uses it, through its one public export and what it draws: the behaviour the shell, the
// screens and the sheets must keep while they are rearranged. It runs on the demo budget, which lives in memory.
import '../support/dom';
import { act, render } from '../support/render';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const body = () => document.body;
const buttons = () => [...body().querySelectorAll<HTMLElement>('button')];
/** A button by its accessible name: its label, else its text. */
const name = (b: Element) => b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '';
const find = (text: RegExp | string) =>
  buttons().find((b) => (typeof text === 'string' ? name(b) === text : text.test(name(b))));
const tap = (el: Element | null | undefined) => {
  if (!el) throw new Error('nothing to tap');
  return act(() => (el as HTMLElement).click());
};
const tapTab = (name: string) =>
  tap([...body().querySelectorAll<HTMLElement>('.tabbar button')].find((b) => b.textContent?.trim().startsWith(name)));
const sheetOpen = () => body().querySelector('ios-sheet') !== null;
const toast = () => body().querySelector('.toast')?.textContent ?? null;
/** The value shown beside a form row, such as the Account row of the New Transaction sheet. */
const rowValue = (label: string) =>
  [...body().querySelectorAll<HTMLElement>('ios-sheet button')]
    .find((b) => b.textContent?.trim().startsWith(label))
    ?.textContent?.trim()
    .slice(label.length) ?? null;

beforeAll(async () => {
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('http://localhost/?demo');
  const { App } = await import('../../src/ui/shell/app');
  const { appTree } = await import('../support/app');
  document.body.innerHTML = '<div id="app"></div>';
  await act(() => render(appTree(App), document.getElementById('app')!));
  await vi.waitFor(() => expect(body().querySelector('.add-fab')).not.toBeNull(), { timeout: 50000 });
  // The whole app's first import is slow while the full suite runs alongside it: 1s alone, past 30s on a busy Mac.
}, 60000);
afterAll(() => render(null, document.getElementById('app')!));

/** Closes the sheet as Escape does: sheets have no Close button, a drag down or Escape closes them. */
const closeSheet = async () => {
  const dialog = body().querySelector('ios-sheet')?.shadowRoot?.querySelector('dialog');
  if (!dialog) throw new Error('no sheet to close');
  await act(() => void dialog.dispatchEvent(new Event('cancel', { cancelable: true })));
  await vi.waitFor(() => expect(sheetOpen()).toBe(false));
};
const openRegister = async (account: RegExp) => {
  await tapTab('Accounts');
  // The tab remembers an open account; tapping it again goes back to the list.
  if (body().querySelectorAll('.tab-stack ios-page').length > 1) {
    await vi.waitFor(() =>
      expect(body().querySelector<HTMLElement>('.tab-stack ios-page:last-child')?.inert).toBe(false),
    );
    await tapTab('Accounts');
    await vi.waitFor(() => expect(body().querySelectorAll('.tab-stack ios-page').length).toBe(1));
  }
  await tap(find(account));
  await vi.waitFor(() => expect(body().textContent).toMatch(/Working Balance/i));
  // The page is pushed with an animation, and ignores taps until it has settled.
  await vi.waitFor(() =>
    expect(body().querySelector<HTMLElement>('.tab-stack ios-page:last-child')?.inert).toBe(false),
  );
};

describe('the app', () => {
  it('starts a new transaction in the account whose register is open', async () => {
    await openRegister(/^Visa/);
    await tap(find(/Transaction$/));
    await vi.waitFor(() => expect(rowValue('Account')).toContain('Visa'));
    await closeSheet();
  });

  it('starts a new transaction in the default account from anywhere else', async () => {
    await tapTab('Budget');
    await tap(find(/Transaction$/));
    await vi.waitFor(() => expect(sheetOpen()).toBe(true));
    expect(rowValue('Account')).not.toContain('Visa');
    await closeSheet();
  });

  it('opens the edit sheet for a transaction tapped in a register', async () => {
    await openRegister(/^Checking/);
    // The row's tap is its .reg-open button, over the whole row (UI-15); click() here does no hit-testing.
    await tap(body().querySelector('.reg-row:not(.waiting) .reg-open'));
    await vi.waitFor(() => expect(find('Delete Transaction')).toBeDefined());
    await closeSheet();
  });

  it('opens a transaction tapped in Activity in the edit sheet, filled in for review', async () => {
    await tapTab('Activity');
    const row = await vi.waitFor(() => {
      const r = body().querySelector<HTMLElement>('.tab-stack button.reg-row:not(:disabled)');
      if (!r) throw new Error('no Activity row yet');
      return r;
    });
    const payee = row.querySelector('.tx-payee')!.textContent!.trim();
    await tap(row);
    await vi.waitFor(() => expect(find('Delete Transaction')).toBeDefined());
    expect(body().querySelector('ios-sheet')!.textContent).toContain(payee);
    await closeSheet();
  });

  it('offers Undo after a change, and undoing says so', async () => {
    await openRegister(/^Checking/);
    await tap(body().querySelector('.cleared-dot:not([disabled])'));
    await vi.waitFor(() => expect(find('Undo')).toBeDefined());
    await tap(find('Undo'));
    await vi.waitFor(() => expect(toast()).toContain('Undone'));
  });

  it('offers Undo once a saved transaction has closed its sheet', async () => {
    await tapTab('Budget');
    await tap(find(/Transaction$/));
    await vi.waitFor(() => expect(sheetOpen()).toBe(true));
    await tap(find(/^1$/));
    await tap(find('Save'));
    // With no category Save asks first; this saves it as it is.
    if (find('Save Without Category')) await tap(find('Save Without Category'));
    await vi.waitFor(() => expect(sheetOpen()).toBe(false));
    await vi.waitFor(() => expect(find('Undo')).toBeDefined());
  });

  it('goes back to the list of accounts when the Accounts tab is tapped again', async () => {
    await openRegister(/^Visa/);
    await tapTab('Accounts');
    // The pop is animated, so the register page leaves a moment later.
    await vi.waitFor(() => expect(body().querySelectorAll('.tab-stack ios-page').length).toBe(1));
    expect(find(/^Checking/)).toBeDefined();
  });
});
