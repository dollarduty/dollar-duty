// Closing the tab while changes wait to sync asks first.
import { describe, expect, it } from 'vitest';
import { hasUnsynced } from '../../src/desktop/app/unsynced-guard';

describe('changes waiting to sync', () => {
  it('hold the tab open while any budget has some', () => {
    expect(hasUnsynced({ name: 'Home', waiting: 0, waitingElsewhere: [] })).toBe(false);
    expect(hasUnsynced({ name: 'Home', waiting: 2, waitingElsewhere: [] })).toBe(true);
    expect(hasUnsynced({ name: 'Home', waiting: 0, waitingElsewhere: [{ name: 'Other', waiting: 1 }] })).toBe(true);
  });
});
