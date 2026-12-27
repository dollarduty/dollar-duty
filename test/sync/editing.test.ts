// What an exchange's edit may ask of the replica: whether an upload of this device arrived, judged by the sync's own
// rule (its counter, less what importing spent settling conflicts), and this device's own counter. The budget gets
// these, not the version vector itself.
import { describe, expect, it } from 'vitest';
import { Replica } from '../../src/engine/sync';

describe('Replica.uploadArrived', () => {
  it('counts an upload as arrived once the budget knows this device has reached its counter', () => {
    const r = new Replica({ device: 'A' }, new Map(), new Map([['A', 5]]));
    expect(r.uploadArrived({ device: 'A', counter: 5 })).toBe(true);
    expect(r.uploadArrived({ device: 'A', counter: 6 })).toBe(false);
  });

  it('does not count the counters importing spent settling conflicts', () => {
    const r = new Replica({ device: 'A' }, new Map(), new Map([['A', 5]]));
    r.stampedByImport = 2;
    expect(r.uploadArrived({ device: 'A', counter: 3 })).toBe(true);
    expect(r.uploadArrived({ device: 'A', counter: 4 })).toBe(false);
  });

  it('is false for a device the budget has never heard from', () => {
    const r = new Replica({ device: 'A' });
    expect(r.uploadArrived({ device: 'B', counter: 1 })).toBe(false);
  });
});

describe('Replica.ownCounter', () => {
  it('is this device’s counter in what the budget knows, zero before any', () => {
    expect(new Replica({ device: 'A' }).ownCounter()).toBe(0);
    expect(
      new Replica(
        { device: 'A' },
        new Map(),
        new Map([
          ['A', 7],
          ['B', 9],
        ]),
      ).ownCounter(),
    ).toBe(7);
  });
});
