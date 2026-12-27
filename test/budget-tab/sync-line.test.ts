import { describe, expect, it } from 'vitest';
import type { Problem } from '../../src/engine/budget/session';
import { agoLabel } from '../../src/engine/words/since';
import { STALE_MS, syncLine } from '../../src/ui/sheets/entry/sync-line';

const now = new Date(2026, 11, 18, 15, 0).getTime();
const min = 60_000;
const offline: Problem = { kind: 'offline' };
const fresh = { problem: null, waiting: 0, syncing: false, lastSync: now - 2 * min, now };

describe('the phone’s sync line under the month', () => {
  it('says nothing while the numbers are fresh and all is well', () => {
    expect(syncLine(fresh)).toBeNull();
    expect(syncLine({ ...fresh, syncing: true })).toBeNull();
  });

  it('says how old the numbers are once the last sync is five minutes old', () => {
    expect(syncLine({ ...fresh, lastSync: now - STALE_MS + 1000 })).toBeNull();
    expect(syncLine({ ...fresh, lastSync: now - STALE_MS })).toMatchObject({ line: 'Synced 5 min ago', stale: true });
    expect(syncLine({ ...fresh, lastSync: now - 3 * 60 * min })).toMatchObject({ line: 'Synced 3 h ago', stale: true });
  });

  it('says Syncing… while old numbers are being brought up to date', () => {
    expect(syncLine({ ...fresh, lastSync: now - 40 * min, syncing: true })).toMatchObject({
      line: 'Syncing…',
      stale: true,
    });
  });

  it('names the age in place of the problem when old, the problem and the waiting count when fresh', () => {
    expect(syncLine({ ...fresh, problem: offline, waiting: 3 })).toMatchObject({
      line: 'Offline · 3 waiting',
      stale: false,
    });
    expect(syncLine({ ...fresh, problem: offline, waiting: 3, lastSync: now - 2 * 60 * min })).toMatchObject({
      line: 'Synced 2 h ago',
      stale: true,
    });
    expect(syncLine({ ...fresh, problem: { kind: 'transport', detail: 'x' }, lastSync: now - 20 * min })).toMatchObject(
      { line: 'Synced 20 min ago', stale: true },
    );
  });

  it('leaves a budget never synced on this phone to the first read', () => {
    expect(syncLine({ ...fresh, lastSync: null })).toBeNull();
  });

  it('keeps the words of a problem that needs the person out of the line (they are a banner)', () => {
    expect(syncLine({ ...fresh, problem: { kind: 'signed-out', detail: 'x' }, lastSync: now - 60 * min })).toBeNull();
  });
});

describe('agoLabel', () => {
  it('is short enough for the line', () => {
    expect(agoLabel(now - 10_000, now)).toBe('just now');
    expect(agoLabel(now - 7 * min, now)).toBe('7 min ago');
    expect(agoLabel(now - 47 * 60 * min, now)).toBe('47 h ago');
    expect(agoLabel(now - 3 * 24 * 60 * min, now)).toBe('3 d ago');
  });
});
