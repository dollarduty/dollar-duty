import { describe, expect, it } from 'vitest';
import { monthCount } from '../../src/desktop/model/budget-grid';

describe('months shown on the budget', () => {
  it('shows one month until the person picks more', () => {
    expect(monthCount(null)).toBe(1);
    expect(monthCount('')).toBe(1);
    expect(monthCount('junk')).toBe(1);
  });

  it('keeps what the person picked', () => {
    expect(monthCount('2')).toBe(2);
    expect(monthCount('3')).toBe(3);
    expect(monthCount('9')).toBe(3);
  });
});
