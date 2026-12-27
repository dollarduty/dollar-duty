import { describe, expect, it } from 'vitest';
import { continuesSum } from '../../src/desktop/model/sum-keys';

// YNAB 4's calculator keys: with the figure in the field, + * / (and - on a non-zero figure) go on from it.
describe('sum keys', () => {
  it('go on from a whole figure selected', () => {
    expect(continuesSum('+', '40.00', 0, 5, true)).toBe(true);
    expect(continuesSum('*', '40.00', 0, 5, false)).toBe(true);
    expect(continuesSum('/', '40.00', 0, 5, false)).toBe(true);
  });
  it('minus goes on only where the field takes it, and never from zero', () => {
    expect(continuesSum('-', '40.00', 0, 5, true)).toBe(true);
    expect(continuesSum('-', '40.00', 0, 5, false)).toBe(false);
    expect(continuesSum('-', '0.00', 0, 4, true)).toBe(false);
  });
  it('types as usual into an empty field, or one partly selected or being typed in', () => {
    expect(continuesSum('+', '', 0, 0, true)).toBe(false);
    expect(continuesSum('+', '40.00', 5, 5, true)).toBe(false);
    expect(continuesSum('+', '40.00', 0, 2, true)).toBe(false);
    expect(continuesSum('5', '40.00', 0, 5, true)).toBe(false);
  });
});
