// What the screens show, derived from the budget's inputs alone: no storage, no clock, no folder.
import { describe, expect, it } from 'vitest';
import { viewOf } from '../../src/engine/budget/session/view-of';
import { emptyLog } from '../../src/engine/budget/changes/log';
import type { PhoneRecord } from '../../src/engine/budget/session/journal';
import type { Entity } from '../../src/engine/sync';

const base = {
  path: '',
  name: '',
  today: '2026-10-22',
  synced: null,
  rec: null,
  defaultAccount: null,
  status: { kind: 'idle' as const, problem: null },
  device: '',
  earlier: 0,
  waitingElsewhere: [],
};

const record = (over: Partial<PhoneRecord> = {}): PhoneRecord => ({
  log: emptyLog(),
  told: [],
  toldLosses: [],
  lastAccountId: null,
  lastSyncAt: null,
  devices: null,
  ...over,
});

describe('viewOf', () => {
  it('shows nothing, not loaded, when no budget is open', () => {
    expect(viewOf(base)).toMatchObject({
      path: '',
      name: '',
      loaded: false,
      accounts: [],
      waiting: 0,
      earlierChanges: 0,
      device: '',
      waitingElsewhere: [],
    });
    expect(viewOf(base).devices).toEqual({ used: 0, limit: 26, level: 'ok', devices: [] });
  });

  it('shows the open budget as loaded once its entities are there', () => {
    const synced = new Map<string, Entity>();
    expect(viewOf({ ...base, path: '/YNAB/Two.ynab4', name: 'Two', synced })).toMatchObject({
      path: '/YNAB/Two.ynab4',
      name: 'Two',
      loaded: true,
    });
  });

  it('gives the status with the last sync time from the phone record', () => {
    const v = viewOf({
      ...base,
      path: '/YNAB/Two.ynab4',
      status: { kind: 'error', problem: { kind: 'offline' } },
      rec: record({ lastSyncAt: 42 }),
    });
    expect(v.status).toEqual({ kind: 'error', problem: { kind: 'offline' }, lastSync: 42 });
  });

  it('passes the device, the migration count and the other budgets through as given', () => {
    const others = [{ name: 'One', waiting: 2 }];
    expect(
      viewOf({ ...base, path: '/YNAB/Two.ynab4', device: 'B', earlier: 3, waitingElsewhere: others }),
    ).toMatchObject({ device: 'B', earlierChanges: 3, waitingElsewhere: others });
  });

  it('takes the devices from the phone record, as the sync last reported them', () => {
    const devices = {
      used: 1,
      limit: 26,
      level: 'ok' as const,
      devices: [{ letter: 'A', name: 'Mac', kind: 'desktop' as const, thisBrowser: false }],
    };
    expect(viewOf({ ...base, path: '/YNAB/Two.ynab4', rec: record({ devices }) }).devices).toEqual(devices);
  });
});
