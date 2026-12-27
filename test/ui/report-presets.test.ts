// @vitest-environment happy-dom
// The reports' quick choices (month-range.tsx reportPresets), shared by the phone and the desktop, and the previous and
// next buttons (stepRange).
import { describe, expect, it } from 'vitest';
import { reportPresets, stepRange } from '../../src/ui/tabs/reports/report-filters';

const MONTHS = [
  '2025-10',
  '2025-11',
  '2025-12',
  '2026-01',
  '2026-02',
  '2026-03',
  '2026-04',
  '2026-05',
  '2026-06',
  '2026-07',
  '2026-08',
  '2026-09',
  '2026-10',
  '2026-11',
  '2026-12',
];

describe('report presets', () => {
  it('adds the longer spans to the registers’ choices, each within the months there are', () => {
    expect(reportPresets(MONTHS, '2026-11-30').map((p) => [p.label, p.from, p.to])).toEqual([
      ['This Month', '2026-11', '2026-11'],
      ['Latest 3 Months', '2026-09', '2026-11'],
      ['Latest 6 Months', '2026-06', '2026-11'],
      ['Latest 12 Months', '2025-12', '2026-11'],
      ['Year to Date', '2026-01', '2026-11'],
      ['This Year', '2026-01', '2026-12'],
      ['Last Year', '2025-10', '2025-12'],
      ['All Dates', '2025-10', '2026-12'],
    ]);
    expect(reportPresets(MONTHS.slice(10), '2026-11-30')[3]).toEqual({
      label: 'Latest 12 Months',
      from: '2026-08',
      to: '2026-11',
    });
  });
});

describe('previous and next', () => {
  it('steps by the range’s own length, and stops where the months run out', () => {
    expect(stepRange({ from: '2026-11', to: '2026-11' }, -1, MONTHS)).toEqual({ from: '2026-10', to: '2026-10' });
    expect(stepRange({ from: '2026-09', to: '2026-11' }, -1, MONTHS)).toEqual({ from: '2026-06', to: '2026-08' });
    expect(stepRange({ from: '2026-11', to: '2026-11' }, 1, MONTHS)).toEqual({ from: '2026-12', to: '2026-12' });
    expect(stepRange({ from: '2026-12', to: '2026-12' }, 1, MONTHS)).toBeNull();
    expect(stepRange({ from: '2025-10', to: '2025-11' }, -1, MONTHS)).toBeNull();
  });
});
