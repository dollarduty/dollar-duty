// The view of one budget as the screens show it: is the same object until something it is made from changes, and
// a new one when the status, the record, the default account, the synced entities or the day change.
import { describe, expect, it } from 'vitest';
import { emptyLog } from '../../src/engine/budget/changes/log';
import { makeView, type ViewReads } from '../../src/engine/budget/session/make-view';
import type { Entity } from '../../src/engine/sync';

const AT = '/YNAB/Home~11111111.ynab4';

function setup() {
  const state = {
    text: 'record-1',
    status: undefined as { kind: 'idle' | 'ok' | 'syncing'; problem: null } | undefined,
    defaultAccount: null as string | null,
    synced: null as ReadonlyMap<string, Entity> | null,
    today: '2026-10-23',
  };
  const deps: ViewReads = {
    record: () => ({ log: emptyLog(), told: [], toldLosses: [], lastAccountId: null, lastSyncAt: null, devices: null }),
    recordText: () => state.text,
    synced: () => state.synced,
    status: () => state.status,
    device: () => 'B',
    defaultAccount: () => state.defaultAccount,
    waitingElsewhere: () => [],
    earlier: () => 0,
    today: () => state.today,
  };
  return { state, budget: { view: makeView(AT, deps) } };
}

describe('an open budget’s view', () => {
  it('is the same object while nothing it is made from has changed', () => {
    const { budget } = setup();
    expect(budget.view()).toBe(budget.view());
  });

  it('is a new one when the sync status changes', () => {
    const { state, budget } = setup();
    const before = budget.view();
    state.status = { kind: 'syncing', problem: null };
    expect(budget.view()).not.toBe(before);
  });

  it('keeps the budget it read when only the status changes', () => {
    const { state, budget } = setup();
    const before = budget.view();
    state.status = { kind: 'syncing', problem: null };
    const after = budget.view();
    expect(after.status.kind).toBe('syncing');
    expect(after.months).toBe(before.months);
    state.text = 'record-2';
    expect(budget.view().months).not.toBe(before.months);
  });

  it('is a new one when the record changes', () => {
    const { state, budget } = setup();
    const before = budget.view();
    state.text = 'record-2';
    expect(budget.view()).not.toBe(before);
  });

  it('is a new one when the default account changes', () => {
    const { state, budget } = setup();
    const before = budget.view();
    state.defaultAccount = 'VISA';
    expect(budget.view().defaultAccount).toBe('VISA');
    expect(budget.view()).not.toBe(before);
  });

  it('is a new one when the synced entities change', () => {
    const { state, budget } = setup();
    const before = budget.view();
    state.synced = new Map([['A1', {} as Entity]]);
    expect(budget.view()).not.toBe(before);
  });

  it('is a new one when the clock passes midnight', () => {
    const { state, budget } = setup();
    const before = budget.view();
    state.today = '2026-10-24';
    expect(budget.view()).not.toBe(before);
  });
});
