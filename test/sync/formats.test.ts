// publishTime has to be desktop's ActionScript Date.toString(), not JavaScript's.
import { afterEach, describe, expect, it } from 'vitest';
import { as3DateString, serializeDiff } from '../../src/engine/sync/formats';
import { partialDeviceFile } from '../../src/engine/sync/publish';
import { Replica } from '../../src/engine/sync/replica';

const zone = process.env.TZ;
afterEach(() => {
  process.env.TZ = zone;
});

describe('as3DateString', () => {
  it('writes the form desktop writes, in India, behind UTC, and on a single-digit day', () => {
    process.env.TZ = 'Asia/Kolkata';
    expect(as3DateString(new Date('2026-10-18T11:28:44Z'))).toBe('Sun Oct 18 16:58:44 GMT+0530 2026');
    // Desktop's own single-digit day (YNAB 4 v4.3.855, device C, A-5001,B-61,C-17068,D-102_C-17071.ydiff): no zero pad.
    expect(as3DateString(new Date('2026-10-05T08:01:50Z'))).toBe('Mon Oct 5 13:31:50 GMT+0530 2026');
    process.env.TZ = 'America/St_Johns';
    expect(as3DateString(new Date('2026-01-05T12:00:09Z'))).toBe('Mon Jan 5 08:30:09 GMT-0330 2026');
    process.env.TZ = 'UTC';
    expect(as3DateString(new Date('2019-08-16T15:27:33Z'))).toBe('Fri Aug 16 15:27:33 GMT+0000 2019');
  });
});

describe('a diff as written', () => {
  it('stamps publishTime from the time it is given, not the wall clock', () => {
    process.env.TZ = 'Asia/Kolkata';
    const diff = {
      dataVersion: '4.2',
      shortDeviceId: 'B',
      deviceGUID: 'G',
      startVersion: new Map(),
      endVersion: new Map([['B', 1]]),
      items: [],
      extra: {},
    };
    expect(JSON.parse(serializeDiff(diff, Date.parse('2026-10-18T11:28:44Z'))).publishTime).toBe(
      'Sun Oct 18 16:58:44 GMT+0530 2026',
    );
  });
});

describe('device file', () => {
  it('leaves highestDataVersionImported null until a diff is imported', () => {
    const file = partialDeviceFile(
      { deviceGUID: 'G', shortDeviceId: 'B', friendlyName: 'Phone' },
      new Replica({ device: 'B' }),
    );
    expect(file.highestDataVersionImported).toBeNull();
  });
});
