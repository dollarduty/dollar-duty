import { describe, expect, it } from 'vitest';
import type { Problem } from '../../src/engine/budget/session';
import { STUCK_MS, stuckWords, syncHeard, syncNote } from '../../src/desktop/model/sync-note';

const now = new Date(2026, 10, 19, 15, 0).getTime();
const ok = { loaded: true, syncing: false, problem: null, waiting: 0, waitingSince: null, lastSync: now - 3 * 60_000 };

describe('the account chip’s sync line', () => {
  it('says when it last synced, with no dot', () => {
    expect(syncNote(ok, now)).toEqual({ line: 'Synced 3 min ago', tone: 'ok', menu: 'Synced 3 min ago' });
    expect(syncNote({ ...ok, lastSync: now - 10_000 }, now).line).toBe('Synced just now');
    expect(syncNote({ ...ok, lastSync: null }, now).line).toBe('Not synced yet');
  });

  it('says changes waiting, quietly until they have waited ten minutes', () => {
    expect(syncNote({ ...ok, waiting: 2, waitingSince: now - 1000 }, now)).toMatchObject({
      line: '2 waiting',
      tone: 'ok',
    });
    expect(syncNote({ ...ok, waiting: 2, waitingSince: now - STUCK_MS }, now)).toMatchObject({
      line: '2 waiting',
      tone: 'warning',
    });
  });

  it('says a sync runs, and reading before the budget is read', () => {
    expect(syncNote({ ...ok, syncing: true }, now)).toMatchObject({ line: 'Syncing…', menu: 'Syncing…' });
    expect(syncNote({ ...ok, loaded: false }, now).line).toBe('Reading…');
  });

  it('names a problem in the phone’s words, amber when it passes on its own, red when it needs the person', () => {
    const offline: Problem = { kind: 'offline' };
    expect(syncNote({ ...ok, problem: offline, waiting: 3 }, now)).toMatchObject({
      line: 'Offline · 3 waiting',
      tone: 'warning',
    });
    expect(syncNote({ ...ok, problem: offline }, now).line).toBe('Offline');
    expect(syncNote({ ...ok, problem: { kind: 'still-waiting' } as Problem, waiting: 4 }, now).line).toBe(
      '4 waiting to upload',
    );
    expect(syncNote({ ...ok, problem: { kind: 'signed-out' } as Problem }, now)).toMatchObject({
      line: 'Signed out',
      tone: 'error',
    });
  });

  it('keeps a problem in sight while the next sync runs, and when it last synced in the menu', () => {
    expect(syncNote({ ...ok, syncing: true, problem: { kind: 'offline' } }, now)).toEqual({
      line: 'Offline',
      tone: 'warning',
      menu: 'Syncing…',
    });
    expect(syncNote({ ...ok, problem: { kind: 'offline' } }, now).menu).toBe('Synced 3 min ago');
  });
});

describe('the stuck changes toast', () => {
  it('counts the changes', () => {
    expect(stuckWords(1)).toMatch(/^1 change hasn’t reached Dropbox yet\. It is saved/);
    expect(stuckWords(3)).toMatch(/^3 changes haven’t reached Dropbox yet\. They are saved/);
  });
});

describe('what a screen reader hears of a sync', () => {
  it('hears a sync it asked for start and finish', () => {
    expect(syncHeard({ asked: true, syncing: true, problem: false })).toBe('Syncing');
    expect(syncHeard({ asked: true, syncing: false, problem: false })).toBe('Synced');
  });

  it('hears nothing of a sync it did not ask for', () => {
    expect(syncHeard({ asked: false, syncing: true, problem: false })).toBe('');
    expect(syncHeard({ asked: false, syncing: false, problem: false })).toBe('');
  });

  it('leaves a failed sync to the problem toast', () => {
    expect(syncHeard({ asked: true, syncing: false, problem: true })).toBe('');
  });
});
