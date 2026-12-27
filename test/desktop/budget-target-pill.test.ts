// A category whose target falls short this month says how much more it needs, in the words the phone uses too.
import { describe, expect, it } from 'vitest';
import { TARGET_WORDS } from '../../src/engine/budget/plan';

describe('an underfunded target on the budget page', () => {
  it('says how much more is needed, in words the phone shares', () => {
    expect(TARGET_WORDS.needed('$29.51')).toBe('$29.51 more needed');
    expect(TARGET_WORDS.pill('$29.51')).toBe('Underfunded: $29.51 more needed this month');
  });
});
