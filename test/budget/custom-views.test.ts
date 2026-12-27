// Custom views as the screens use them: in the order Manage Views keeps, listing the categories they take and every
// category of a group they take whole; the dialog's ticks; and the names a view may have.
import { describe, expect, it } from 'vitest';
import { chosenView, isViewChoice, liveViews, viewCategories, viewProblem } from '../../src/engine/budget/plan';
import { visibleGroups } from '../../src/ui/tabs/budget/budget-view';
import { reorder, toggleCategory, toggleGroup } from '../../src/desktop/budget/ViewDialogs';
import { offeredChoices, shownFilter } from '../../src/desktop/budget/BudgetFilter';
import { currencyOf } from '../../src/engine/core/currency';

const e = (value: unknown, stamp = '2026-12-11T10:00:00.000Z') => ({ value, stamp, by: 'A' });
const groups = [
  { id: 'g-bills', categories: [{ id: 'rent' }, { id: 'power' }] },
  { id: 'g-fun', categories: [{ id: 'games' }, { id: 'films' }] },
];

describe('custom views', () => {
  it('come in the order kept, All first; a view the order doesn’t name goes last, oldest first; a removed one is gone', () => {
    const live = liveViews({
      v1: e({ name: 'Bills', groups: [], categories: ['rent'] }, '2026-12-11T10:00:00.000Z'),
      v2: e({ name: 'Fun', groups: ['g-fun'], categories: [] }, '2026-12-11T11:00:00.000Z'),
      v3: e(null),
      v4: e({ name: 'New', groups: [], categories: ['power'] }, '2026-12-11T12:00:00.000Z'),
      '#order': e(['view:v2', 'snoozed', 'view:v1', 'view:v3', 'nonsense']),
    });
    expect(live.views.map((v) => v.id)).toEqual(['v2', 'v1', 'v4']);
    expect(live.order).toEqual([
      'all',
      'view:v2',
      'snoozed',
      'view:v1',
      'overspent',
      'available',
      'budgeted',
      'activity',
      'underfunded',
      'overfunded',
      'view:v4',
    ]);
    expect(liveViews(undefined)).toEqual({
      views: [],
      order: ['all', 'overspent', 'available', 'budgeted', 'activity', 'underfunded', 'overfunded', 'snoozed'],
    });
  });

  it('list a whole group’s categories, those added to it later too, and the categories taken besides', () => {
    const fun = { groups: ['g-fun'], categories: ['rent'] };
    expect([...viewCategories(fun, groups)].sort()).toEqual(['films', 'games', 'rent']);
    const later = [groups[0], { id: 'g-fun', categories: [...groups[1].categories, { id: 'books' }] }];
    expect(viewCategories(fun, later).has('books')).toBe(true);
  });

  it('are chosen by a kept choice that names one still there; desktop reads any other as All', () => {
    const { views } = liveViews({ v1: e({ name: 'Bills', groups: [], categories: ['rent'] }) });
    expect(chosenView('view:v1', views)?.name).toBe('Bills');
    expect(chosenView('view:gone', views)).toBeUndefined();
    expect(shownFilter('view:gone', false, views)).toBe('all');
    expect(shownFilter('view:v1', false, views)).toBe('view:v1');
    expect(isViewChoice('view:v1')).toBe(true);
    expect(isViewChoice('view:')).toBe(false);
    expect(isViewChoice('bogus')).toBe(false);
  });

  it('take their chips’ places among the filters desktop offers', () => {
    const custom = liveViews({
      v1: e({ name: 'Bills', groups: [], categories: ['rent'] }),
      '#order': e(['view:v1', 'snoozed', 'overspent']),
    });
    // Without targets, Snoozed (and the phone's Budgeted and Has Activity) aren't drawn; the view is.
    expect(offeredChoices(false, custom)).toEqual(['all', 'view:v1', 'overspent', 'available']);
    expect(offeredChoices(true, custom)).toEqual([
      'all',
      'view:v1',
      'snoozed',
      'overspent',
      'available',
      'underfunded',
      'overfunded',
    ]);
  });

  it('need a name of their own, not a filter’s, and something to list', () => {
    expect(viewProblem('  ', 2, [])).toMatch(/name/);
    expect(viewProblem('Bills', 2, [{ name: 'bills' }])).toMatch(/already a view called/);
    expect(viewProblem('Overspent', 2, [])).toMatch(/already a view called/);
    expect(viewProblem('Bills', 0, [])).toMatch(/at least one category/);
    expect(viewProblem('Bills', 1, [])).toBeNull();
  });

  it('are ticked a group at a time, and unticking one category of a whole group names the rest', () => {
    const none = { groups: new Set<string>(), categories: new Set<string>(['games']) };
    const whole = toggleGroup(none, groups[1]);
    expect([...whole.groups]).toEqual(['g-fun']);
    expect([...whole.categories]).toEqual([]);
    const lessFilms = toggleCategory(whole, groups[1], 'films');
    expect([...lessFilms.groups]).toEqual([]);
    expect([...lessFilms.categories]).toEqual(['games']);
    expect([...toggleGroup(whole, groups[1]).groups]).toEqual([]);
  });

  it('are reordered by moving one before or after another', () => {
    expect(reorder(['a', 'b', 'c', 'd'], ['d'], 'a', 'before')).toEqual(['d', 'a', 'b', 'c']);
    expect(reorder(['a', 'b', 'c', 'd'], ['a'], 'c', 'after')).toEqual(['b', 'c', 'a', 'd']);
  });

  it('list on the phone only their own categories, whatever the figures, and no empty group', () => {
    const currency = currencyOf('en_US', null, 'en_US');
    const shown = visibleGroups(
      [
        ['Bills', [{ id: 'rent' }, { id: 'power' }]],
        ['Fun', [{ id: 'games' }]],
      ],
      { rent: [0, 0, 0], power: [10, 0, 10], games: [5, 0, 5] },
      'all',
      currency,
      undefined,
      {},
      new Set(['rent']),
    );
    expect(shown.map((g) => [g.group, g.rows.map((r) => r.c.id)])).toEqual([['Bills', ['rent']]]);
    // The group's totals stay the whole group's, as under a filter.
    expect(shown[0].available).toBe(10);
  });
});
