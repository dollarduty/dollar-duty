// @vitest-environment happy-dom
// A change set aside stays visible: the sync line says how many were not sent on phone and desktop, and the phone's
// error toast stays until the person closes it.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BudgetView, Changed, Receipt } from '../../src/engine/budget/session';
import { notSentWords, receiptWords } from '../../src/engine/words/receipt';
import type { Log } from '../../src/engine/budget/changes/log';
import { notSentIn } from '../../src/engine/budget/view/view';
import { syncNote } from '../../src/desktop/model/sync-note';
import { Toast } from '../../src/ui/shell/toast';
import { syncLine } from '../../src/ui/sheets/entry/sync-line';

const AT = '/YNAB/Home~11111111.ynab4';

afterEach(() => {
  vi.useRealTimers();
});

describe('the set-aside count', () => {
  it('counts only the changes a sync set aside', () => {
    const fact = (key: string) => ({ key, field: 'amount' });
    const log = {
      acts: [
        { id: 'a', facts: [fact('t1')] },
        { id: 'b', facts: [fact('t2')] },
      ],
      steps: [
        { act: 'a', dir: 'do' },
        { act: 'b', dir: 'do' },
      ],
    } as unknown as Log;
    expect(notSentIn(log, [])).toBe(0);
    expect(notSentIn(log, ['b'])).toBe(1);
  });
});

describe('the not-sent line', () => {
  const now = new Date(2026, 11, 20, 15, 0).getTime();
  const min = 60_000;

  it('uses the same words on phone and desktop', () => {
    expect(notSentWords(1)).toBe('1 change not sent');
    expect(notSentWords(3)).toBe('3 changes not sent');
  });

  it('shows on the phone Budget tab when a sync reports ok with changes set aside', () => {
    const line = syncLine({ problem: null, waiting: 1, notSent: 1, syncing: false, lastSync: now - 2 * min, now });
    expect(line).toMatchObject({ line: '1 change not sent', stale: false });
    expect(
      syncLine({ problem: null, waiting: 4, notSent: 3, syncing: false, lastSync: now - 2 * min, now }),
    ).toMatchObject({ line: '3 changes not sent' });
    // A change only waiting for the next sync is not "not sent": the line stays quiet.
    expect(
      syncLine({ problem: null, waiting: 1, notSent: 0, syncing: false, lastSync: now - 2 * min, now }),
    ).toBeNull();
    // A sync running its retry does not report them as set aside until it finishes.
    expect(syncLine({ problem: null, waiting: 1, notSent: 1, syncing: true, lastSync: now - 2 * min, now })).toBeNull();
  });

  it('shows on the desktop account line when a sync reports ok with changes set aside', () => {
    const ok = {
      loaded: true,
      syncing: false,
      problem: null,
      waiting: 1,
      notSent: 1,
      waitingSince: now - 1000,
      lastSync: now - 3 * min,
    };
    expect(syncNote(ok, now)).toMatchObject({ line: '1 change not sent', tone: 'warning' });
    expect(syncNote({ ...ok, waiting: 2, notSent: 2 }, now)).toMatchObject({
      line: '2 changes not sent',
      tone: 'warning',
    });
    // Only waiting for the next sync: as before, quietly.
    expect(syncNote({ ...ok, notSent: 0 }, now)).toMatchObject({ line: '1 waiting', tone: 'ok' });
  });
});

describe('the phone toast for a change that did not go through', () => {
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
      say: (r: Receipt) => listener?.({ budget: AT, told: [r] }),
    };
  }

  const receipts: Receipt[] = [
    { kind: 'not-sent', label: 'Added transaction: Corner Shop -$25.00', reason: 'Account not found in the budget' },
    { kind: 'change-lost', count: 1 },
  ];

  for (const receipt of receipts) {
    it(`keeps a ${receipt.kind} toast until it is closed`, async () => {
      vi.useFakeTimers();
      const f = fakeBudget();
      const host = document.body.appendChild(document.createElement('div'));
      await act(() => render(createElement(Toast, { budgets: f.budgets, open: f.open }), host));
      await act(() => f.say(receipt));
      await act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(host.querySelector('.toast')?.textContent).toBe(receiptWords(receipt));
      const close = host.querySelector<HTMLButtonElement>('.toast-close');
      expect(close).not.toBeNull();
      await act(() => close!.click());
      expect(host.querySelector('.toast')).toBeNull();
      await act(() => render(null, host));
    });
  }
});
