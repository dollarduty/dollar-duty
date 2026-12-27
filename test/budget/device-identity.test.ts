// Which device this browser is in each budget (E2 and E5). The rules are
// the device's own: a registration cut off part-way is the same device on the next try, and signing out keeps the device.
import { describe, expect, it } from 'vitest';
import { deviceIdentity } from '../../src/engine/budget/session/journal';
import { MemoryJournal } from '../support/journal';

const KEY = 'devices';
let n = 0;
const newGUID = () => `GUID-${++n}`;

describe('this browser\'s device in each budget', () => {
  it('is unknown before any sync: no letter, and no GUID to send', () => {
    const id = deviceIdentity(new MemoryJournal(), KEY, newGUID);
    expect(id.shortDeviceId('/YNAB/Two.ynab4')).toBe('');
    expect(id.deviceGUID('/YNAB/Two.ynab4')).toBeNull();
  });

  it('registers under the same GUID every time it is asked before a sync registers (E5)', () => {
    const id = deviceIdentity(new MemoryJournal(), KEY, newGUID);
    const first = id.joining('/YNAB/Two.ynab4');
    expect(id.joining('/YNAB/Two.ynab4')).toBe(first);
  });

  it('keeps the same GUID across a reload, so a cut-off registration is the same device on the next try (E5)', () => {
    const journal = new MemoryJournal();
    const first = deviceIdentity(journal, KEY, newGUID).joining('/YNAB/Two.ynab4');
    expect(deviceIdentity(journal, KEY, newGUID).joining('/YNAB/Two.ynab4')).toBe(first);
  });

  it('is remembered once a sync has said which device it is', () => {
    const id = deviceIdentity(new MemoryJournal(), KEY, newGUID);
    id.remember('/YNAB/Two.ynab4', { deviceGUID: 'GUID-DEVICE', shortDeviceId: 'B' });
    expect(id.shortDeviceId('/YNAB/Two.ynab4')).toBe('B');
    expect(id.deviceGUID('/YNAB/Two.ynab4')).toBe('GUID-DEVICE');
  });

  it('keeps each budget\'s device apart', () => {
    const id = deviceIdentity(new MemoryJournal(), KEY, newGUID);
    id.remember('/YNAB/One.ynab4', { deviceGUID: 'G1', shortDeviceId: 'A' });
    id.remember('/YNAB/Two.ynab4', { deviceGUID: 'G2', shortDeviceId: 'C' });
    expect([id.shortDeviceId('/YNAB/One.ynab4'), id.shortDeviceId('/YNAB/Two.ynab4')]).toEqual(['A', 'C']);
  });
});
