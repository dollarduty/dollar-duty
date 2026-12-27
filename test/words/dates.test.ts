// The month both views' loan payoff names (src/engine/words/dates.ts). versionLabel: test/ui/versions-sheet.test.ts.
import { expect, it } from 'vitest';
import { monthAndYear } from '../../src/engine/words/dates';

it('names the month and year in the date locale, from a month or a day in it', () => {
  expect(monthAndYear('2031-01', 'en-US')).toBe('January 2031');
  expect(monthAndYear('2031-12-31', 'en-US')).toBe('December 2031');
  expect(monthAndYear('2031-03', 'de-DE')).toBe('März 2031');
});
