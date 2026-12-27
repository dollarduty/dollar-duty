// @vitest-environment happy-dom
// The fit rule for amounts in fixed-width columns: never wider than the column, never under 11 px when dropping a
// ".00" can avoid it, and never a changed figure.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { FLOOR_PX, fitText } from '../../src/ui/kit';
import { amountFormatter } from '../../src/ui/tabs/budget/amount';

// A stand-in for the font: every character 9 px wide at 15 px.
const width = (t: string, size: number) => (t.length * 9 * size) / 15;
// Like the system font, tracking looser as it gets smaller: not proportional to the size.
const tracked = (t: string, size: number) => t.length * (0.55 * size + 0.9);

describe('fitText', () => {
  it('keeps the base size when the text fits', () => {
    expect(fitText('₹1,008.00', '₹1,008', 84, 15, width)).toEqual({ text: '₹1,008.00', size: 15 });
  });

  it('shrinks to fit without dropping decimals while it stays at or above the floor', () => {
    const f = fitText('₹20,510.00', '₹20,510', 84, 15, width);
    expect(f.text).toBe('₹20,510.00');
    expect(width(f.text, f.size)).toBeLessThanOrEqual(84);
    expect(f.size).toBeGreaterThan(13.9);
    expect(f.size).toBeGreaterThanOrEqual(FLOOR_PX);
  });

  it('drops .00 rather than going under the floor', () => {
    const f = fitText('-₹10,16,000.00', '-₹10,16,000', 84, 15, width);
    expect(f.text).toBe('-₹10,16,000');
    expect(f.size).toBeGreaterThanOrEqual(FLOOR_PX);
  });

  it('keeps every digit when the paise are not zero, even under the floor', () => {
    const f = fitText('-₹10,16,000.50', null, 84, 15, width);
    expect(f.text).toBe('-₹10,16,000.50');
    expect(f.size).toBeLessThan(FLOOR_PX);
  });

  it('fits a font whose width is not proportional to its size', () => {
    const f = fitText('₹1,43,000.50', null, 97.5, 21, tracked);
    expect(tracked(f.text, f.size)).toBeLessThanOrEqual(97.5);
    // And not needlessly small: within half a pixel of the largest size that fits.
    expect(tracked(f.text, f.size + 0.5)).toBeGreaterThan(97.5);
  });

  it('never draws text wider than the column', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 24 }),
        fc.boolean(),
        fc.integer({ min: 20, max: 200 }),
        fc.boolean(),
        (t, whole, room, nonlinear) => {
          // The tracked font has 0.9 px a letter at any size: a column narrower than that cannot be fitted at all.
          fc.pre(!nonlinear || room > t.length * 0.9 + 4);
          const w = nonlinear ? tracked : width;
          const f = fitText(t, whole ? t.slice(0, -3) || t : null, room, 15, w);
          expect(w(f.text, f.size)).toBeLessThanOrEqual(room + 1e-9);
        },
      ),
    );
  });

  it('offers the shorter form only for amounts with nothing after the decimal point', () => {
    const offered = (n: number) =>
      amountFormatter(
        () => 'full',
        () => 'whole',
        currencyOf('hi_IN', null, 'en_IN'),
      )(n).whole !== null;
    expect(offered(1016000)).toBe(true);
    expect(offered(-994482)).toBe(true);
    expect(offered(1016000.5)).toBe(false);
    expect(offered(0.01)).toBe(false);
  });
});
