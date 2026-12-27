// 2026-12-05: the month strip took 704px of a 1512px title bar. Its months' padding halves (16px to 8px, both sides
// together), and September is "Sep" in every view, never en-GB's "Sept", which was the widest name and so set every
// month's slot. Together about 145px back.
import { describe, expect, test } from 'vitest';
import { shortMonthName } from '../../src/desktop/model/months';
import { formatShortMonth } from '../../src/engine/budget/reports/date-presets';

describe('September is "Sep" on the phone and the desktop', () => {
  for (const dates of ['en-GB', 'en-IN', 'en-US']) {
    test(dates, () => {
      expect(shortMonthName('2026-09', dates)).toBe('Sep');
      expect(formatShortMonth('2026-09', dates)).toMatch(/^Sep 2026$/);
      expect(shortMonthName('2026-06', dates)).toBe('Jun');
    });
  }
});
