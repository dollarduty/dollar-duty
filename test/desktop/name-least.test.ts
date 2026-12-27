// The title bar keeps the budget's name whole up to a cap (2026-12-04: a narrow window cut it to its first letters,
// though the frame scrolls sideways anyway). Only a name past the cap is cut, its whole in the tooltip.
import { describe, expect, test } from 'vitest';
import { nameLeast } from '../../src/desktop/ui/bar-least';

describe('the budget name\'s least', () => {
  test('holds a short name whole, with what goes round it', () => {
    expect(nameLeast(31.2, 256, 28)).toBe(60);
  });

  test('holds a long name only up to the cap', () => {
    expect(nameLeast(410, 256, 28)).toBe(256 + 28);
  });
});
