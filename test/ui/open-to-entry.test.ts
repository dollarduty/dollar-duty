// "Open to New Transaction" also opens the entry sheet when the person comes back to the app after a while away, not only
// on a launch; a short trip away, the setting off, or a sheet already up leaves the app as it was.
import { describe, expect, it } from 'vitest';
import { AWAY_MS, opensOnReturn } from '../../src/ui/sheets/entry/open-to-entry';

const NOW = 1_800_000_000_000;

describe('opensOnReturn', () => {
  it('opens after the app was away long enough', () => {
    expect(opensOnReturn({ on: true, hiddenAt: NOW - AWAY_MS, now: NOW, sheetOpen: false })).toBe(true);
    expect(opensOnReturn({ on: true, hiddenAt: NOW - 60 * 60 * 1000, now: NOW, sheetOpen: false })).toBe(true);
  });

  it('stays shut after a short trip away', () => {
    expect(opensOnReturn({ on: true, hiddenAt: NOW - 30_000, now: NOW, sheetOpen: false })).toBe(false);
    expect(opensOnReturn({ on: true, hiddenAt: NOW - AWAY_MS + 1, now: NOW, sheetOpen: false })).toBe(false);
  });

  it('stays shut with the setting off', () => {
    expect(opensOnReturn({ on: false, hiddenAt: NOW - AWAY_MS, now: NOW, sheetOpen: false })).toBe(false);
  });

  it('never covers a sheet already up', () => {
    expect(opensOnReturn({ on: true, hiddenAt: NOW - AWAY_MS, now: NOW, sheetOpen: true })).toBe(false);
  });

  it('needs the app to have been hidden', () => {
    expect(opensOnReturn({ on: true, hiddenAt: null, now: NOW, sheetOpen: false })).toBe(false);
  });
});
