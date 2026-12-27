import { describe, expect, it } from 'vitest';
import { dayKey } from '../../src/engine/edit';

// YNAB 4's CustomDateField.keyDownHandler: the keys a date field reads instead of typing.
const T = '2026-12-10';
describe('date field keys', () => {
  it('Up and Down move a day, across months and years, in the budget locale', () => {
    expect(dayKey('ArrowUp', '11/05/2026', 'en_US', T)).toBe('11/06/2026');
    expect(dayKey('ArrowDown', '11/05/2026', 'en_US', T)).toBe('11/04/2026');
    expect(dayKey('-', '01/03/2026', 'en_GB', T)).toBe('28/02/2026');
    expect(dayKey('=', '12/31/2026', 'en_US', T)).toBe('01/01/2027');
  });
  it('T and . go to today; m/M the month ends; y/Y the year ends', () => {
    expect(dayKey('t', '11/05/2026', 'en_US', T)).toBe('12/10/2026');
    expect(dayKey('.', '11/05/2026', 'en_US', T)).toBe('12/10/2026');
    expect(dayKey('m', '02/15/2028', 'en_US', T)).toBe('02/01/2028');
    expect(dayKey('M', '02/15/2028', 'en_US', T)).toBe('02/29/2028');
    expect(dayKey('h', '02/15/2028', 'en_US', T)).toBe('02/29/2028');
    expect(dayKey('y', '02/15/2028', 'en_US', T)).toBe('01/01/2028');
    expect(dayKey('Y', '02/15/2028', 'en_US', T)).toBe('12/31/2028');
  });
  it('works from today when empty, and leaves text it cannot read', () => {
    expect(dayKey('ArrowUp', '', 'en_US', T)).toBe('12/11/2026');
    expect(dayKey('ArrowUp', '11/0', 'en_US', T)).toBe('11/0');
    expect(dayKey('t', '11/0', 'en_US', T)).toBe('12/10/2026');
  });
  it('types the keys it does not read, and the separator the locale writes days with', () => {
    expect(dayKey('1', '11/0', 'en_US', T)).toBeNull();
    expect(dayKey('/', '11', 'en_US', T)).toBeNull();
    expect(dayKey('-', '10-12', 'nl_NL', T)).toBeNull();
    expect(dayKey('.', '10.12', 'de_DE', T)).toBeNull();
  });
});
