// The budget's view keys: ⇧⌘. for the Hidden Categories row, ⌥⌘1 to 3 for how many months. The View options menu is
// gone: its choices are the Hidden Categories row's arrow, the rows' switch and the months button.
import { describe, expect, test } from 'vitest';
import { budgetViewKey, shortcuts } from '../../src/desktop/model/menubar';

const key = (
  code: string,
  mods: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }>,
) => ({ code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

describe("the budget's view keys", () => {
  test('keys: ⌥⌘1 to 3 and ⇧⌘. on a Mac, Ctrl+Alt and Ctrl+Shift elsewhere, by key place so ⌥ needn’t type a digit', () => {
    expect(budgetViewKey(key('Digit2', { metaKey: true, altKey: true }), true)).toBe('budget-months-2');
    expect(budgetViewKey(key('Period', { metaKey: true, shiftKey: true }), true)).toBe('budget-hidden');
    expect(budgetViewKey(key('Digit3', { ctrlKey: true, altKey: true }), false)).toBe('budget-months-3');
    // Not the browser's own ⌘1 (a tab), nor a plain digit, nor Ctrl on a Mac.
    expect(budgetViewKey(key('Digit1', { metaKey: true }), true)).toBeNull();
    expect(budgetViewKey(key('Digit1', {}), true)).toBeNull();
    expect(budgetViewKey(key('Digit1', { ctrlKey: true, altKey: true }), true)).toBeNull();
    expect(budgetViewKey(key('Digit4', { metaKey: true, altKey: true }), true)).toBeNull();
  });

  test('Keyboard shortcuts lists the keys, spelt for the platform', () => {
    expect(shortcuts(true).some((r) => r.keys === '⇧⌘.')).toBe(true);
    expect(shortcuts(false).some((r) => r.keys.includes('Ctrl+Alt+1'))).toBe(true);
  });
});
