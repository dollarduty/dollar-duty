// How the screens colour a receipt: Actual's notifications are green for done, orange for what the budget declined,
// red for a change of this device's that desktop beat or that could not be sent.
import { describe, expect, test } from 'vitest';
import { QUIET, quiet, receiptTone, receiptWords } from '../../src/engine/words/receipt';

describe('a receipt', () => {
  test('done, declined, or lost', () => {
    expect(receiptTone({ kind: 'recorded', done: 'category-added', entry: 'e' })).toBe('positive');
    expect(receiptTone({ kind: 'undone', entry: 'e' })).toBe('positive');
    expect(receiptTone({ kind: 'recorded', done: 'category-name-taken', entry: '' })).toBe('warning');
    expect(receiptTone({ kind: 'refused', verb: 'undo' })).toBe('warning');
    expect(receiptTone({ kind: 'change-lost', count: 1 })).toBe('error');
    expect(receiptTone({ kind: 'not-sent', label: 'x', reason: 'y' } as never)).toBe('error');
  });

  test('scheduled transactions entered on their day say nothing, on the phone or on desktop', () => {
    expect(QUIET.has('scheduled-entered-due')).toBe(true);
    expect(quiet({ kind: 'recorded', done: 'scheduled-entered-due', entry: 'e' })).toBe(true);
  });

  test('arranging the list says nothing; the rest say what the phone says', () => {
    expect(quiet({ kind: 'recorded', done: 'category-moved', entry: '' })).toBe(true);
    expect(quiet({ kind: 'recorded', done: 'category-hidden', entry: 'e' })).toBe(false);
    // Clearing down the register: the C shows it, and a toast would cover the next rows (TODO 2026-12-18).
    expect(quiet({ kind: 'recorded', done: 'marked-cleared', entry: 'e' })).toBe(true);
    expect(quiet({ kind: 'recorded', done: 'flag-changed', entry: 'e' })).toBe(true);
    expect(quiet({ kind: 'recorded', done: 'transaction-deleted', entry: 'e' })).toBe(false);
    expect(receiptWords({ kind: 'recorded', done: 'category-name-taken', entry: '' })).toBe(
      'Another category there already has that name',
    );
  });
});
