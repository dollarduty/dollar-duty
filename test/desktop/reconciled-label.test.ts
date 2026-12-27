import { describe, expect, it } from 'vitest';
import { reconciledLabel } from '../../src/desktop/model/reconciled';

const long = (iso: string) => `long ${iso}`;

describe('the register header says when the account was reconciled as YNAB does', () => {
  it('counts days, then gives the date', () => {
    expect(reconciledLabel('2026-12-10', '2026-12-10', long)).toBe('Reconciled today');
    expect(reconciledLabel('2026-12-09', '2026-12-10', long)).toBe('Reconciled yesterday');
    expect(reconciledLabel('2026-11-21', '2026-12-10', long)).toBe('Reconciled 19 days ago');
    expect(reconciledLabel('2025-03-01', '2026-12-10', long)).toBe('Reconciled long 2025-03-01');
  });
});
