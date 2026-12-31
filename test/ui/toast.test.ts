// @vitest-environment happy-dom
// The words the shell gives what the budget reports, and the toast that shows them. The budget says what happened;
// these tests read what the person sees.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BudgetView, Changed, Receipt } from '../../src/engine/budget/session';
import { currencyOf } from '../../src/engine/core/currency';
import { offerOf, receiptWords, Toast, unsyncedWords } from '../../src/ui/shell/toast';

const AT = '/YNAB/Home~11111111.ynab4';

afterEach(() => {
  vi.useRealTimers();
});

describe('what the toast says', () => {
  it('words each thing a change can do', () => {
    expect(receiptWords({ kind: 'recorded', done: 'transaction-saved', entry: 'h1' })).toBe('Transaction saved');
    expect(receiptWords({ kind: 'recorded', done: 'marked-uncleared', entry: 'h1' })).toBe('Marked uncleared');
    expect(receiptWords({ kind: 'recorded', done: 'split-on-desktop', entry: '' })).toBe(
      'Move splits with a transfer in YNAB4 on your computer',
    );
  });

  it('words undo and redo, and a refusal of either', () => {
    expect(receiptWords({ kind: 'undone', entry: 'h1' })).toBe('Undone');
    expect(receiptWords({ kind: 'redone', entry: 'h1' })).toBe('Redone');
    expect(receiptWords({ kind: 'refused', verb: 'undo' })).toBe("Can't undo: changed since");
    expect(receiptWords({ kind: 'refused', verb: 'redo' })).toBe("Can't redo: changed since");
  });

  it('says which kind of step desktop changed, so a refused redo is not called an undo', () => {
    expect(receiptWords({ kind: 'desktop-changed', verb: 'undo', count: 1 })).toBe("Couldn't undo: changed on desktop");
    expect(receiptWords({ kind: 'desktop-changed', verb: 'undo', count: 3 })).toBe(
      "Couldn't undo 3 changes: changed on desktop",
    );
    expect(receiptWords({ kind: 'desktop-changed', verb: 'redo', count: 1 })).toBe("Couldn't redo: changed on desktop");
    expect(receiptWords({ kind: 'desktop-changed', verb: 'save', count: 2 })).toBe(
      "Couldn't save 2 changes: changed on desktop",
    );
  });

  it('says what set a change aside, and that it stays on the phone', () => {
    expect(
      receiptWords({
        kind: 'not-sent',
        label: 'Added transaction: Corner Shop -$25.00',
        reason: 'Account not found in the budget',
      }),
    ).toBe(
      'Couldn\'t send "Added transaction: Corner Shop -$25.00": Account not found in the budget. It stays on this phone.',
    );
  });
});

describe('which button a receipt offers', () => {
  const offer = (r: Receipt) => offerOf(r);

  it('offers Undo for a change that has an entry, and nothing for one that does not', () => {
    expect(offer({ kind: 'recorded', done: 'changes-saved', entry: 'h1' })).toEqual({ label: 'Undo', entry: 'h1' });
    expect(offer({ kind: 'recorded', done: 'split-on-desktop', entry: '' })).toBeNull();
  });

  it('offers Redo after an undo, and Undo after a redo', () => {
    expect(offer({ kind: 'undone', entry: 'h1' })).toEqual({ label: 'Redo', entry: 'h1' });
    expect(offer({ kind: 'redone', entry: 'h1' })).toEqual({ label: 'Undo', entry: 'h1' });
  });

  it('offers nothing for a refusal or a sync', () => {
    expect(offer({ kind: 'refused', verb: 'undo' })).toBeNull();
    expect(offer({ kind: 'desktop-changed', verb: 'undo', count: 1 })).toBeNull();
    expect(offer({ kind: 'not-sent', label: 'x', reason: 'y' })).toBeNull();
  });
});

describe('why a sync left something waiting', () => {
  it('says nothing when nothing is left', () => {
    expect(unsyncedWords(null)).toBeNull();
  });

  it('says why each kind of sync left something', () => {
    expect(unsyncedWords({ kind: 'offline' })).toBe("Couldn't sync: you're offline.");
    expect(unsyncedWords({ kind: 'failed', problem: { kind: 'failed', reason: 'Dropbox is busy' } })).toBe(
      "Couldn't sync: Dropbox is busy",
    );
    expect(unsyncedWords({ kind: 'unsendable' })).toBe("Couldn't sync: a change can't be sent to the budget.");
  });
});

describe('the toast', () => {
  function fakeBudget() {
    let listener: ((changed: Changed) => void) | undefined;
    const undoOrRedo = vi.fn();
    return {
      budgets: {
        watch: (l: (changed: Changed) => void) => {
          listener = l;
          return () => {
            listener = undefined;
          };
        },
      },
      // A view with no months: nothing on screen moves, so the toast says what happened in words.
      open: {
        path: AT,
        undoOrRedo,
        change: vi.fn(),
        view: () => ({ months: [], categories: [], hiddenCategories: [], rules: 'ynab4' }) as unknown as BudgetView,
      },
      say: (r: Receipt, budget = AT) => listener?.({ budget, told: [r] }),
      undoOrRedo,
      listening: () => listener !== undefined,
    };
  }

  it('shows the words and the button, and the button sends the entry back', async () => {
    const f = fakeBudget();
    const host = document.body.appendChild(document.createElement('div'));
    await act(() => render(createElement(Toast, { budgets: f.budgets, open: f.open }), host));
    await act(() => f.say({ kind: 'undone', entry: 'h1' }));
    expect(host.querySelector('.toast')?.textContent).toBe('UndoneRedo');
    await act(() => host.querySelector<HTMLButtonElement>('.toast-action')!.click());
    expect(f.undoOrRedo).toHaveBeenCalledWith('h1');
    expect(host.querySelector('.toast')).toBeNull();
  });

  it('keeps a loan offer’s amount out of the words it trims, so a long account name never cuts it', async () => {
    const row = (id: string, date: string, amount: number) => ({
      id,
      date,
      amount,
      transferAccountId: 'checking',
      payee: '',
      cleared: true,
    });
    const owed = row('start', '2025-12-01', -100_000);
    const loan = {
      id: 'loan',
      name: 'Home Loan',
      type: 'Mortgage',
      onBudget: false,
      hidden: false,
      balance: -100_000,
      transactions: [owed],
    };
    const view = {
      loaded: true,
      today: '2026-12-31',
      accounts: [loan],
      loans: { loan: { kind: 'mortgage', rates: { '2026-01-01': 6 }, payments: {}, escrow: {} } },
      currency: currencyOf('en_US', null, 'en_US'),
      months: [],
      categories: [],
      hiddenCategories: [],
      rules: 'ynab4',
    };
    const f = fakeBudget();
    const open = { ...f.open, view: () => view as unknown as BudgetView };
    const host = document.body.appendChild(document.createElement('div'));
    await act(() => render(createElement(Toast, { budgets: f.budgets, open }), host));
    loan.transactions = [owed, row('payment', '2026-01-05', 1000)];
    loan.balance = -99_000;
    // A change that says nothing of its own, so the offer it brings in is what shows.
    await act(() => f.say({ kind: 'recorded', done: 'category-moved', entry: 'h1' }));
    expect(host.querySelector('.toast')?.textContent).toContain('Add interest to Home Loan? $500.00');
    expect(host.querySelector('.toast .money')?.closest('.toast-words')).toBeNull();
  });

  it('has a close button, also on one that would go by itself', async () => {
    const f = fakeBudget();
    const host = document.body.appendChild(document.createElement('div'));
    await act(() => render(createElement(Toast, { budgets: f.budgets, open: f.open }), host));
    await act(() => f.say({ kind: 'recorded', done: 'transaction-saved', entry: 'h1' }));
    await act(() => host.querySelector<HTMLButtonElement>('.toast [aria-label="Close"]')!.click());
    expect(host.querySelector('.toast')).toBeNull();
    expect(f.undoOrRedo).not.toHaveBeenCalled();
  });

  it("says nothing of another budget's receipts", async () => {
    const f = fakeBudget();
    const host = document.body.appendChild(document.createElement('div'));
    await act(() => render(createElement(Toast, { budgets: f.budgets, open: f.open }), host));
    await act(() => f.say({ kind: 'undone', entry: 'h1' }, '/YNAB/Other~22222222.ynab4'));
    expect(host.querySelector('.toast')).toBeNull();
  });

  it('says nothing when a category or master category is moved or renamed, but still reports one desktop would not take', async () => {
    const f = fakeBudget();
    const host = document.body.appendChild(document.createElement('div'));
    await act(() => render(createElement(Toast, { budgets: f.budgets, open: f.open }), host));
    await act(() => f.say({ kind: 'recorded', done: 'category-moved', entry: 'h1' }));
    expect(host.querySelector('.toast')).toBeNull();
    await act(() => f.say({ kind: 'recorded', done: 'group-moved', entry: 'h2' }));
    expect(host.querySelector('.toast')).toBeNull();
    await act(() => f.say({ kind: 'recorded', done: 'category-saved', entry: 'h3' }));
    await act(() => f.say({ kind: 'recorded', done: 'group-saved', entry: 'h4' }));
    expect(host.querySelector('.toast')).toBeNull();
    await act(() => f.say({ kind: 'recorded', done: 'reorder-on-desktop', entry: '' }));
    expect(host.querySelector('.toast')?.textContent).toBe(
      'Reorder this in YNAB4 on your computer, which can make room',
    );
    await act(() => f.say({ kind: 'recorded', done: 'category-name-taken', entry: '' }));
    expect(host.querySelector('.toast')?.textContent).toBe('Another category there already has that name');
  });

  // WCAG 2.2.1: a person still reading it, or reaching for Undo, keeps it. Once they let go it has its full time again.
  // A pointer is sent as pointerover and pointerout, which a browser fires with enter and leave: React builds its
  // onPointerEnter and onPointerLeave from those two, not from pointerenter, so a bare pointerenter would reach nothing.
  for (const [hold, release] of [
    ['pointerover', 'pointerout'],
    ['focusin', 'focusout'],
  ] as const) {
    it(`waits while it is held (${hold}), and goes its full time after ${release}`, async () => {
      vi.useFakeTimers();
      const f = fakeBudget();
      const host = document.body.appendChild(document.createElement('div'));
      await act(() => render(createElement(Toast, { budgets: f.budgets, open: f.open }), host));
      await act(() => f.say({ kind: 'recorded', done: 'transaction-saved', entry: 'h1' }));
      await act(() => {
        vi.advanceTimersByTime(4000);
      });
      const toast = host.querySelector('.toast')!;
      await act(() => {
        toast.dispatchEvent(new Event(hold, { bubbles: true }));
      });
      await act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(host.querySelector('.toast')?.textContent).toBe('Transaction savedUndo');
      await act(() => {
        toast.dispatchEvent(new Event(release, { bubbles: true }));
      });
      await act(() => {
        vi.advanceTimersByTime(4999);
      });
      expect(host.querySelector('.toast')).not.toBeNull();
      await act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(host.querySelector('.toast')).toBeNull();
      await act(() => render(null, host));
    });
  }

  it('leaves the screen cleanly: stops listening and drops its timer', async () => {
    vi.useFakeTimers();
    const f = fakeBudget();
    const host = document.body.appendChild(document.createElement('div'));
    await act(() => render(createElement(Toast, { budgets: f.budgets, open: f.open }), host));
    await act(() => f.say({ kind: 'recorded', done: 'transaction-saved', entry: 'h1' }));
    expect(vi.getTimerCount()).toBe(1);
    await act(() => render(null, host));
    expect(f.listening()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
