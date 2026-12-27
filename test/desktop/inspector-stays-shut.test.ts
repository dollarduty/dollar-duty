// Picking a category opens a shut inspector only from its name. A click on a Budgeted figure, the Available pill or a
// checkbox leaves it shut, so the docked panel doesn't narrow the page around the field or popover just opened.
import { describe, expect, test } from 'vitest';
import { picksOpenInspector } from '../../src/desktop/model/selection';

describe('what opens a shut inspector', () => {
  test("a click on the category's name opens it", () => {
    expect(picksOpenInspector('name')).toBe(true);
  });
  test('typing in a figure, the Available pill or a checkbox leaves it shut', () => {
    expect(picksOpenInspector('figure')).toBe(false);
    expect(picksOpenInspector('available')).toBe(false);
    expect(picksOpenInspector('box')).toBe(false);
  });
});
