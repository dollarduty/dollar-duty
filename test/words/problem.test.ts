// The wording the person reads for each problem is what it was before the budget reported facts.
import { describe, expect, it } from 'vitest';
import { listingWords, problemWords } from '../../src/engine/words/problem';

describe('the words for a problem', () => {
  it('says each kind of problem as the screens always have', () => {
    expect(problemWords({ kind: 'offline' })).toBe(
      'Offline. Saved on this device; will sync when you are back online.',
    );
    expect(problemWords({ kind: 'still-waiting' })).toBe(
      'Some changes are still waiting to upload. The next sync sends them.',
    );
    expect(problemWords({ kind: 'other-tab' })).toBe(
      'Waiting for another Dollar Duty tab to finish syncing. Your changes are saved.',
    );
    expect(problemWords({ kind: 'not-saved', reason: 'QuotaExceededError' })).toBe(
      'Not saved: this device could not keep the change. Free some space and try again.',
    );
    expect(problemWords({ kind: 'failed', reason: 'network lost' })).toBe('network lost');
    expect(problemWords(null)).toBe('');
  });

  it("says what the store refused, never a browser's own message", () => {
    expect(problemWords({ kind: 'signed-out', detail: 'expired_access_token/' })).toMatch(
      /^Dropbox signed this device out\./,
    );
    expect(problemWords({ kind: 'conflict', detail: 'path/conflict/file/' })).toMatch(
      /already there \(path\/conflict\/file\/\)/,
    );
    expect(problemWords({ kind: 'no-space', detail: 'path/insufficient_space/' })).toMatch(/^Your Dropbox is full\./);
    expect(problemWords({ kind: 'transport', detail: 'Load failed' })).not.toMatch(/Load failed/);
  });

  it('says a listing that could not be read as the picker always has', () => {
    expect(listingWords({ kind: 'offline' })).toBe('You’re offline. Connect to the internet and try again.');
    expect(listingWords({ kind: 'failed', reason: 'Dropbox didn’t respond.' })).toBe('Dropbox didn’t respond.');
    expect(listingWords(null)).toBe('');
  });
});
