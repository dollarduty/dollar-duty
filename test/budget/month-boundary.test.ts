// The months the Budget screen shows run from the month the phone is in, so a view kept open across a month boundary
// (with nothing else changing) must move on to the new month (the day is an input of the view).
import { expect, it } from 'vitest';
import { offlinePhone } from '../support/phone';

it('moves the months on when the month changes, with nothing else changing', async () => {
  const p = await offlinePhone();
  p.origin.now = new Date(2026, 9, 31, 12).getTime();
  const before = p.budget.view().months.at(-1)!.month;
  p.origin.now = new Date(2026, 10, 1, 12).getTime();
  expect(p.budget.view().months.at(-1)!.month).not.toBe(before);
});

it('gives the day the view was made on, and moves it on at midnight within the same month', async () => {
  const p = await offlinePhone();
  p.origin.now = new Date(2026, 9, 21, 23).getTime();
  expect(p.budget.view().today).toBe('2026-10-21');
  p.origin.now = new Date(2026, 9, 22, 0, 30).getTime();
  expect(p.budget.view().today).toBe('2026-10-22');
});
