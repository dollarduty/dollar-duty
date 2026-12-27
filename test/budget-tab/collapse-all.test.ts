// @vitest-environment happy-dom
// Collapse All on the phone folds every group the list draws, Hidden Categories and Uncategorized included.
import { describe, expect, it } from 'vitest';
import type { Category } from '../../src/engine/budget/model';
import { foldAllShuts } from '../../src/engine/budget/view';
import '../support/dom';
import { act } from '../support/render';
import { mountPlan, monthOf } from '../support/plan';
import { collapsibleGroups, UNCATEGORIZED_CATEGORY } from '../../src/ui/tabs/budget/budget-view';

const cat = (id: string, group: string, income = false): Category => ({ id, name: id, group, income }) as Category;

describe('Collapse All', () => {
  const categories = [cat('pay', 'Income', true), cat('rent', 'Bills'), cat('food', 'Everyday'), cat('power', 'Bills')];

  it('folds Hidden Categories when something is hidden', () => {
    expect(collapsibleGroups(categories, [cat('old', 'Bills')])).toContain('Hidden Categories');
  });

  it('folds Uncategorized and every real group, never Income', () => {
    const names = collapsibleGroups(categories, []);
    expect(names).toEqual([UNCATEGORIZED_CATEGORY.group, 'Bills', 'Everyday']);
    expect(names).not.toContain('Hidden Categories');
  });
});

describe('the one fold-all button', () => {
  it('does whichever changes more: with most groups shut it opens them, else it shuts them', () => {
    const groups = ['a', 'b', 'c', 'd'];
    expect(foldAllShuts(groups, new Set())).toBe(true);
    expect(foldAllShuts(groups, new Set(['a']))).toBe(true);
    expect(foldAllShuts(groups, new Set(['a', 'b']))).toBe(true);
    expect(foldAllShuts(groups, new Set(['a', 'b', 'c']))).toBe(false);
    expect(foldAllShuts(groups, new Set(groups))).toBe(false);
  });

  it('counts only the groups there are: one since renamed or deleted does not tip it', () => {
    expect(foldAllShuts(['a', 'b', 'c'], new Set(['a', 'gone', 'old', 'renamed']))).toBe(true);
  });
});

describe('the “…” menu’s first row', () => {
  it('says Expand All once most of the groups drawn are shut, an empty Uncategorized not counted', async () => {
    const rows = { rent: [0, 0, 0], food: [0, 0, 0], movies: [0, 0, 0] } as Record<string, [number, number, number]>;
    const plan = mountPlan({
      categories: [cat('rent', 'Bills'), cat('food', 'Everyday'), cat('movies', 'Fun')],
      months: [monthOf('2026-10', rows)],
      collapsed: ['Bills', 'Everyday'],
    });
    await act(() => plan.root.querySelector<HTMLElement>('.appbar-actions button[aria-haspopup]')!.click());
    expect(document.querySelector('.bar-menu-text')?.firstChild?.textContent).toBe('Expand All');
    plan.unmount();
  });
});
