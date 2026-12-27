// A failure a screen caught is said in plain words, never as the browser's or the store's own text or "[object Object]".
import { describe, expect, it } from 'vitest';
import { StoreFailure } from '../../src/engine/sync';
import { failureWords } from '../../src/engine/words/problem';

const plain = (words: string) => {
  expect(words.length).toBeGreaterThan(0);
  expect(words).not.toContain('[object Object]');
  expect(words).not.toContain('QuotaExceededError');
  expect(words).not.toMatch(/^(?:signed-out|conflict|no-space|transport):/);
  expect(words).not.toMatch(/Dropbox (?:refused the request|didn’t respond) \(/);
  expect(words).not.toMatch(/Couldn't sync:/);
};

describe('words for a failure', () => {
  it('says an object problem without its technical reason', () => {
    const words = failureWords({ kind: 'not-saved', reason: 'QuotaExceededError: The quota has been exceeded.' });
    plain(words);
    expect(words).toBe('Not saved: this device could not keep the change. Free some space and try again.');
  });

  it('says an object saved-result with a problem the same way', () => {
    const words = failureWords({ saved: false, problem: { kind: 'not-saved', reason: 'QuotaExceededError' } });
    plain(words);
    expect(words).toBe('Not saved: this device could not keep the change. Free some space and try again.');
  });

  it('says a QuotaExceededError as not saved', () => {
    const error = new Error('The quota has been exceeded.');
    error.name = 'QuotaExceededError';
    const words = failureWords(error);
    plain(words);
    expect(words).toBe('Not saved: this device could not keep the change. Free some space and try again.');
  });

  it('says a Dropbox 409 error as a plain refusal', () => {
    const words = failureWords(new Error('Dropbox refused the request (409: path/conflict/file/..).'));
    plain(words);
    expect(words).toBe('Dropbox refused the request. Try again.');
  });

  it('says a store failure in the store’s words without its detail', () => {
    const signedOut = failureWords(new StoreFailure('signed-out', 'expired_access_token'));
    plain(signedOut);
    expect(signedOut).toMatch(/^Dropbox signed this device out\./);
    expect(signedOut).not.toContain('expired_access_token');
    const conflict = failureWords(new StoreFailure('conflict', 'path/conflict/file/..'));
    plain(conflict);
    expect(conflict).not.toContain('path/conflict');
  });

  it('says a failed problem whose reason is a raw error as a plain sentence', () => {
    const words = failureWords({ kind: 'failed', reason: 'signed-out: expired_access_token/..' });
    plain(words);
    expect(words).toMatch(/^Dropbox signed this device out\./);
    const quota = failureWords({ kind: 'failed', reason: 'QuotaExceededError: The quota has been exceeded.' });
    plain(quota);
    expect(quota).toMatch(/^Not saved:/);
  });

  it('never shows an unknown object as [object Object]', () => {
    const words = failureWords({ nope: true });
    plain(words);
    expect(words).toBe('Something went wrong. Try again.');
  });
});
