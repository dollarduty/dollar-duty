// @vitest-environment happy-dom
// How Load Another Version names a backup (src/ui/tabs/budget/versions-sheet.tsx): by day, in local time.
import { expect, it } from 'vitest';
import { versionLabel } from '../../src/ui/tabs/budget/versions-sheet';

it('names a backup Today, Yesterday, or by its date, with the time', () => {
  const now = new Date(2026, 9, 26, 15, 0);
  const time = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const today = new Date(2026, 9, 26, 9, 5);
  const yesterday = new Date(2026, 9, 25, 23, 59);
  const earlier = new Date(2026, 2, 3, 18, 40);
  expect(versionLabel(today, now)).toBe(`Today at ${time(today)}`);
  expect(versionLabel(yesterday, now)).toBe(`Yesterday at ${time(yesterday)}`);
  expect(versionLabel(earlier, now)).toBe(
    `${earlier.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} at ${time(earlier)}`,
  );
});
