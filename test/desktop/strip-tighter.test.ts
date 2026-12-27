// 2026-12-05: the month strip took 704px of a 1512px title bar. Its months' padding halves (16px to 8px, both sides
// together), and September is "Sep" in every view, never en-GB's "Sept", which was the widest name and so set every
// month's slot. Together about 145px back.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { STRIP_MONTH_PADDING } from '../../src/desktop/model/budget-grid';
import { shortMonthName } from '../../src/desktop/model/months';
import { formatShortMonth } from '../../src/engine/budget/date-presets';

describe('the strip’s months are tighter', () => {
  test('a month’s padding is 8px, both sides together, and the stylesheet draws what the measure assumes', () => {
    expect(STRIP_MONTH_PADDING).toBe(8);
    const css = readFileSync('src/desktop/budget/budget.css', 'utf8');
    const rule = css.match(/\.dd-strip-month \{[^}]*\}/)?.[0] ?? '';
    expect(rule).toMatch(/padding: 0 4px;/);
  });
});

describe('September is "Sep" on the phone and the desktop', () => {
  for (const dates of ['en-GB', 'en-IN', 'en-US']) {
    test(dates, () => {
      expect(shortMonthName('2026-09', dates)).toBe('Sep');
      expect(formatShortMonth('2026-09', dates)).toMatch(/^Sep 2026$/);
      expect(shortMonthName('2026-06', dates)).toBe('Jun');
    });
  }
  test('the phone’s month picker and assign sheet use the same word', () => {
    for (const file of ['src/ui/tabs/budget/month-picker.tsx', 'src/ui/tabs/budget/assign-sheet.tsx']) {
      expect(readFileSync(file, 'utf8')).toMatch(/shortMonthWord\(new Intl\.DateTimeFormat\([^)]*\{ month: 'short' \}\)/);
    }
  });
});
