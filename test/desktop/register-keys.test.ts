import { describe, expect, it } from 'vitest';
import { clearedToggle, registerKey } from '../../src/desktop/model/register-keys';

// YNAB 4's Register.keyDownHandler and toggleClearSelectedTransactions.
const k = (
  key: string,
  mods: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {},
  code = '',
) => ({ key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

describe('register keys', () => {
  it('reads ⌘ on a Mac and Ctrl elsewhere', () => {
    expect(registerKey(k('k', { metaKey: true }), true, false)).toBe('approve');
    expect(registerKey(k('k', { ctrlKey: true }), true, false)).toBeNull();
    expect(registerKey(k('k', { ctrlKey: true }), false, false)).toBe('approve');
    expect(registerKey(k('n', { metaKey: true }), true, false)).toBe('new');
    expect(registerKey(k('.', { metaKey: true }, 'NumpadDecimal'), true, false)).toBe('new');
    expect(registerKey(k('.', { metaKey: true }, 'Period'), true, false)).toBeNull();
    expect(registerKey(k('C', { metaKey: true, shiftKey: true }), true, false)).toBe('toggle-cleared');
  });
  it('C, Delete and ⌘A leave a field being typed in alone; ⌘K and ⌘N still work there', () => {
    expect(registerKey(k('c'), true, false)).toBe('toggle-cleared');
    expect(registerKey(k('c'), true, true)).toBeNull();
    expect(registerKey(k('Delete'), true, false)).toBe('delete');
    expect(registerKey(k('Delete'), true, true)).toBeNull();
    expect(registerKey(k('a', { metaKey: true }), true, false)).toBe('select-all');
    expect(registerKey(k('a', { metaKey: true }), true, true)).toBeNull();
    expect(registerKey(k('k', { metaKey: true }), true, true)).toBe('approve');
  });
  it('has the web register’s letters: M Match, ⇧U Unmatch, ⇧D Duplicate, ⇧T Make Repeating, none while typing', () => {
    expect(registerKey(k('m'), true, false)).toBe('match');
    expect(registerKey(k('U', { shiftKey: true }), true, false)).toBe('unmatch');
    expect(registerKey(k('D', { shiftKey: true }), true, false)).toBe('duplicate');
    expect(registerKey(k('T', { shiftKey: true }), true, false)).toBe('recurring');
    expect(registerKey(k('m', { metaKey: true }), true, false)).toBeNull();
    expect(registerKey(k('d'), true, false)).toBeNull();
    expect(registerKey(k('D', { shiftKey: true }), true, true)).toBeNull();
  });
  it('F2 and Enter edit the selected row, but not while typing', () => {
    expect(registerKey(k('F2'), true, false)).toBe('edit');
    expect(registerKey(k('Enter'), true, false)).toBe('edit');
    expect(registerKey(k('Enter'), true, true)).toBeNull();
    expect(registerKey(k('Enter', { shiftKey: true }), true, false)).toBeNull();
  });
  it('Escape lets go of the selection, but not while typing', () => {
    expect(registerKey(k('Escape'), true, false)).toBe('deselect');
    expect(registerKey(k('Escape'), true, true)).toBeNull();
  });
  it('Backspace deletes on a Mac only, and ⌘C copies', () => {
    expect(registerKey(k('Backspace'), true, false)).toBe('delete');
    expect(registerKey(k('Backspace'), false, false)).toBeNull();
    expect(registerKey(k('c', { metaKey: true }), true, false)).toBeNull();
  });
  it('clears unless every unreconciled row is cleared; reconciled rows never count', () => {
    expect(
      clearedToggle([
        { cleared: false, reconciled: false },
        { cleared: true, reconciled: false },
      ]),
    ).toBe(true);
    expect(
      clearedToggle([
        { cleared: true, reconciled: false },
        { cleared: true, reconciled: true },
      ]),
    ).toBe(false);
    expect(clearedToggle([{ cleared: true, reconciled: true }])).toBeNull();
  });
});
