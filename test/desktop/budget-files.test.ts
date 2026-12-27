// Open a budget's file list (desktop/model/budget-files.ts): the path, the places, the order, the search and the days.
import { describe, expect, it } from 'vitest';
import type { Choice } from '../../src/engine/budget/session';
import { editedDay, matchingChoices, orderedChoices, pathSteps, placeOf } from '../../src/desktop/model/budget-files';

const budget = (name: string, edited: string | null = null): Choice => ({
  path: `/YNAB/${name}~11111111.ynab4`,
  name,
  kind: 'budget',
  edited,
});
const folder = (name: string): Choice => ({ path: `/${name}`, name, kind: 'folder', edited: null });

describe('the path over the list', () => {
  it('starts at its place, and every step goes where it says', () => {
    expect(pathSteps(undefined)).toEqual([{ name: 'YNAB folder', at: undefined }]);
    expect(pathSteps('/')).toEqual([{ name: 'Dropbox', at: '/' }]);
    expect(pathSteps('/Finance/Years')).toEqual([
      { name: 'Dropbox', at: '/' },
      { name: 'Finance', at: '/Finance' },
      { name: 'Years', at: '/Finance/Years' },
    ]);
  });
  it('folds the middle of a long path into one step, to the last folder left out', () => {
    expect(pathSteps('/a/b/c/d')).toEqual([
      { name: 'Dropbox', at: '/' },
      { name: 'b', at: '/a/b', cut: true },
      { name: 'c', at: '/a/b/c' },
      { name: 'd', at: '/a/b/c/d' },
    ]);
  });
  it('takes another place: a folder is in the deepest place that holds it, and its path starts there', () => {
    const places = [
      { name: 'YNAB folder', at: undefined },
      { name: 'Dropbox', at: '/' },
      { name: 'Shared', at: '/Team/Shared' },
    ];
    expect(placeOf('/Team/Shared/2026', places).name).toBe('Shared');
    expect(placeOf('/Team/Shared2', places).name).toBe('Dropbox');
    expect(pathSteps('/Team/Shared/2026', places)).toEqual([
      { name: 'Shared', at: '/Team/Shared' },
      { name: '2026', at: '/Team/Shared/2026' },
    ]);
  });
});

describe('the rows', () => {
  const names = (rows: Choice[]) => rows.map((c) => c.name);
  it('puts the newest edit first, one with no date last, and budgets before folders either way', () => {
    const rows = [
      folder('Archive'),
      budget('Old', '2024-05-01T00:00:00Z'),
      budget('Never'),
      budget('New', '2026-05-01T00:00:00Z'),
    ];
    expect(names(orderedChoices(rows, { key: 'edited', dir: 'desc' }))).toEqual(['New', 'Old', 'Never', 'Archive']);
    expect(names(orderedChoices(rows, { key: 'edited', dir: 'asc' }))).toEqual(['Old', 'New', 'Never', 'Archive']);
    expect(names(orderedChoices(rows, { key: 'name', dir: 'asc' }))).toEqual(['Never', 'New', 'Old', 'Archive']);
  });
  it('finds by name or by folder, in any case', () => {
    const rows = [budget('Home'), budget('Trip')];
    const where = (c: Choice) => (c.name === 'Trip' ? 'YNAB / Archive' : 'YNAB');
    expect(names(matchingChoices(rows, ' hOm ', where))).toEqual(['Home']);
    expect(names(matchingChoices(rows, 'archive', where))).toEqual(['Trip']);
    expect(names(matchingChoices(rows, ' ', where))).toEqual(['Home', 'Trip']);
  });
});

describe('the Edited day', () => {
  const now = new Date(2026, 2, 15, 9);
  const at = (day: number, hour = 23) => new Date(2026, 2, day, hour).toISOString();
  it('counts calendar days, not 24 hours', () => {
    expect([at(15, 0), at(14), at(12), at(9)].map((d) => editedDay(d, now))).toEqual([
      'Today',
      'Yesterday',
      '3 days ago',
      '6 days ago',
    ]);
    expect(editedDay(at(8), now)).toContain('2026');
    expect(editedDay(null, now)).toBe('');
  });
});
