import { describe, expect, it } from 'vitest';
import { SYNC_TURN_MS, syncTurning } from '../../src/desktop/model/sync-note';

// A sync with nothing to send leaves its 'syncing' status before a frame is drawn, so the Sync icon must also turn while
// the sync the person asked for runs, and for one whole turn at least, or a click shows nothing happening.
describe('the Sync icon turning', () => {
  it('turns while the status says a sync runs, asked for or not', () => {
    expect(syncTurning({ syncing: true, askedRunning: false, held: false })).toBe(true);
  });

  it('turns while the sync the person asked for still runs, after its upload is done', () => {
    expect(syncTurning({ syncing: false, askedRunning: true, held: false })).toBe(true);
  });

  it('finishes its first turn after a quick sync', () => {
    expect(syncTurning({ syncing: false, askedRunning: false, held: true })).toBe(true);
    expect(SYNC_TURN_MS).toBe(1000);
  });

  it('is still when no sync runs', () => {
    expect(syncTurning({ syncing: false, askedRunning: false, held: false })).toBe(false);
  });
});
