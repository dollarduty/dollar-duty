// @vitest-environment happy-dom
// The title bar's least width (ui/bar-least.ts): the budget name's share of it, and the end's controls'.
import { describe, expect, test } from 'vitest';
import { heldWidth, nameLeast } from '../../src/desktop/ui/bar-least';

describe("the budget name's least", () => {
  test('holds a short name whole, with what goes round it', () => {
    expect(nameLeast(31.2, 256, 28)).toBe(60);
  });

  test('holds a long name only up to the cap', () => {
    expect(nameLeast(410, 256, 28)).toBe(256 + 28);
  });
});

describe('what a row of controls holds', () => {
  test('counts the gaps between those it shows, so the bar is never too narrow for them', () => {
    const row = document.body.appendChild(document.createElement('div'));
    row.style.columnGap = '2px';
    // The third takes no room, so it adds no gap either.
    for (const width of [28, 28, 0, 48]) {
      const control = row.appendChild(document.createElement('button'));
      control.getBoundingClientRect = () => ({ width }) as DOMRect;
    }
    expect(heldWidth(row)).toBe(28 + 2 + 28 + 2 + 48);
    row.remove();
  });
});
