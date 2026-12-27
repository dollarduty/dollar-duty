// The Activity popover's footer read "1 transaction · -$371.35" on a card's payment category, where the one payment was
// -$785.37: the total also counts the card spending moved in from each category, so there it is named as the column is.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe("the Activity popover's footer", () => {
  it('calls the total Activity when card funding is listed, and counts transactions otherwise', () => {
    const source = readFileSync(new URL('../../src/desktop/budget/ActivityPopover.tsx', import.meta.url), 'utf8');
    expect(source).toMatch(/\{found\.moved\.length > 0 \? 'Activity' : rows\.length === 1 \? '1 transaction'/);
  });
});
