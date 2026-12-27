// Where a dragged category or master category lands in the Edit list, and what it records: worked out from
// measurements alone. Two groups and the Pre-YNAB Debt group, a header 40 tall and every row 50.
import { describe, expect, it } from 'vitest';
import { changeFor, type DragGroup, dropFor, slides, stepChange } from '../../src/ui/tabs/budget/edit-drag';

const rows = (...ids: string[]) => ids.map((id) => ({ id, h: 50 }));
// A: head 0-40, a1 40-90, a2 90-140, a3 140-190. B: head 190-230, b1 230-280, b2 280-330. D: head 330-370, d1 370-420, d2 420-470.
const groups: DragGroup[] = [
  { id: 'A', debt: false, top: 0, headH: 40, rows: rows('a1', 'a2', 'a3') },
  { id: 'B', debt: false, top: 190, headH: 40, rows: rows('b1', 'b2') },
  { id: 'D', debt: true, top: 330, headH: 40, rows: rows('d1', 'd2') },
];
const cat = (id: string) => ({ kind: 'category', id }) as const;
const group = (id: string) => ({ kind: 'group', id }) as const;

describe('where a dragged category lands', () => {
  it('stays put while it is held where it began', () => {
    const drop = dropFor(groups, cat('a2'), 115);
    expect(drop).toEqual({ groupId: 'A', index: 1 });
    expect(changeFor(groups, cat('a2'), drop)).toBeNull();
  });

  it('goes between the rows whose middles it has passed', () => {
    // b1's middle is 255 and b2's is 305: held at 280 it is after b1.
    const drop = dropFor(groups, cat('a1'), 280);
    expect(drop).toEqual({ groupId: 'B', index: 1 });
    expect(changeFor(groups, cat('a1'), drop)).toEqual({ moveCategory: 'a1', masterId: 'B', before: 'b2' });
  });

  it('goes to the end of a master category when it is past every row', () => {
    expect(changeFor(groups, cat('a1'), dropFor(groups, cat('a1'), 320))).toEqual({
      moveCategory: 'a1',
      masterId: 'B',
      before: null,
    });
  });

  it('goes first when it is above the first row, even over the header', () => {
    expect(changeFor(groups, cat('b2'), dropFor(groups, cat('b2'), 200))).toEqual({
      moveCategory: 'b2',
      masterId: 'B',
      before: 'b1',
    });
  });

  it('into a master category with no rows, whose header is all there is to drop on', () => {
    const empty: DragGroup[] = [groups[0], { id: 'E', debt: false, top: 190, headH: 40, rows: [] }];
    expect(changeFor(empty, cat('a1'), dropFor(empty, cat('a1'), 210))).toEqual({
      moveCategory: 'a1',
      masterId: 'E',
      before: null,
    });
  });

  it('keeps out of Pre-YNAB Debt, and a debt category keeps to it', () => {
    // Held over the debt group's rows, a1 settles in B, the nearest group it may join.
    expect(dropFor(groups, cat('a1'), 400).groupId).toBe('B');
    expect(dropFor(groups, cat('d1'), 20).groupId).toBe('D');
    expect(dropFor(groups, cat('d1'), 20).index).toBe(0);
  });
});

describe('where a dragged master category lands', () => {
  it('goes before the groups whose middles it has not passed', () => {
    // The groups' middles are 95, 260 and 400.
    expect(changeFor(groups, group('B'), dropFor(groups, group('B'), 60))).toEqual({ moveGroup: 'B', before: 'A' });
    expect(changeFor(groups, group('A'), dropFor(groups, group('A'), 300))).toEqual({ moveGroup: 'A', before: 'D' });
    expect(changeFor(groups, group('A'), dropFor(groups, group('A'), 440))).toEqual({ moveGroup: 'A', before: null });
  });

  it('records nothing when it is dropped in place', () => {
    expect(changeFor(groups, group('B'), dropFor(groups, group('B'), 260))).toBeNull();
  });
});

describe('where the other rows slide', () => {
  it('everything between the two places moves one row up, and the dragged row takes the gap', () => {
    const slide = slides(groups, cat('a1'), { groupId: 'B', index: 1 });
    expect(slide.get('c:a2')).toBe(-50);
    expect(slide.get('c:a3')).toBe(-50);
    expect(slide.get('g:B')).toBe(-50);
    expect(slide.get('c:b1')).toBe(-50);
    expect(slide.get('c:a1')).toBe(190);
    // Nothing after the moved row's new place moves, so the groups below stay where they are.
    expect(slide.get('c:b2')).toBe(0);
    expect(slide.get('g:D')).toBe(0);
    expect(slide.get('c:d2')).toBe(0);
  });

  it('a master category slides with all its rows', () => {
    const slide = slides(groups, group('A'), { groupId: 'A', index: 1 });
    // A (190 tall) goes below B (140 tall).
    expect(slide.get('g:A')).toBe(140);
    expect(slide.get('c:a3')).toBe(140);
    expect(slide.get('g:B')).toBe(-190);
    expect(slide.get('c:b2')).toBe(-190);
    expect(slide.get('g:D')).toBe(0);
  });
});

describe('moving one place by keyboard', () => {
  it('goes up or down within its own list, and stops at either end', () => {
    expect(stepChange(groups, cat('a1'), -1)).toBeNull();
    expect(stepChange(groups, cat('a1'), 1)).toEqual({ moveCategory: 'a1', masterId: 'A', before: 'a3' });
    expect(stepChange(groups, cat('a3'), -1)).toEqual({ moveCategory: 'a3', masterId: 'A', before: 'a2' });
    expect(stepChange(groups, cat('a3'), 1)).toBeNull();
    expect(stepChange(groups, group('A'), 1)).toEqual({ moveGroup: 'A', before: 'D' });
    expect(stepChange(groups, group('A'), -1)).toBeNull();
  });
});
