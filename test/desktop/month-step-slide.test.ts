// A step of the desktop budget's months (2026-12-16). With several months shown they slide across, column words too:
// the months still shown move from where they were to where they are, one month's width for each month stepped, and
// the new one slides in from the side. One month shown is redrawn in place (2026-12-22: its fade cost more than drawing it,
// and said nothing the month strip doesn't). Before, the Activity figure (an inline <a>, which takes no translate) stood still while the others moved.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stepFrom } from '../../src/desktop/budget/month-step';
import { monthStep } from '../../src/desktop/model/budget-grid';

const ROOT = new URL('../..', import.meta.url).pathname;
const read = (path: string) => readFileSync(`${ROOT}${path}`, 'utf8');

describe('how far a step of the months slides', () => {
  it('is one month for a step of one, either way', () => {
    expect(monthStep('2026-11', '2026-12', 3)).toEqual({ way: 'next', months: 1 });
    expect(monthStep('2026-12', '2026-11', 3)).toEqual({ way: 'before', months: 1 });
  });
  it('crosses a year', () => {
    expect(monthStep('2026-12', '2027-01', 1)).toEqual({ way: 'next', months: 1 });
    expect(monthStep('2027-01', '2026-11', 3)).toEqual({ way: 'before', months: 2 });
  });
  it('is at most the months shown, so a long jump slides a whole new set in', () => {
    expect(monthStep('2026-01', '2026-12', 3)).toEqual({ way: 'next', months: 3 });
  });
  it('is nothing when the first month shown stays', () => {
    expect(monthStep('2026-12', '2026-12', 3)).toBeNull();
  });
});

describe('where the cells come from', () => {
  it('is the months’ measured width, from the new month’s side', () => {
    expect(stepFrom('next', 1, 400, false)).toEqual({ translate: '400px 0' });
    expect(stepFrom('before', 2, 400, false)).toEqual({ translate: '-800px 0' });
  });
  it('is mirrored right to left', () => {
    expect(stepFrom('next', 1, 400, true)).toEqual({ translate: '-400px 0' });
  });
});

describe('the step', () => {
  const css = read('src/desktop/budget/budget.css');
  const step = read('src/desktop/budget/month-step.ts');
  it('moves nothing with one month shown', () => {
    expect(step).toContain('shown < 2) return;');
  });
  it('slides the column words with the figures, and lets them leave their own cell', () => {
    expect(step).toContain(':is(td.num, td.dd-month-head, th.dd-col-head) > *');
    expect(css).toMatch(/\.dd-budget-page\[data-step-slide\] table\.dd-budget thead\.dd-head :is\(th, td\)\.dd-col-head \{\s*overflow: visible;/);
  });
  it('moves a figure that is a link too: an inline box takes no translate', () => {
    expect(css).toMatch(/\.dd-budget-page :is\(td\.num, td\.dd-month-head\) > a \{\s*display: block;/);
  });
});
